// Entries, teams, invitations, waiting-list settlement and notices.
//
// Every mutation route runs inside withLock(), a global in-process mutex,
// so simultaneous requests are decided one at a time under the same rules.
// Handlers validate everything before writing, so an invalid or
// unauthorized action leaves all records unchanged and creates no notices.
// All timestamps use the stored festival clock; a global sequence number
// orders actions recorded in the same minute.

const mongoose = require('mongoose');
const Event = require('./models/Event');
const User = require('./models/User');
const { Team, Invitation, Entry, Notice, Counter } = require('./models/Participation');
const { eventState } = require('./utils');
const { Payment, Audit } = require('./models/Final');
const finalLogic = require('./finalLogic');
const {
  ALLOWANCE_LIMIT,
  sortQueue,
  confirmedCountByMember,
  confirmedCountFor,
  remainingAllowance,
  blockingMembers,
  choosePromotableWaiting,
  sortSettlementCandidates,
} = require('./queueLogic');

const ACTIVE_STATUSES = ['confirmed', 'waiting'];
const MAX_TEAM_SIZE = 4;

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  throw error;
}

let lockChain = Promise.resolve();
function withLock(fn) {
  const run = lockChain.then(fn, fn);
  lockChain = run.then(() => {}, () => {});
  return run;
}

async function nextSeq() {
  const counter = await Counter.findOneAndUpdate(
    { _id: 'activity' },
    { $inc: { seq: 1 } },
    { upsert: true, new: true }
  );
  return counter.seq;
}

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function snapshot(user) {
  return {
    user: user._id,
    name: user.name,
    email: user.email,
    division: user.division || '',
  };
}

function isOpen(event, festival) {
  return Boolean(
    event && event.published && !event.cancelled && festival &&
    festival.clock >= event.opensAt && festival.clock < event.closesAt
  );
}

async function audit({ festival, event, action, actor, before, after }) {
  return Audit.create({
    event: event ? event._id : null,
    eventCode: event ? event.code : '',
    action,
    actor: actor ? actor.name + ' (' + actor.email + ')' : 'System',
    actorRole: actor ? actor.role : 'system',
    festivalTime: festival.clock,
    before: before ?? null,
    after: after ?? null,
    seq: await nextSeq(),
  });
}

// One invoice per confirmed entry, including entries confirmed before the
// program was released. The original confirmation time fixes the charge.
function ensureInvoice(entry, event) {
  if (!entry.invoice) entry.invoice = {};
  if (entry.invoice.charge === null || entry.invoice.charge === undefined) {
    if (!entry.confirmedAt) return entry.invoice;
    const amounts = finalLogic.invoiceAmounts(
      event.fee, event.opensAt, event.closesAt, entry.confirmedAt
    );
    entry.invoice.originalFee = amounts.originalFee;
    entry.invoice.discount = amounts.discount;
    entry.invoice.charge = amounts.charge;
    if (entry.invoice.verifiedAmount === undefined) entry.invoice.verifiedAmount = 0;
    if (entry.invoice.refundEntitlement === undefined) entry.invoice.refundEntitlement = 0;
    if (entry.invoice.refundedAmount === undefined) entry.invoice.refundedAmount = 0;
  }
  return entry.invoice;
}

function invoiceSummary(entry, event) {
  const invoice = ensureInvoice(entry, event || { fee: 0, opensAt: entry.submittedAt, closesAt: entry.submittedAt });
  const charge = invoice.charge;
  const verified = invoice.verifiedAmount || 0;
  const balance = charge === null || charge === undefined || invoice.balanceVoided
    ? 0 : Math.max(0, charge - verified);
  return {
    originalFee: invoice.originalFee,
    discount: invoice.discount,
    charge,
    verifiedAmount: verified,
    balance,
    settled: charge !== null && charge !== undefined && !invoice.balanceVoided && balance === 0,
    balanceVoided: Boolean(invoice.balanceVoided),
    refundEntitlement: invoice.refundEntitlement || 0,
    refundedAmount: invoice.refundedAmount || 0,
    refundStillDue: Math.max(0, (invoice.refundEntitlement || 0) - (invoice.refundedAmount || 0)),
    refundKind: invoice.refundKind || '',
  };
}

function scheduleOf(event) {
  if (!event || !event.festivalDay || event.startMin === null || event.startMin === undefined) return null;
  return { day: event.festivalDay, startMin: event.startMin, endMin: event.endMin, venueCode: event.venueCode };
}

