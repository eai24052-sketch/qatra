import { z } from 'zod';
import { IN_SCOPE, audit, body, createApp, fail, insertRows, limit, newCode, scope, type Board, type Ctx } from './core.ts';
import { TYPES, allocate, donorsFor, nextDonationDay, recipientsOf, type BloodType, type Stock } from './domain.ts';

const HOSPITALS = ['مستشفى الرافدين العام', 'مستشفى النخيل التعليمي', 'مستشفى الضفة للأطفال', 'مركز الجراحات الطارئة'];
const URGENCY = { critical: 'طارئ', soon: 'خلال اليوم', planned: 'عملية مجدولة' } as const;
const REQUEST_STATUS = { open: 'قيد المراجعة', fulfilled: 'صُرف الدم', rejected: 'اعتُذر عنه' } as const;
const DONOR_STATUS = { booked: 'موعدك محجوز', donated: 'تم التبرع، شكراً لك', missed: 'فات الموعد' } as const;
const today = () => new Date().toISOString().slice(0, 10);

const app = createApp({
  tables: ['requests', 'donors', 'stock'],
  seed: ({ DB }) => {
    const now = Date.now();
    return [
      insertRows(DB, 'stock', ['type', 'units', 'capacity'], [
        ['O-', 9, 60], ['O+', 71, 120], ['A-', 18, 50], ['A+', 58, 100], ['B-', 6, 40], ['B+', 49, 80], ['AB-', 11, 30], ['AB+', 27, 40]]),
      insertRows(DB, 'requests', ['code', 'owner', 'hospital', 'type', 'units', 'urgency', 'created_at'], [
        [newCode(), '', HOSPITALS[0], 'B-', 3, 'critical', now - 9e5], [newCode(), '', HOSPITALS[1], 'O+', 6, 'soon', now - 5e6],
        [newCode(), '', HOSPITALS[2], 'A-', 2, 'planned', now - 2e7], [newCode(), '', HOSPITALS[3], 'AB+', 4, 'soon', now - 3e6]]),
      insertRows(DB, 'donors', ['code', 'owner', 'name', 'type', 'visit_day', 'created_at'], [
        [newCode(), '', 'متبرع تجريبي 1', 'O-', today(), now], [newCode(), '', 'متبرع تجريبي 2', 'B-', today(), now]]),
    ];
  },
});

const type = z.enum(TYPES, 'اختر فصيلة الدم');

async function readStock(c: Ctx) {
  const { results } = await c.env.DB.prepare('SELECT type, units, capacity FROM stock').all<{ type: BloodType; units: number; capacity: number }>();
  return TYPES.map(t => results.find(r => r.type === t)!);
}
const asMap = (rows: { type: BloodType; units: number }[]) => Object.fromEntries(rows.map(r => [r.type, r.units])) as Stock;

