const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ALLOWANCE_LIMIT,
  sortQueue,
  confirmedCountByMember,
  remainingAllowance,
  blockingMembers,
  isEligible,
  choosePromotableWaiting,
  sortSettlementCandidates,
} = require('./queueLogic');

function entry(division, seq, memberIds = []) {
  return {
    division,
    seq,
    memberIds,
    roster: memberIds.map((id) => ({ user: id, name: 'User ' + id })),
  };
}

test('waiting order is division C ahead of A, then B', () => {
  const queue = sortQueue([
    entry('B', 1),
    entry('A', 2),
    entry('C', 3),
    entry('B', 4),
    entry('C', 5),
    entry('A', 6),
  ]);
  assert.deepEqual(
    queue.map((item) => item.division + item.seq),
    ['C3', 'C5', 'A2', 'A6', 'B1', 'B4']
  );
});

test('same-minute requests keep sequence order within a division', () => {
  const queue = sortQueue([entry('A', 30), entry('A', 10), entry('A', 20)]);
  assert.deepEqual(queue.map((item) => item.seq), [10, 20, 30]);
});

test('allowance counts every confirmed entry for every roster member', () => {
  const confirmed = [
    entry('A', 1, ['u1']),
    entry('C', 2, ['u1', 'u2', 'u3']),
    entry('B', 3, ['u1', 'u2']),
    entry('A', 4, ['u1']),
  ];
  const counts = confirmedCountByMember(confirmed);
  assert.equal(counts.get('u1'), 4);
  assert.equal(counts.get('u2'), 2);
  assert.equal(counts.get('u3'), 1);
  assert.equal(remainingAllowance(counts, 'u1'), 0);
  assert.equal(remainingAllowance(counts, 'u2'), ALLOWANCE_LIMIT - 2);
  assert.equal(remainingAllowance(counts, 'nobody'), ALLOWANCE_LIMIT);
});

test('a blocked entry retains its position but is skipped for promotion', () => {
  const counts = confirmedCountByMember([
    entry('A', 1, ['full']),
    entry('A', 2, ['full']),
    entry('A', 3, ['full']),
    entry('A', 4, ['full']),
  ]);
  const blocked = entry('C', 5, ['full', 'free']);
  const eligible = entry('B', 6, ['free']);
  const waiting = [eligible, blocked];

  // Queue position is unchanged by being blocked.
  assert.deepEqual(sortQueue(waiting).map((item) => item.seq), [5, 6]);
  assert.deepEqual(
    blockingMembers(blocked, counts).map((member) => member.user),
    ['full']
  );
  assert.equal(isEligible(blocked, counts), false);
  assert.equal(isEligible(eligible, counts), true);
  // Promotion skips the blocked head of the queue.
  assert.equal(choosePromotableWaiting(waiting, counts), eligible);
});

test('no promotion when every waiting entry is blocked', () => {
  const counts = new Map([['full', ALLOWANCE_LIMIT]]);
  const waiting = [entry('C', 1, ['full']), entry('A', 2, ['full', 'x'])];
  assert.equal(choosePromotableWaiting(waiting, counts), null);
});

test('settlement precedence is lowest fee, then ascending event code as text', () => {
  const candidates = [
    { code: 'WS9', fee: 500 },
    { code: 'CP10', fee: 0 },
    { code: 'CP2', fee: 0 },
    { code: 'AA1', fee: 250 },
  ];
  assert.deepEqual(
    sortSettlementCandidates(candidates).map((item) => item.code),
    ['CP10', 'CP2', 'AA1', 'WS9']
  );
});

test('settlement simulation promotes across events without displacing confirmations', () => {
  // Two open events each with one vacancy and a waiting claim whose
  // members share allowance; the cheaper event settles first.
  const counts = confirmedCountByMember([
    entry('A', 1, ['shared']),
    entry('A', 2, ['shared']),
    entry('A', 3, ['shared']),
  ]);
  const events = [
    { code: 'CP1', fee: 1000, vacancies: 1, waiting: [entry('C', 4, ['shared'])] },
    { code: 'WS1', fee: 0, vacancies: 1, waiting: [entry('B', 5, ['shared'])] },
  ];

  const promoted = [];
  for (;;) {
    const candidates = events
      .filter((event) => event.vacancies > 0)
      .map((event) => ({
        ...event,
        entry: choosePromotableWaiting(event.waiting, counts),
      }))
      .filter((candidate) => candidate.entry);
    if (!candidates.length) break;
    const chosen = sortSettlementCandidates(candidates)[0];
    const event = events.find((item) => item.code === chosen.code);
    event.vacancies -= 1;
    event.waiting = event.waiting.filter((item) => item !== chosen.entry);
    for (const memberId of chosen.entry.memberIds) {
      counts.set(memberId, (counts.get(memberId) || 0) + 1);
    }
    promoted.push(chosen.code);
  }

  // WS1 (free) wins the shared member's last allowance place; CP1's
  // claim then becomes blocked and stays waiting with its vacancy open.
  assert.deepEqual(promoted, ['WS1']);
  assert.equal(events[0].waiting.length, 1);
  assert.equal(events[0].vacancies, 1);
});
