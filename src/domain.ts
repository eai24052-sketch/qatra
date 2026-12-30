export const TYPES = ['O-', 'O+', 'A-', 'A+', 'B-', 'B+', 'AB-', 'AB+'] as const;
export type BloodType = (typeof TYPES)[number];
export type Stock = Record<BloodType, number>;

const antigens = (type: BloodType) => new Set([...type.slice(0, -1).replace('O', ''), ...(type.endsWith('+') ? ['+'] : [])]);

/** Red cells are safe when the donor carries no antigen the recipient lacks */
export function canGive(donor: BloodType, recipient: BloodType) {
  const has = antigens(recipient);
  return [...antigens(donor)].every(a => has.has(a));
}
export const donorsFor = (recipient: BloodType) => TYPES.filter(t => canGive(t, recipient));
export const recipientsOf = (donor: BloodType) => TYPES.filter(t => canGive(donor, t));

/**
 * Same type first, then the compatible type that the fewest patients depend on,
 * so O- is the last to be used. On a tie the positive type goes first, because negative blood is rarer. Returns null when stock cannot cover the request.
 */
export function allocate(stock: Stock, recipient: BloodType, units: number) {
  const order = donorsFor(recipient).sort((a, b) =>
    Number(b === recipient) - Number(a === recipient) || recipientsOf(a).length - recipientsOf(b).length || Number(b.endsWith('+')) - Number(a.endsWith('+')));
  const plan: { type: BloodType; units: number }[] = [];
  for (const type of order) {
    const take = Math.min(units, stock[type]);
    if (take > 0) plan.push({ type, units: take });
    units -= take;
    if (units <= 0) return plan;
  }
  return null;
}

export const DONATION_GAP_DAYS = 90;
export function nextDonationDay(lastDonation: string | undefined, today: string) {
  if (!lastDonation) return today;
  const next = new Date(Date.parse(lastDonation) + DONATION_GAP_DAYS * 86_400_000).toISOString().slice(0, 10);
  return next > today ? next : today;
}