// A confirmed participant cannot be booked for overlapping sessions.
// Returns the conflicting scheduled events for these members.
async function memberScheduleConflicts(event, memberIds) {
  const schedule = scheduleOf(event);
  if (!schedule || !memberIds.length) return [];
  const others = await Event.find({
    _id: { $ne: event._id },
    published: true,
    cancelled: { $ne: true },
    festivalDay: schedule.day,
  });
  const overlapping = others.filter((other) =>
    finalLogic.sessionsOverlap(schedule, scheduleOf(other) || { day: -1, startMin: 0, endMin: 0 })
  );
  if (!overlapping.length) return [];
  const conflicts = [];
  for (const other of overlapping) {
    const entries = await Entry.find({
      event: other._id, status: 'confirmed', memberIds: { $in: memberIds },
    });
    for (const entry of entries) conflicts.push({ event: other, entry });
  }
  return conflicts;
}

async function requireFestivalEvent(code) {
  const event = await Event.findOne({ code: clean(code).toUpperCase() });
  if (!event) fail(404, 'Event not found.');
  return event;
}

async function notify({ recipientId, festival, event, action, message, entry, team, teamName, at }) {
  return Notice.create({
    recipient: recipientId,
    event: event ? event._id : null,
    eventCode: event ? event.code : '',
    action,
    message,
    entry: entry ? entry._id : null,
    team: team ? team._id : (entry && entry.team ? entry.team : null),
    teamName: teamName || (entry ? entry.teamName : '') || '',
    createdAt: at || festival.clock,
    seq: await nextSeq(),
    read: false,
  });
}

function entryLabel(entry) {
  return entry.teamName
    ? 'team "' + entry.teamName + '" (entry ' + entry._id + ')'
    : 'entry ' + entry._id;
}

async function notifyRoster(entry, festival, event, action, message, at) {
  for (const member of entry.roster) {
    await notify({
      recipientId: member.user,
      festival,
      event,
      action,
      message,
      entry,
      at,
    });
  }
}

async function confirmedCounts(memberIds) {
  const query = { status: 'confirmed' };
  if (memberIds && memberIds.length) query.memberIds = { $in: memberIds };
  const entries = await Entry.find(query).select('memberIds');
  return confirmedCountByMember(entries);
}

async function allowanceFor(userId) {
  const counts = await confirmedCounts([userId]);
  const confirmed = confirmedCountFor(counts, userId);
  return {
    limit: ALLOWANCE_LIMIT,
    confirmed,
    remaining: remainingAllowance(counts, userId),
  };
}

async function activeEntryFor(eventId, userId) {
  return Entry.findOne({
    event: eventId,
    status: { $in: ACTIVE_STATUSES },
    memberIds: userId,
  });
}

async function activeTeamFor(eventId, userId) {
  return Team.findOne({
    event: eventId,
    status: 'active',
    members: userId,
  });
}

async function expirePendingInvitations(filter, at) {
  const pending = await Invitation.find({ ...filter, status: 'pending' });
  for (const invitation of pending) {
    invitation.status = 'expired';
    invitation.outcomeAt = at;
    await invitation.save();
  }
  return pending.length;
}

// Promote eligible waiting entries across all open events until no open
// event has both a vacancy and an eligible waiting claim. Confirmations
// are never displaced. Lowest fee first, then ascending event code.
async function settle(festival) {
  let promoted = 0;
  for (;;) {
    const openEvents = await Event.find({
      published: true,
      cancelled: { $ne: true },
      opensAt: { $lte: festival.clock },
      closesAt: { $gt: festival.clock },
    });
    if (!openEvents.length) break;

    const counts = await confirmedCounts();
    const candidates = [];
    for (const event of openEvents) {
      const occupancy = await Entry.countDocuments({
        event: event._id,
        status: 'confirmed',
      });
      if (occupancy >= event.capacity) continue;
      const waiting = await Entry.find({ event: event._id, status: 'waiting' });
      let entry = null;
      for (const claim of sortQueue(waiting)) {
        if (blockingMembers(claim, counts).length) continue;
        const conflicts = await memberScheduleConflicts(event, claim.memberIds);
        if (conflicts.length) continue;
        entry = claim;
        break;
      }
      if (entry) candidates.push({ event, entry, fee: event.fee, code: event.code });
    }
    if (!candidates.length) break;

    const { event, entry } = sortSettlementCandidates(candidates)[0];
    entry.status = 'confirmed';
    entry.confirmedAt = festival.clock;
    ensureInvoice(entry, event);
    await entry.save();
    promoted += 1;
    await audit({
      festival, event, action: 'waiting-promotion', actor: null,
      before: { entryId: String(entry._id), status: 'waiting' },
      after: { entryId: String(entry._id), status: 'confirmed' },
    });
    await notifyRoster(
      entry,
      festival,
      event,
      'promotion',
      event.code + ' ' + event.title + ': ' + entryLabel(entry) +
        ' has been promoted from the waiting list and is now confirmed.'
    );
  }
  return promoted;
}

