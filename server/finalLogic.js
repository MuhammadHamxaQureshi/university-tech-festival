// Pure calculations for the final task: charges, refunds, eligibility,
// scoring and ranking. Money rounds to the nearest rupee, halves up;
// displayed scores round to two decimals, halves up.

function roundHalfUp(value) {
  return Math.floor(value + 0.5);
}

function round2HalfUp(value) {
  return Math.floor(value * 100 + 0.5) / 100;
}

// 20% discount when confirmation is strictly before the midpoint of the
// registration window. Returns { originalFee, discount, charge }.
function invoiceAmounts(fee, opensAt, closesAt, confirmedAt) {
  const midpoint = (new Date(opensAt).getTime() + new Date(closesAt).getTime()) / 2;
  const early = confirmedAt && new Date(confirmedAt).getTime() < midpoint;
  const charge = early ? roundHalfUp(fee * 0.8) : fee;
  return { originalFee: fee, discount: fee - charge, charge };
}

function refundEntitlement(verifiedAmount, kind) {
  if (kind === 'organizer' || kind === 'cancellation') return verifiedAmount;
  return roundHalfUp(verifiedAmount * 0.9); // voluntary withdrawal: 90%
}

function seatsNeeded(event) {
  return event.format === 'Competition' ? event.capacity * 4 : event.capacity;
}

function sessionsOverlap(a, b) {
  return a.day === b.day && a.startMin < b.endMin && b.startMin < a.endMin;
}

// Captain present and at least 75% of the submitted roster present,
// counting the captain once, required headcount rounded up.
function teamEligibility(rosterIds, captainId, presentIds) {
  const present = new Set(presentIds.map(String));
  const required = Math.ceil(rosterIds.length * 0.75);
  const presentCount = rosterIds.filter((id) => present.has(String(id))).length;
  const captainPresent = present.has(String(captainId));
  const eligible = captainPresent && presentCount >= required;
  let reason = '';
  if (!eligible) {
    const parts = [];
    if (!captainPresent) parts.push('the captain is absent');
    if (presentCount < required) {
      parts.push('only ' + presentCount + ' of ' + rosterIds.length +
        ' roster members are present (' + required + ' required)');
    }
    reason = 'Excluded: ' + parts.join(' and ') + '.';
  }
  return { eligible, required, presentCount, captainPresent, reason };
}

const WEIGHTS = { design: 0.45, execution: 0.20, impact: 0.35 };

// teams: [{ entryId, seq, averages: {design, execution, impact} }]
// Rank by descending unrounded total, then higher unrounded Execution
// average, then earlier original entry submission order.
function rankTeams(teams) {
  const scored = teams.map((team) => ({
    ...team,
    total:
      team.averages.design * WEIGHTS.design +
      team.averages.execution * WEIGHTS.execution +
      team.averages.impact * WEIGHTS.impact,
  }));
  scored.sort((a, b) =>
    b.total - a.total ||
    b.averages.execution - a.averages.execution ||
    a.seq - b.seq
  );
  return scored.map((team, index) => ({
    ...team,
    rank: index + 1,
    displayedTotal: round2HalfUp(team.total),
    displayedAverages: {
      design: round2HalfUp(team.averages.design),
      execution: round2HalfUp(team.averages.execution),
      impact: round2HalfUp(team.averages.impact),
    },
  }));
}

module.exports = {
  roundHalfUp,
  round2HalfUp,
  invoiceAmounts,
  refundEntitlement,
  seatsNeeded,
  sessionsOverlap,
  teamEligibility,
  rankTeams,
  WEIGHTS,
};
