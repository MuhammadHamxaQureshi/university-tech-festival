// Pure queue / allowance / settlement logic for festival entries.
// Kept free of database access so it can be unit tested directly.

const ALLOWANCE_LIMIT = 4;
const DIVISION_ORDER = { C: 0, A: 1, B: 2 };

function divisionRank(division) {
  return Object.prototype.hasOwnProperty.call(DIVISION_ORDER, division)
    ? DIVISION_ORDER[division]
    : 3;
}

// Waiting-list order within one event: division C ahead of A, then B;
// within a division the earlier request (lower sequence) comes first,
// even when both were recorded in the same festival-clock minute.
function compareQueueEntries(a, b) {
  return (
    divisionRank(a.division) - divisionRank(b.division) ||
    a.seq - b.seq
  );
}

function sortQueue(entries) {
  return [...entries].sort(compareQueueEntries);
}

// entries: confirmed entries, each with memberIds (ids in any stringable form).
// Returns a Map of memberId (string) -> confirmed entry count.
function confirmedCountByMember(entries) {
  const counts = new Map();
  for (const entry of entries) {
    for (const memberId of entry.memberIds || []) {
      const key = String(memberId);
      counts.set(key, (counts.get(key) || 0) + 1);
    }
  }
  return counts;
}

function confirmedCountFor(counts, memberId) {
  return counts.get(String(memberId)) || 0;
}

function remainingAllowance(counts, memberId, limit = ALLOWANCE_LIMIT) {
  return Math.max(0, limit - confirmedCountFor(counts, memberId));
}

// Roster members of an entry who have reached the confirmed-entry limit.
// Such an entry is blocked: it keeps its queue position but is skipped
// for promotion while blocked.
function blockingMembers(entry, counts, limit = ALLOWANCE_LIMIT) {
  const roster = entry.roster || [];
  return roster.filter(
    (member) => confirmedCountFor(counts, member.user) >= limit
  );
}

function isEligible(entry, counts, limit = ALLOWANCE_LIMIT) {
  return blockingMembers(entry, counts, limit).length === 0;
}

// Highest-ranked eligible waiting entry, or null. Blocked entries ahead
// of it retain their position and are simply skipped.
function choosePromotableWaiting(waitingEntries, counts, limit = ALLOWANCE_LIMIT) {
  for (const entry of sortQueue(waitingEntries)) {
    if (isEligible(entry, counts, limit)) return entry;
  }
  return null;
}

// Settlement precedence across open events that have a vacancy and an
// eligible waiting claim: lowest entry fee first, ties broken by
// ascending event code compared as text.
function compareSettlementCandidates(a, b) {
  if (a.fee !== b.fee) return a.fee - b.fee;
  if (a.code < b.code) return -1;
  if (a.code > b.code) return 1;
  return 0;
}

function sortSettlementCandidates(candidates) {
  return [...candidates].sort(compareSettlementCandidates);
}

module.exports = {
  ALLOWANCE_LIMIT,
  DIVISION_ORDER,
  divisionRank,
  compareQueueEntries,
  sortQueue,
  confirmedCountByMember,
  confirmedCountFor,
  remainingAllowance,
  blockingMembers,
  isEligible,
  choosePromotableWaiting,
  compareSettlementCandidates,
  sortSettlementCandidates,
};