app.get('/stock', async c => {
  const stock = await readStock(c);
  const waiting = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM requests WHERE status = 'open' AND ${IN_SCOPE}`).bind(scope(c)).first<{ n: number }>();
  return c.json({
    stock: stock.map(s => ({ ...s, from: donorsFor(s.type), to: recipientsOf(s.type), low: s.units / s.capacity < 0.25 })),
    waiting: waiting?.n ?? 0, hospitals: HOSPITALS,
  });
});

app.post('/donors', async c => {
  await limit(c, 'donors', 10, 600);
  const input = await body(c, z.object({
    name: z.string().trim().min(3, 'اكتب اسمك').max(60, 'الاسم طويل جداً'), type,
    last: z.union([z.literal(''), z.iso.date('تاريخ آخر تبرع غير صحيح')]).optional(),
    day: z.iso.date('اختر يوم الزيارة'),
  }));
  const earliest = nextDonationDay(input.last || undefined, today());
  if (input.day < earliest) fail(400, `أقرب يوم يمكنك التبرع فيه هو ${earliest}`);
  const code = newCode();
  await c.env.DB.prepare('INSERT INTO donors (code, owner, name, type, visit_day, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(code, c.get('owner'), input.name, input.type, input.day, Date.now()).run();
  await audit(c, 'حجز موعد تبرع', code, 'public');
  return c.json({ code, day: input.day, helps: recipientsOf(input.type) }, 201);
});

app.post('/requests', async c => {
  await limit(c, 'requests', 10, 600);
  const input = await body(c, z.object({
    hospital: z.enum(HOSPITALS, 'اختر المستشفى'), type,
    units: z.coerce.number('اكتب عدد الأكياس').int().min(1, 'اطلب كيساً واحداً على الأقل').max(20, 'الحد الأعلى 20 كيساً في الطلب'),
    urgency: z.enum(['critical', 'soon', 'planned'], 'اختر درجة الاستعجال'),
  }));
  const plan = allocate(asMap(await readStock(c)), input.type, input.units);
  const code = newCode();
  await c.env.DB.prepare('INSERT INTO requests (code, owner, hospital, type, units, urgency, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(code, c.get('owner'), input.hospital, input.type, input.units, input.urgency, Date.now()).run();
  await audit(c, 'طلب دم', code, 'public');
  return c.json({ code, plan }, 201);
});

app.get('/track/:code', async c => {
  await limit(c, 'track', 60, 60);
  const code = c.req.param('code').toUpperCase();
  const request = await c.env.DB.prepare('SELECT type, units, status FROM requests WHERE code = ?').bind(code)
    .first<{ type: string; units: number; status: keyof typeof REQUEST_STATUS }>();
  if (request) return c.json({ title: `طلب ${request.units} من ${request.type}`, status: REQUEST_STATUS[request.status] });
  const donor = await c.env.DB.prepare('SELECT type, visit_day, status FROM donors WHERE code = ?').bind(code)
    .first<{ type: string; visit_day: string; status: keyof typeof DONOR_STATUS }>();
  if (donor) return c.json({ title: `تبرع بفصيلة ${donor.type} يوم ${donor.visit_day}`, status: DONOR_STATUS[donor.status] });
  return fail(404, 'لا يوجد طلب بهذا الرمز، راجع الأحرف وأعد المحاولة');
});

app.get('/staff/board', async c => {
  const [stock, requests, donors] = await Promise.all([
    readStock(c),
    c.env.DB.prepare(`SELECT id, hospital, type, units, urgency FROM requests WHERE status = 'open' AND ${IN_SCOPE}
      ORDER BY CASE urgency WHEN 'critical' THEN 0 WHEN 'soon' THEN 1 ELSE 2 END, created_at LIMIT 100`).bind(scope(c))
      .all<{ id: number; hospital: string; type: BloodType; units: number; urgency: keyof typeof URGENCY }>(),
    c.env.DB.prepare(`SELECT id, name, type, visit_day FROM donors WHERE status = 'booked' AND ${IN_SCOPE} ORDER BY visit_day LIMIT 100`).bind(scope(c))
      .all<{ id: number; name: string; type: string; visit_day: string }>(),
  ]);
  const map = asMap(stock);
  return c.json<Board>({
    stats: [
      { label: 'كيس في المخزون', value: stock.reduce((sum, s) => sum + s.units, 0) },
      { label: 'طلب ينتظر', value: requests.results.length }, { label: 'متبرع قادم', value: donors.results.length }],
    columns: ['النوع', 'الجهة', 'الفصيلة', 'التفاصيل', 'خطة الصرف'],
    rows: [
      ...requests.results.map(r => {
        const plan = allocate(map, r.type, r.units);
        return {
          cells: ['طلب دم', r.hospital, r.type, `${r.units} أكياس، ${URGENCY[r.urgency]}`, plan ? plan.map(p => `${p.units}×${p.type}`).join(' + ') : 'المخزون لا يكفي'],
          tone: (r.urgency === 'critical' ? 'bad' : 'warn') as 'bad' | 'warn',
          actions: [...(plan ? [{ label: 'اصرف الدم', path: `/staff/requests/${r.id}/fulfil` }] : []), { label: 'اعتذر', path: `/staff/requests/${r.id}/reject` }],
        };
      }),
      ...donors.results.map(d => ({
        cells: ['موعد تبرع', d.name, d.type, d.visit_day, ''], tone: 'good' as const,
        actions: [{ label: 'سجّل التبرع', path: `/staff/donors/${d.id}/donated` }, { label: 'لم يحضر', path: `/staff/donors/${d.id}/missed` }],
      }))],
  });
});

app.post('/staff/requests/:id/:decision{fulfil|reject}', async c => {
  const id = Number(c.req.param('id'));
  const request = await c.env.DB.prepare(`SELECT type, units FROM requests WHERE id = ?2 AND status = 'open' AND ${IN_SCOPE}`).bind(scope(c), id)
    .first<{ type: BloodType; units: number }>();
  if (!request) fail(409, 'هذا الطلب أُغلق من قبل');
  if (c.req.param('decision') === 'reject') {
    await c.env.DB.prepare(`UPDATE requests SET status = 'rejected' WHERE id = ? AND status = 'open'`).bind(id).run();
    await audit(c, 'اعتذار عن طلب', String(id));
    return c.json({ ok: true });
  }
  const plan = allocate(asMap(await readStock(c)), request.type, request.units);
  if (!plan) fail(409, 'المخزون الحالي لا يغطي الطلب');
  try {
    // One transaction: the CHECK on units cancels all of it if another employee used the stock first
    await c.env.DB.batch([
      ...plan.map(p => c.env.DB.prepare(`UPDATE stock SET units = units - ?1 WHERE type = ?2 AND EXISTS (SELECT 1 FROM requests WHERE id = ?3 AND status = 'open')`).bind(p.units, p.type, id)),
      c.env.DB.prepare(`UPDATE requests SET status = 'fulfilled' WHERE id = ? AND status = 'open'`).bind(id)]);
  } catch { fail(409, 'تغيّر المخزون أثناء الصرف، أعد المحاولة'); }
  await audit(c, 'صرف دم', plan.map(p => `${p.units}×${p.type}`).join('+'));
  return c.json({ ok: true, plan });
});

app.post('/staff/donors/:id/:result{donated|missed}', async c => {
  const id = Number(c.req.param('id')), result = c.req.param('result');
  const donor = await c.env.DB.prepare(`UPDATE donors SET status = ?2 WHERE id = ?3 AND status = 'booked' AND ${IN_SCOPE} RETURNING type`).bind(scope(c), result, id).first<{ type: string }>();
  if (!donor) fail(409, 'هذا الموعد سُجّل من قبل');
  if (result === 'donated') await c.env.DB.prepare('UPDATE stock SET units = units + 1 WHERE type = ?').bind(donor.type).run();
  await audit(c, result === 'donated' ? 'استلام تبرع' : 'غياب متبرع', donor.type);
  return c.json({ ok: true });
});

export default app;
