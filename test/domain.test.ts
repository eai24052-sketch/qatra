import test from 'node:test';
import assert from 'node:assert/strict';
import { TYPES, allocate, canGive, donorsFor, nextDonationDay, recipientsOf, type Stock } from '../src/domain.ts';

const stock = (over: Partial<Stock>): Stock => ({ ...(Object.fromEntries(TYPES.map(t => [t, 0])) as Stock), ...over });

test('O- gives to everyone and AB+ receives from everyone', () => {
  assert.equal(recipientsOf('O-').length, 8);
  assert.equal(donorsFor('AB+').length, 8);
  assert.deepEqual(donorsFor('O-'), ['O-']);
});
test('positive blood never goes to a negative patient', () => {
  for (const donor of TYPES.filter(t => t.endsWith('+'))) for (const patient of TYPES.filter(t => t.endsWith('-'))) assert.equal(canGive(donor, patient), false);
});
test('allocation uses the same type first and O- last', () => {
  const full = stock({ 'A+': 2, 'A-': 1, 'O+': 1, 'O-': 5 });
  assert.deepEqual(allocate(full, 'A+', 5), [{ type: 'A+', units: 2 }, { type: 'O+', units: 1 }, { type: 'A-', units: 1 }, { type: 'O-', units: 1 }]);
});
test('allocation refuses a request it cannot cover in full', () => {
  assert.equal(allocate(stock({ 'O-': 2, 'AB+': 50 }), 'O-', 3), null);
});
test('donors wait ninety days', () => {
  assert.equal(nextDonationDay('2026-01-01', '2026-02-01'), '2026-04-01');
  assert.equal(nextDonationDay('2025-01-01', '2026-02-01'), '2026-02-01');
  assert.equal(nextDonationDay(undefined, '2026-02-01'), '2026-02-01');
});