// Process every registration closing crossed by a clock advance:
// outstanding invitations and waiting entries expire, waiting teams
// unlock, confirmations stand.
async function processClosings(festival, oldClock, newClock) {
  const crossed = await Event.find({
    published: true,
    closesAt: { $gt: oldClock, $lte: newClock },
  }).sort({ closesAt: 1, code: 1 });

  let expiredInvitations = 0;
  let expiredEntries = 0;
  for (const event of crossed) {
    expiredInvitations += await expirePendingInvitations(
      { event: event._id },
      event.closesAt
    );
    const waiting = await Entry.find({ event: event._id, status: 'waiting' });
    for (const entry of sortQueue(waiting)) {
      entry.status = 'expired';
      entry.expiredAt = event.closesAt;
      await entry.save();
      expiredEntries += 1;
      if (entry.team) {
        await Team.updateOne(
          { _id: entry.team, status: 'active' },
          { $set: { locked: false } }
        );
      }
      await notifyRoster(
        entry,
        festival,
        event,
        'waiting-expired',
        event.code + ' ' + event.title + ': ' + entryLabel(entry) +
          ' expired on the waiting list when registration closed.',
        event.closesAt
      );
    }
  }
  return { expiredInvitations, expiredEntries };
}

// ---------- Serializers ----------

function serializeRoster(roster) {
  return (roster || []).map((member) => ({
    id: member.user,
    name: member.name,
    email: member.email,
    division: member.division,
  }));
}

function serializeEntry(entry, extra = {}) {
  const event = entry.event && entry.event.code ? entry.event : null;
  return {
    id: entry._id,
    eventId: event ? event._id : entry.event,
    eventCode: entry.eventCode,
    eventTitle: entry.eventTitle,
    format: entry.kind,
    fee: event ? event.fee : undefined,
    eventState: extra.eventState,
    closesAt: event ? event.closesAt : undefined,
    teamId: entry.team,
    teamName: entry.teamName,
    roster: serializeRoster(entry.roster),
    captain: {
      id: entry.captain.user,
      name: entry.captain.name,
      email: entry.captain.email,
      division: entry.captain.division,
    },
    division: entry.division,
    status: entry.status,
    submittedAt: entry.submittedAt,
    seq: entry.seq,
    confirmedAt: entry.confirmedAt,
    withdrawnAt: entry.withdrawnAt,
    withdrawalReason: entry.withdrawalReason,
    withdrawnBy: entry.withdrawnBy && entry.withdrawnBy.user
      ? {
          id: entry.withdrawnBy.user,
          name: entry.withdrawnBy.name,
          role: entry.withdrawnBy.role,
        }
      : null,
    expiredAt: entry.expiredAt,
    invoice: entry.confirmedAt ? invoiceSummary(entry, event) : null,
    queuePosition: extra.queuePosition ?? null,
    blockingMembers: extra.blockingMembers
      ? serializeRoster(extra.blockingMembers)
      : [],
  };
}

function serializeInvitation(invitation, viewerId) {
  return {
    id: invitation._id,
    eventCode: invitation.eventCode,
    teamId: invitation.team,
    teamName: invitation.teamName,
    sender: {
      id: invitation.sender,
      name: invitation.senderName,
      email: invitation.senderEmail,
    },
    recipient: {
      id: invitation.recipient,
      name: invitation.recipientName,
      email: invitation.recipientEmail,
    },
    direction: viewerId && String(invitation.recipient) === String(viewerId)
      ? 'received'
      : 'sent',
    status: invitation.status,
    createdAt: invitation.createdAt,
    seq: invitation.seq,
    outcomeAt: invitation.outcomeAt,
  };
}

function serializeNotice(notice) {
  return {
    id: notice._id,
    eventCode: notice.eventCode,
    action: notice.action,
    message: notice.message,
    entryId: notice.entry,
    teamId: notice.team,
    teamName: notice.teamName,
    createdAt: notice.createdAt,
    seq: notice.seq,
    read: notice.read,
  };
}

