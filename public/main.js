import { $, $$, el, svg, api, onForm, animate, attempt } from './core.js';

const rack = $('.rack'), answer = $('.answer');
let stock = [], bags = [], patient = 'B-', columns = 0;

const W = 86, H = 122;
/** The bag outline is also the clip for its fluid */
const film = 'M10 0H76Q86 0 86 12V96Q86 122 60 122H26Q0 122 0 96V12Q0 0 10 0Z';

function layout() {
  const next = innerWidth < 720 ? 4 : 8;
  if (next === columns || !stock.length) return;
  columns = next;
  draw();
}

function draw() {
  const rows = 8 / columns, gap = 34, width = columns * (W + gap) + gap, step = H + 70, height = rows * step + 150;
  rack.setAttribute('viewBox', `0 0 ${width} ${height}`);
  const centre = { x: width / 2, y: height - 62 };
  const lines = svg('g', { class: 'lines' });
  bags = stock.map((s, i) => {
    const col = i % columns, row = Math.floor(i / columns);
    const x = width - gap - W - col * (W + gap), y = 34 + row * step;
    const level = s.units / s.capacity, clip = 'clip' + i;
    const back = svg('path', { class: 'back' }), fluid = svg('path', { class: 'fluid' });
    const node = svg('g', { class: 'bag', tabindex: 0, role: 'button', 'aria-label': `مريض فصيلته ${s.type}، المتوفر ${s.units} كيساً`, transform: `translate(${x} ${y})`, onclick: () => choose(s.type), onkeydown: e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(s.type); } } },
      svg('path', { class: 'hook', d: 'M43 -24V-10' }),
      svg('g', { class: 'swing', style: { '--i': i } },
        svg('clipPath', { id: clip }, svg('path', { d: film })),
        svg('path', { class: 'film', d: film }),
        svg('g', { 'clip-path': `url(#${clip})` }, back, fluid),
        svg('rect', { class: 'label', x: 14, y: 18, width: 58, height: 58, rx: 8 }),
        (() => { const t = svg('text', { class: 'type', x: 43, y: 46, direction: 'ltr' }); t.textContent = s.type; return t; })(),
        (() => { const t = svg('text', { class: 'units', x: 43, y: 67 }); t.textContent = `${s.units}`; return t; })(),
        s.low && svg('circle', { class: 'low', cx: 72, cy: 14, r: 9 })));
    return { ...s, node, back, fluid, level, x: x + W / 2, y: y + H };
  });
  const rails = Array.from({ length: rows }, (_, r) => svg('path', { class: 'rail', d: `M12 ${10 + r * step}H${width - 12}` }));
  const name = svg('text', { y: 4 }), small = svg('text', { class: 'small', y: 26 });
  name.setAttribute('direction', 'ltr');
  small.textContent = 'المريض';
  rack.replaceChildren(lines, ...rails, ...bags.map(b => b.node),
    svg('g', { transform: `translate(${centre.x} ${centre.y})` }, svg('g', { class: 'patient' }, svg('circle', { r: 56 }), name, small)));
  rack.centre = centre; rack.lines = lines; rack.name = name;
  choose(patient);
}

function choose(type) {
  patient = type;
  const from = stock.find(s => s.type === type).from;
  rack.classList.add('asking');
  rack.name.textContent = type;
  const { x: cx, y: cy } = rack.centre;
  const giving = bags.filter(b => { const on = from.includes(b.type); b.node.classList.toggle('gives', on); return on; });
  rack.lines.replaceChildren(...giving.flatMap((b, n) => {
    const bend = columns === 8 ? 70 : 40;
    const d = `M${b.x} ${b.y}C${b.x} ${b.y + bend} ${cx} ${cy - bend - 60} ${cx} ${cy - 40}`;
    return [svg('path', { class: 'tube', d }), svg('path', { class: 'flow', pathLength: 1, d, style: { '--n': n } })];
  }));
  const units = giving.reduce((sum, b) => sum + b.units, 0);
  const own = stock.find(s => s.type === type);
  answer.replaceChildren('مريض ', el('bdi', { dir: 'ltr' }, type), ` يأخذ من ${from.length === 1 ? 'فصيلته فقط' : from.length === 2 ? 'فصيلتين' : from.length + ' فصائل'}، وله اليوم ${units} كيساً. `, own.low ? 'فصيلته قليلة في المخزون ونحتاج متبرعين.' : '');
}

function wave(level, t, amplitude, phase) {
  const top = H - level * H, points = [];
  for (let x = 0; x <= W; x += 8) points.push(`${x} ${(top + Math.sin(x / 13 + t * 2 + phase) * amplitude).toFixed(1)}`);
  return `M0 ${H}L${points.join('L')}L${W} ${H}Z`;
}
animate(rack, t => bags.forEach((b, i) => {
  const level = b.level * Math.min(1, t ? .15 + performance.now() / 1800 : 1);
  b.back.setAttribute('d', wave(level, t, 3.5, i + 2));
  b.fluid.setAttribute('d', wave(level - .02, -t, 3, i));
}));

const code = c => el('bdi', { dir: 'ltr' }, c);
async function load() {
  const data = await api('/stock');
  stock = data.stock;
  columns = 0;
  layout();
  $$('.types').forEach(s => { if (!s.options.length) s.append(...stock.map(x => el('option', {}, x.type))); });
  if (!$('.hospitals').options.length) $('.hospitals').append(...data.hospitals.map(h => el('option', {}, h)));
}
attempt(load);
addEventListener('resize', layout);
const today = new Date().toISOString().slice(0, 10);
$('[name=day]').min = $('[name=day]').value = today;
$('[name=last]').max = today;

onForm($('#donate'), async data => {
  const r = await api('/donors', data);
  $('#donate .done').replaceChildren(`موعدك ${r.day}. دمك يناسب ${r.helps.length} فصائل. رمز المتابعة: `, code(r.code));
});
onForm($('#request'), async data => {
  const r = await api('/requests', data);
  $('#request .done').replaceChildren(r.plan ? `المخزون يغطي الطلب: ${r.plan.map(p => `${p.units} من \u2066${p.type}\u2069`).join('، ')}. ` : 'المخزون لا يكفي الآن، وصل طلبك وسنبحث عن متبرعين. ', 'رمز المتابعة: ', code(r.code));
});
onForm($('#track'), async ({ code }) => {
  const r = await api('/track/' + encodeURIComponent(code.trim()));
  $('#track .done').textContent = `${r.title}: ${r.status}`;
});
