const test = require('node:test');
const assert = require('node:assert/strict');
const {
  invoiceAmounts, refundEntitlement, seatsNeeded, sessionsOverlap,
  teamEligibility, rankTeams, round2HalfUp,
} = require('./finalLogic');

test('early confirmation gets 20% discount, rounded halves up', () => {
  const opens = new Date('2026-12-20T00:00:00Z');
  const closes = new Date('2026-12-30T00:00:00Z');
  assert.deepEqual(
    invoiceAmounts(1000, opens, closes, new Date('2026-12-24T00:00:00Z')),
    { originalFee: 1000, discount: 200, charge: 800 }
  );
  // Exactly at the midpoint is not strictly before it.
  assert.equal(
    invoiceAmounts(1000, opens, closes, new Date('2026-12-25T00:00:00Z')).charge,
    1000
  );
  assert.equal(
    invoiceAmounts(999, opens, closes, new Date('2026-12-21T00:00:00Z')).charge,
    799 // 799.2 rounds to 799
  );
  assert.equal(
    invoiceAmounts(1063, opens, closes, new Date('2026-12-21T00:00:00Z')).charge,
    850 // 850.4 -> 850
  );
});

test('refund entitlements: 90% voluntary, full organizer/cancellation', () => {
  assert.equal(refundEntitlement(1000, 'voluntary'), 900);
  assert.equal(refundEntitlement(995, 'voluntary'), 896); // 895.5 halves up
  assert.equal(refundEntitlement(1000, 'organizer'), 1000);
  assert.equal(refundEntitlement(1000, 'cancellation'), 1000);
});

test('seat needs and session overlap with back-to-back allowed', () => {
  assert.equal(seatsNeeded({ format: 'Workshop', capacity: 20 }), 20);
  assert.equal(seatsNeeded({ format: 'Competition', capacity: 20 }), 80);
  assert.equal(sessionsOverlap(
    { day: 1, startMin: 540, endMin: 600 },
    { day: 1, startMin: 600, endMin: 660 }), false);
  assert.equal(sessionsOverlap(
    { day: 1, startMin: 540, endMin: 630 },
    { day: 1, startMin: 600, endMin: 660 }), true);
  assert.equal(sessionsOverlap(
    { day: 1, startMin: 540, endMin: 630 },
    { day: 2, startMin: 600, endMin: 660 }), false);
});

test('team eligibility needs captain and 75% rounded up', () => {
  const roster = ['cap', 'a', 'b', 'c'];
  assert.equal(teamEligibility(roster, 'cap', ['cap', 'a', 'b']).eligible, true);
  assert.equal(teamEligibility(roster, 'cap', ['cap', 'a']).eligible, false);
  assert.equal(teamEligibility(roster, 'cap', ['a', 'b', 'c']).eligible, false);
  const three = ['cap', 'a', 'b'];
  assert.equal(teamEligibility(three, 'cap', ['cap', 'a']).required, 3);
  assert.equal(teamEligibility(three, 'cap', ['cap', 'a']).eligible, false);
  assert.match(teamEligibility(roster, 'cap', ['a', 'b', 'c']).reason, /captain is absent/);
});

test('ranking weights, tie breaks and display rounding', () => {
  const ranking = rankTeams([
    { entryId: 'x', seq: 2, averages: { design: 80, execution: 90, impact: 70 } },
    { entryId: 'y', seq: 1, averages: { design: 80, execution: 90, impact: 70 } },
    { entryId: 'z', seq: 3, averages: { design: 100, execution: 0, impact: 100 } },
  ]);
  // z total = 45 + 0 + 35 = 80; x/y = 36 + 18 + 24.5 = 78.5, earlier seq first.
  assert.deepEqual(ranking.map((row) => row.entryId), ['z', 'y', 'x']);
  assert.deepEqual(ranking.map((row) => row.rank), [1, 2, 3]);
  assert.equal(ranking[1].displayedTotal, 78.5);
  assert.equal(round2HalfUp(78.125), 78.13);
  assert.equal(round2HalfUp(78.124), 78.12);
});

test('execution average breaks total ties before submission order', () => {
  const ranking = rankTeams([
    { entryId: 'early', seq: 1, averages: { design: 100, execution: 50, impact: 0 } },
    { entryId: 'exec', seq: 9, averages: { design: 0, execution: 100, impact: 100 } },
  ]);
  // early: 45+10+0=55; exec: 0+20+35=55. Higher execution wins.
  assert.equal(ranking[0].entryId, 'exec');
});