async function serializeTeam(team, festival) {
  const event = team.event && team.event.code
    ? team.event
    : await Event.findById(team.event);
  const captain = team.captain && team.captain.name
    ? team.captain
    : await User.findById(team.captain);
  const members = team.members.length && team.members[0].name
    ? team.members
    : await User.find({ _id: { $in: team.members } });
  const memberById = new Map(members.map((member) => [String(member._id), member]));
  const roster = team.members
    .map((id) => memberById.get(String(id && id._id ? id._id : id)))
    .filter(Boolean)
    .map((member) => ({
      id: member._id,
      name: member.name,
      email: member.email,
      division: member.division,
    }));
  const outstanding = await Invitation.find({
    team: team._id,
    status: 'pending',
  }).sort({ seq: 1 });
  const activeEntry = await Entry.findOne({
    team: team._id,
    status: { $in: ACTIVE_STATUSES },
  });
  let queuePosition = null;
  if (activeEntry && activeEntry.status === 'waiting') {
    const waiting = sortQueue(
      await Entry.find({ event: event._id, status: 'waiting' })
    );
    const index = waiting.findIndex(
      (entry) => String(entry._id) === String(activeEntry._id)
    );
    queuePosition = index >= 0 ? index + 1 : null;
  }
  return {
    id: team._id,
    name: team.name,
    eventCode: event ? event.code : '',
    eventTitle: event ? event.title : '',
    eventState: event && festival ? eventState(event, festival.clock) : '',
    closesAt: event ? event.closesAt : null,
    captain: captain
      ? { id: captain._id, name: captain.name, email: captain.email }
      : null,
    roster,
    locked: team.locked,
    status: team.status,
    outstandingInvitations: outstanding.map((invitation) =>
      serializeInvitation(invitation)
    ),
    registrationStatus: activeEntry ? activeEntry.status : 'Not entered',
    entryId: activeEntry ? activeEntry._id : null,
    queuePosition,
    createdAt: team.createdAt,
  };
}

// Occupancy / vacancies / queue size per event, plus the viewer's own
// active status and queue position when signed in as a participant.
async function statsForEvents(events, viewer) {
  const stats = new Map();
  if (!events.length) return stats;
  const active = await Entry.find({
    event: { $in: events.map((event) => event._id) },
    status: { $in: ACTIVE_STATUSES },
  });
  for (const event of events) {
    const own = active.filter(
      (entry) => String(entry.event) === String(event._id)
    );
    const occupancy = own.filter((entry) => entry.status === 'confirmed').length;
    const waiting = sortQueue(own.filter((entry) => entry.status === 'waiting'));
    const mine = viewer && viewer.role === 'participant'
      ? own.find((entry) =>
          entry.memberIds.some((id) => String(id) === String(viewer._id))
        )
      : null;
    let myQueuePosition = null;
    if (mine && mine.status === 'waiting') {
      const index = waiting.findIndex(
        (entry) => String(entry._id) === String(mine._id)
      );
      myQueuePosition = index >= 0 ? index + 1 : null;
    }
    stats.set(String(event._id), {
      occupancy,
      vacancies: Math.max(0, event.capacity - occupancy),
      queueSize: waiting.length,
      myStatus: mine ? mine.status : null,
      myEntryId: mine ? mine._id : null,
      myQueuePosition,
    });
  }
  return stats;
}

async function queuePositions(eventId) {
  const waiting = sortQueue(
    await Entry.find({ event: eventId, status: 'waiting' })
  );
  const positions = new Map();
  waiting.forEach((entry, index) => {
    positions.set(String(entry._id), index + 1);
  });
  return positions;
}

// ---------- Entry decision ----------

async function assertNoDuplicateActive(event, rosterUsers) {
  for (const user of rosterUsers) {
    const duplicate = await activeEntryFor(event._id, user._id);
    if (duplicate) {
      fail(
        400,
        user.name + ' already has an active entry for ' + event.code + '.'
      );
    }
  }
}

// Decide a fully validated entry request. Settlement runs first so
// eligible waiting claims always precede a new applicant.
async function decideEntry({ festival, event, rosterUsers, captainUser, team }) {
  await settle(festival);

  const occupancy = await Entry.countDocuments({
    event: event._id,
    status: 'confirmed',
  });
  const counts = await confirmedCounts(rosterUsers.map((user) => user._id));
  const roster = rosterUsers.map(snapshot);
  const blocked = blockingMembers({ roster }, counts);

  const conflicts = await memberScheduleConflicts(
    event, rosterUsers.map((user) => user._id)
  );
  let status;
  if (occupancy < event.capacity) {
    // A schedule conflict involving even one member prevents
    // confirmation; the claim waits instead. Allowance block declines.
    status = blocked.length ? 'declined' : conflicts.length ? 'waiting' : 'confirmed';
  } else {
    status = 'waiting';
  }

  const entry = await Entry.create({
    event: event._id,
    eventCode: event.code,
    eventTitle: event.title,
    kind: event.format,
    team: team ? team._id : null,
    teamName: team ? team.name : '',
    roster,
    memberIds: rosterUsers.map((user) => user._id),
    captain: snapshot(captainUser),
    division: captainUser.division,
    status,
    submittedAt: festival.clock,
    seq: await nextSeq(),
    confirmedAt: status === 'confirmed' ? festival.clock : null,
  });
  if (status === 'confirmed') {
    ensureInvoice(entry, event);
    await entry.save();
  }

  if (team && status !== 'declined') {
    team.locked = true;
    await team.save();
    await expirePendingInvitations({ team: team._id }, festival.clock);
  }

  const decisionText =
    status === 'confirmed'
      ? 'has been confirmed'
      : status === 'waiting'
        ? 'has joined the waiting list'
        : 'was declined because a member has reached the limit of ' +
          ALLOWANCE_LIMIT + ' confirmed entries';
  await notifyRoster(
    entry,
    festival,
    event,
    'initial-decision',
    event.code + ' ' + event.title + ': ' + entryLabel(entry) + ' ' +
      decisionText + '.'
  );
  return entry;
}

async function requestWorkshopPlace({ festival, user, code }) {
  const event = await requireFestivalEvent(code);
  if (event.format !== 'Workshop') {
    fail(400, 'Competitions are entered as a team. Form or join a team first.');
  }
  if (!isOpen(event, festival)) {
    fail(400, 'Registration for ' + event.code + ' is not open.');
  }
  await assertNoDuplicateActive(event, [user]);
  const entry = await decideEntry({
    festival,
    event,
    rosterUsers: [user],
    captainUser: user,
    team: null,
  });
  return { event, entry };
}

async function loadTeam(teamId) {
  if (!mongoose.isValidObjectId(teamId)) fail(404, 'Team not found.');
  const team = await Team.findById(teamId);
  if (!team || team.status !== 'active') fail(404, 'Team not found.');
  return team;
}

async function submitTeamEntry({ festival, user, teamId }) {
  const team = await loadTeam(teamId);
  if (String(team.captain) !== String(user._id)) {
    fail(403, 'Only the team captain can enter the team.');
  }
  const event = await Event.findById(team.event);
  if (!event || !isOpen(event, festival)) {
    fail(400, 'Registration for this competition is not open.');
  }
  if (team.locked) {
    fail(400, 'This team already has an active entry and its roster is locked.');
  }
  if (team.members.length < 2 || team.members.length > MAX_TEAM_SIZE) {
    fail(400, 'A team entry must submit 2 to 4 accepted members together.');
  }
  const rosterUsers = [];
  for (const memberId of team.members) {
    const member = await User.findById(memberId);
    if (!member || member.role !== 'participant') {
      fail(400, 'Every team member must be a registered participant.');
    }
    rosterUsers.push(member);
  }
  await assertNoDuplicateActive(event, rosterUsers);
  const entry = await decideEntry({
    festival,
    event,
    rosterUsers,
    captainUser: user,
    team,
  });
  return { event, entry, team };
}

// Withdrawal by the workshop entrant, the captain recorded on the entry,
// or the event owner (who must give a reason). Repeating a withdrawal is
// a no-op with no further notice.
async function withdrawEntry({ festival, user, entryId, reason }) {
  if (!mongoose.isValidObjectId(entryId)) fail(404, 'Entry not found.');
  const entry = await Entry.findById(entryId);
  if (!entry) fail(404, 'Entry not found.');
  const event = await Event.findById(entry.event);
  if (!event) fail(404, 'Event not found.');

  const isCaptain =
    user.role === 'participant' &&
    String(entry.captain.user) === String(user._id);
  const isOwner =
    user.role === 'organizer' &&
    String(event.owner) === String(user._id);
  if (!isCaptain && !isOwner) {
    fail(403, 'Only the entrant, the recorded team captain or the event owner can withdraw this entry.');
  }
  if (isOwner && !clean(reason)) {
    fail(400, 'The event owner must give a reason for withdrawing an entry.');
  }
  if (entry.status === 'withdrawn') {
    return { event, entry, repeated: true };
  }
  if (!ACTIVE_STATUSES.includes(entry.status)) {
    fail(400, 'Only an active entry can be withdrawn.');
  }
  if (!(festival.clock < event.closesAt)) {
    fail(400, 'Registration has closed, so this entry can no longer be withdrawn.');
  }

  const wasConfirmed = entry.status === 'confirmed';
  let refundNote = '';
  if (wasConfirmed) {
    ensureInvoice(entry, event);
    const kind = isOwner ? 'organizer' : 'voluntary';
    entry.invoice.refundKind = kind;
    entry.invoice.refundEntitlement = finalLogic.refundEntitlement(
      entry.invoice.verifiedAmount || 0, kind
    );
    entry.invoice.balanceVoided = true;
    await Payment.updateMany(
      { entry: entry._id, status: 'pending' },
      { $set: { status: 'void' } }
    );
    if (entry.invoice.refundEntitlement > 0) {
      refundNote = ' Refund entitlement: PKR ' + entry.invoice.refundEntitlement + '.';
    }
  }
  entry.status = 'withdrawn';
  entry.withdrawnAt = festival.clock;
  entry.withdrawalReason = clean(reason);
  entry.withdrawnBy = { user: user._id, name: user.name, role: user.role };
  await entry.save();

  if (entry.team) {
    await Team.updateOne(
      { _id: entry.team, status: 'active' },
      { $set: { locked: false } }
    );
  }

  await notifyRoster(
    entry,
    festival,
    event,
    'withdrawal',
    event.code + ' ' + event.title + ': ' + entryLabel(entry) +
      ' was withdrawn' +
      (entry.withdrawalReason ? '. Reason: ' + entry.withdrawalReason : '.') +
      refundNote
  );

  await audit({
    festival, event, action: 'withdrawal', actor: user,
    before: { entryId: String(entry._id), status: wasConfirmed ? 'confirmed' : 'waiting' },
    after: {
      entryId: String(entry._id), status: 'withdrawn',
      refundEntitlement: entry.invoice ? entry.invoice.refundEntitlement : 0,
    },
  });
  if (wasConfirmed) {
    await settle(festival);
  } else {
    // A waiting withdrawal frees no place, but settlement is harmless and
    // keeps the "no vacancy while an eligible claim exists" invariant.
    await settle(festival);
  }
  return { event, entry, repeated: false };
}

// ---------- Teams and invitations ----------

async function formTeam({ festival, user, code, name }) {
  const event = await requireFestivalEvent(code);
  if (event.format !== 'Competition') {
    fail(400, 'Teams are only for competitions. Workshops are entered individually.');
  }
  if (!isOpen(event, festival)) {
    fail(400, 'Registration for ' + event.code + ' is not open.');
  }
  const teamName = clean(name);
  if (!teamName) fail(400, 'A team name is required.');
  if (teamName.length > 80) fail(400, 'Team name is too long.');
  if (await activeTeamFor(event._id, user._id)) {
    fail(400, 'You already belong to a team for ' + event.code + '.');
  }
  if (await activeEntryFor(event._id, user._id)) {
    fail(400, 'You already have an active entry for ' + event.code + '.');
  }

  const team = await Team.create({
    event: event._id,
    name: teamName,
    captain: user._id,
    members: [user._id],
    locked: false,
    status: 'active',
    createdAt: festival.clock,
    seq: await nextSeq(),
  });
  await expirePendingInvitations(
    { event: event._id, recipient: user._id },
    festival.clock
  );
  return { event, team };
}

async function inviteToTeam({ festival, user, teamId, email }) {
  const team = await loadTeam(teamId);
  if (String(team.captain) !== String(user._id)) {
    fail(403, 'Only the team captain can invite participants.');
  }
  const event = await Event.findById(team.event);
  if (!event || !isOpen(event, festival)) {
    fail(400, 'Registration for this competition is not open.');
  }
  if (team.locked) {
    fail(400, 'This team roster is locked by an active entry.');
  }
  if (team.members.length >= MAX_TEAM_SIZE) {
    fail(400, 'This team already has the maximum of 4 accepted members.');
  }
  const recipientEmail = clean(email).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipientEmail)) {
    fail(400, 'Enter a valid email address.');
  }
  const recipient = await User.findOne({ email: recipientEmail });
  if (!recipient || recipient.role !== 'participant') {
    fail(400, 'No registered participant has that email address.');
  }
  if (team.members.some((id) => String(id) === String(recipient._id))) {
    fail(400, recipient.name + ' is already a member of this team.');
  }
  if (await activeTeamFor(event._id, recipient._id)) {
    fail(400, recipient.name + ' already belongs to a team for ' + event.code + '.');
  }
  const outstanding = await Invitation.findOne({
    team: team._id,
    recipient: recipient._id,
    status: 'pending',
  });
  if (outstanding) {
    fail(400, 'This team already has an outstanding invitation to ' + recipient.name + '.');
  }

  const invitation = await Invitation.create({
    event: event._id,
    eventCode: event.code,
    team: team._id,
    teamName: team.name,
    sender: user._id,
    senderName: user.name,
    senderEmail: user.email,
    recipient: recipient._id,
    recipientName: recipient.name,
    recipientEmail: recipient.email,
    status: 'pending',
    createdAt: festival.clock,
    seq: await nextSeq(),
  });
  await notify({
    recipientId: recipient._id,
    festival,
    event,
    action: 'invitation',
    message:
      event.code + ' ' + event.title + ': ' + user.name +
      ' invited you to join team "' + team.name + '".',
    team,
    teamName: team.name,
  });
  return { event, team, invitation };
}

async function loadInvitation(invitationId) {
  if (!mongoose.isValidObjectId(invitationId)) fail(404, 'Invitation not found.');
  const invitation = await Invitation.findById(invitationId);
  if (!invitation) fail(404, 'Invitation not found.');
  return invitation;
}

async function revokeInvitation({ festival, user, invitationId }) {
  const invitation = await loadInvitation(invitationId);
  const team = await Team.findById(invitation.team);
  if (!team || String(team.captain) !== String(user._id)) {
    fail(403, 'Only the team captain can revoke this invitation.');
  }
  if (invitation.status !== 'pending') {
    fail(400, 'Only an outstanding invitation can be revoked.');
  }
  const event = await Event.findById(invitation.event);
  invitation.status = 'revoked';
  invitation.outcomeAt = festival.clock;
  await invitation.save();
  await notify({
    recipientId: invitation.recipient,
    festival,
    event,
    action: 'invitation-revoked',
    message:
      invitation.eventCode + (event ? ' ' + event.title : '') +
      ': your invitation to join team "' + invitation.teamName +
      '" was revoked.',
    team,
    teamName: invitation.teamName,
  });
  return { invitation };
}

async function respondToInvitation({ festival, user, invitationId, accept }) {
  const invitation = await loadInvitation(invitationId);
  if (String(invitation.recipient) !== String(user._id)) {
    fail(403, 'Only the invitation recipient can respond to it.');
  }
  if (invitation.status !== 'pending') {
    fail(400, 'This invitation is no longer outstanding.');
  }
  const team = await Team.findById(invitation.team);
  const event = await Event.findById(invitation.event);
  if (!team || team.status !== 'active' || !event) {
    fail(400, 'This team is no longer available.');
  }

  if (!accept) {
    invitation.status = 'declined';
    invitation.outcomeAt = festival.clock;
    await invitation.save();
    await notify({
      recipientId: team.captain,
      festival,
      event,
      action: 'invitation-declined',
      message:
        event.code + ' ' + event.title + ': ' + user.name +
        ' declined the invitation to join team "' + team.name + '".',
      team,
      teamName: team.name,
    });
    return { invitation, team, event };
  }

  if (!isOpen(event, festival)) {
    fail(400, 'Registration for ' + event.code + ' is not open.');
  }
  if (team.locked) {
    fail(400, 'This team roster is locked by an active entry.');
  }
  if (team.members.length >= MAX_TEAM_SIZE) {
    fail(400, 'This team already has the maximum of 4 accepted members.');
  }
  if (team.members.some((id) => String(id) === String(user._id))) {
    fail(400, 'You are already a member of this team.');
  }
  if (await activeTeamFor(event._id, user._id)) {
    fail(400, 'You already belong to a team for ' + event.code + '.');
  }
  if (await activeEntryFor(event._id, user._id)) {
    fail(400, 'You already have an active entry for ' + event.code + '.');
  }

  team.members.push(user._id);
  await team.save();
  invitation.status = 'accepted';
  invitation.outcomeAt = festival.clock;
  await invitation.save();
  await expirePendingInvitations(
    { event: event._id, recipient: user._id },
    festival.clock
  );
  await notify({
    recipientId: team.captain,
    festival,
    event,
    action: 'invitation-accepted',
    message:
      event.code + ' ' + event.title + ': ' + user.name +
      ' accepted the invitation and joined team "' + team.name + '".',
    team,
    teamName: team.name,
  });
  return { invitation, team, event };
}

async function leaveTeam({ festival, user, teamId }) {
  const team = await loadTeam(teamId);
  if (!team.members.some((id) => String(id) === String(user._id))) {
    fail(403, 'You are not a member of this team.');
  }
  const event = await Event.findById(team.event);
  if (!event || !isOpen(event, festival)) {
    fail(400, 'Membership can only change while registration is open.');
  }
  if (team.locked) {
    fail(400, 'This team roster is locked by an active entry.');
  }

  const isCaptain = String(team.captain) === String(user._id);
  if (isCaptain && team.members.length > 1) {
    fail(400, 'Transfer team leadership to another accepted member before leaving.');
  }
  if (isCaptain) {
    team.status = 'dissolved';
    team.locked = false;
    await team.save();
    await expirePendingInvitations({ team: team._id }, festival.clock);
    return { team, dissolved: true };
  }
  team.members = team.members.filter(
    (id) => String(id) !== String(user._id)
  );
  await team.save();
  return { team, dissolved: false };
}

async function transferCaptaincy({ festival, user, teamId, memberId, email }) {
  const team = await loadTeam(teamId);
  if (String(team.captain) !== String(user._id)) {
    fail(403, 'Only the team captain can transfer leadership.');
  }
  const event = await Event.findById(team.event);
  if (!event || !isOpen(event, festival)) {
    fail(400, 'Membership can only change while registration is open.');
  }
  if (team.locked) {
    fail(400, 'This team roster is locked by an active entry.');
  }
  let target = null;
  if (memberId && mongoose.isValidObjectId(memberId)) {
    target = await User.findById(memberId);
  } else if (clean(email)) {
    target = await User.findOne({ email: clean(email).toLowerCase() });
  }
  if (
    !target ||
    String(target._id) === String(user._id) ||
    !team.members.some((id) => String(id) === String(target._id))
  ) {
    fail(400, 'Choose another accepted member of this team as the new captain.');
  }
  team.captain = target._id;
  await team.save();
  return { team };
}

// ---------- Queries ----------

async function myEntries(user, festival) {
  const entries = await Entry.find({ memberIds: user._id })
    .populate('event', 'code title fee closesAt opensAt published')
    .sort({ seq: -1 });
  const counts = await confirmedCounts();
  const result = [];
  for (const entry of entries) {
    let queuePosition = null;
    if (entry.status === 'waiting') {
      const positions = await queuePositions(entry.event._id || entry.event);
      queuePosition = positions.get(String(entry._id)) ?? null;
    }
    result.push(serializeEntry(entry, {
      queuePosition,
      blockingMembers: entry.status === 'waiting'
        ? blockingMembers(entry, counts)
        : [],
      eventState: entry.event && festival
        ? eventState(entry.event, festival.clock)
        : undefined,
    }));
  }
  return { entries: result, allowance: await allowanceFor(user._id) };
}

async function myTeams(user, festival) {
  const teams = await Team.find({
    status: 'active',
    members: user._id,
  }).sort({ seq: -1 });
  const result = [];
  for (const team of teams) result.push(await serializeTeam(team, festival));
  return result;
}

async function myInvitations(user) {
  const invitations = await Invitation.find({
    $or: [{ recipient: user._id }, { sender: user._id }],
  }).sort({ seq: -1 });
  return invitations.map((invitation) =>
    serializeInvitation(invitation, user._id)
  );
}

async function myNotices(user) {
  const notices = await Notice.find({ recipient: user._id }).sort({ seq: -1 });
  return {
    notices: notices.map(serializeNotice),
    unreadCount: notices.filter((notice) => !notice.read).length,
  };
}

async function markNoticeRead(user, noticeId) {
  if (!mongoose.isValidObjectId(noticeId)) fail(404, 'Notice not found.');
  const notice = await Notice.findById(noticeId);
  if (!notice || String(notice.recipient) !== String(user._id)) {
    fail(404, 'Notice not found.');
  }
  if (!notice.read) {
    notice.read = true;
    await notice.save();
  }
  return notice;
}

async function markAllNoticesRead(user) {
  await Notice.updateMany(
    { recipient: user._id, read: false },
    { $set: { read: true } }
  );
  return myNotices(user);
}

async function unreadNoticeCount(user) {
  return Notice.countDocuments({ recipient: user._id, read: false });
}

// Organizer inspection: only the owner's own event, with ordered claims,
// rosters, entry status and every member blocking a waiting claim.
async function organizerClaims({ festival, user, code }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Organizers can only inspect their own events.');
  }
  const entries = await Entry.find({ event: event._id });
  const counts = await confirmedCounts();
  const waiting = sortQueue(entries.filter((entry) => entry.status === 'waiting'));
  const positions = new Map(
    waiting.map((entry, index) => [String(entry._id), index + 1])
  );
  const confirmed = entries
    .filter((entry) => entry.status === 'confirmed')
    .sort((a, b) => a.seq - b.seq);
  const others = entries
    .filter((entry) => !ACTIVE_STATUSES.includes(entry.status))
    .sort((a, b) => b.seq - a.seq);
  const ordered = [...waiting, ...confirmed, ...others];
  const occupancy = confirmed.length;
  return {
    event,
    stats: {
      capacity: event.capacity,
      occupancy,
      vacancies: Math.max(0, event.capacity - occupancy),
      queueSize: waiting.length,
    },
    claims: ordered.map((entry) =>
      serializeEntry(entry, {
        queuePosition: positions.get(String(entry._id)) ?? null,
        blockingMembers: entry.status === 'waiting'
          ? blockingMembers(entry, counts)
          : [],
        eventState: festival ? eventState(event, festival.clock) : undefined,
      })
    ),
  };
}

module.exports = {
  withLock,
  fail,
  clean,
  nextSeq,
  notify,
  notifyRoster,
  entryLabel,
  audit,
  ensureInvoice,
  invoiceSummary,
  scheduleOf,
  memberScheduleConflicts,
  requireFestivalEvent,
  isOpen,
  settle,
  processClosings,
  statsForEvents,
  allowanceFor,
  serializeEntry,
  serializeTeam,
  serializeInvitation,
  serializeNotice,
  requestWorkshopPlace,
  submitTeamEntry,
  withdrawEntry,
  formTeam,
  inviteToTeam,
  revokeInvitation,
  respondToInvitation,
  leaveTeam,
  transferCaptaincy,
  myEntries,
  myTeams,
  myInvitations,
  myNotices,
  markNoticeRead,
  markAllNoticesRead,
  unreadNoticeCount,
  organizerClaims,
  activeTeamFor,
};
