// Final task: program allocation, invoices and payments, attendance,
// judges and results, appeals, cancellation and refunds, reports, audit.

const mongoose = require('mongoose');
const Event = require('./models/Event');
const User = require('./models/User');
const { Team, Invitation, Entry } = require('./models/Participation');
const {
  Venue, Payment, Refund, Attendance, JudgeAssignment, Evaluation,
  Publication, Appeal, Audit,
} = require('./models/Final');
const participation = require('./participationService');
const {
  fail, clean, nextSeq, notify, notifyRoster, entryLabel, audit,
  ensureInvoice, invoiceSummary, scheduleOf, memberScheduleConflicts,
  requireFestivalEvent,
} = participation;
const logic = require('./finalLogic');
const { eventState } = require('./utils');

function fmtTime(min) {
  if (min === null || min === undefined) return '';
  return String(Math.floor(min / 60)).padStart(2, '0') + ':' +
    String(min % 60).padStart(2, '0');
}

function serializeSchedule(event) {
  const schedule = scheduleOf(event);
  if (!schedule) return null;
  return {
    venueCode: event.venueCode,
    venueName: event.venueName,
    festivalDay: event.festivalDay,
    dayDate: event.dayDate,
    startMin: event.startMin,
    endMin: event.endMin,
    start: fmtTime(event.startMin),
    end: fmtTime(event.endMin),
    version: event.scheduleVersion,
  };
}

function festivalDays(festival) {
  const days = [];
  const start = new Date(festival.firstDate + 'T00:00:00Z');
  for (let i = 0; i < 3; i += 1) {
    const date = new Date(start.getTime() + i * 86400000);
    days.push({ day: i + 1, date: date.toISOString().slice(0, 10) });
  }
  return days;
}

// ---------- Venues ----------

async function listVenues() {
  const venues = await Venue.find().sort({ code: 1 });
  return venues.map((venue) => ({
    id: venue._id, code: venue.code, name: venue.name, seats: venue.seats,
  }));
}

async function saveVenue({ festival, user, code, name, seats }) {
  const venueCode = clean(code).toUpperCase();
  const venueName = clean(name);
  const seatCount = Number(seats);
  if (!/^[A-Z0-9-]+$/.test(venueCode)) fail(400, 'Venue code must use uppercase letters, digits or hyphens.');
  if (!venueName) fail(400, 'Venue name is required.');
  if (!Number.isInteger(seatCount) || seatCount < 1) fail(400, 'Seat count must be a positive whole number.');

  let venue = await Venue.findOne({ code: venueCode });
  const before = venue ? { code: venue.code, name: venue.name, seats: venue.seats } : null;
  if (venue && seatCount < venue.seats) {
    // A capacity reduction must preserve every existing allocation.
    const allocated = await Event.find({ venueCode, cancelled: { $ne: true } });
    for (const event of allocated) {
      if (logic.seatsNeeded(event) > seatCount) {
        fail(400, 'Reducing ' + venueCode + ' to ' + seatCount +
          ' seats would break the existing allocation of ' + event.code +
          ', which needs ' + logic.seatsNeeded(event) + ' seats.');
      }
    }
  }
  if (!venue) venue = new Venue({ code: venueCode });
  venue.name = venueName;
  venue.seats = seatCount;
  await venue.save();
  await audit({
    festival, event: null, action: 'venue', actor: user,
    before, after: { code: venue.code, name: venue.name, seats: venue.seats },
  });
  return { id: venue._id, code: venue.code, name: venue.name, seats: venue.seats };
}

// ---------- Scheduling ----------

async function scheduleConflicts(event, candidate) {
  const conflicts = [];
  const others = await Event.find({
    _id: { $ne: event._id },
    published: true,
    cancelled: { $ne: true },
    festivalDay: candidate.day,
  });
  const overlapping = others.filter((other) => {
    const schedule = scheduleOf(other);
    return schedule && logic.sessionsOverlap(candidate, schedule);
  });
  for (const other of overlapping) {
    if (other.venueCode === candidate.venueCode) {
      conflicts.push({
        type: 'venue', eventCode: other.code,
        session: fmtTime(other.startMin) + '-' + fmtTime(other.endMin),
        detail: 'Venue ' + candidate.venueCode + ' is already booked by ' + other.code + '.',
      });
    }
  }
  // Confirmed participants of this event booked into overlapping sessions.
  const ownConfirmed = await Entry.find({ event: event._id, status: 'confirmed' });
  const memberIds = [...new Set(ownConfirmed.flatMap((entry) =>
    entry.memberIds.map(String)))];
  if (memberIds.length && overlapping.length) {
    const otherEntries = await Entry.find({
      event: { $in: overlapping.map((other) => other._id) },
      status: 'confirmed',
      memberIds: { $in: memberIds },
    });
    for (const otherEntry of otherEntries) {
      const affected = ownConfirmed.filter((entry) =>
        entry.memberIds.some((id) =>
          otherEntry.memberIds.some((otherId) => String(otherId) === String(id))));
      for (const entry of affected) {
        conflicts.push({
          type: 'participant', eventCode: otherEntry.eventCode,
          entryId: String(entry._id),
          session: '',
          detail: 'A confirmed member of entry ' + entry._id +
            ' is already booked into overlapping event ' + otherEntry.eventCode + '.',
        });
      }
    }
  }
  // Assigned judges of this event booked into overlapping sessions.
  const assignments = await JudgeAssignment.find({ event: event._id, active: true });
  if (assignments.length && overlapping.length) {
    const judgeIds = assignments.map((assignment) => assignment.judge);
    const judgeBookings = await JudgeAssignment.find({
      event: { $in: overlapping.map((other) => other._id) },
      active: true,
      judge: { $in: judgeIds },
    });
    for (const booking of judgeBookings) {
      conflicts.push({
        type: 'judge', eventCode: booking.eventCode,
        session: '',
        detail: 'Judge ' + booking.judgeName +
          ' is already assigned to overlapping event ' + booking.eventCode + '.',
      });
    }
  }
  return conflicts;
}

async function allocateEvent({ festival, user, code, venueCode, festivalDay, startMin, endMin, expectedVersion }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner can schedule this event.');
  }
  if (!event.published) fail(400, 'Only a published event can be scheduled.');
  if (event.cancelled) fail(400, 'A canceled event cannot be scheduled.');
  if (event.attendanceState !== 'not-open') {
    fail(400, 'Attendance has opened, so the venue and session are fixed.');
  }
  const day = Number(festivalDay);
  const start = Number(startMin);
  const end = Number(endMin);
  if (![1, 2, 3].includes(day)) fail(400, 'Choose festival day 1, 2 or 3.');
  if (!Number.isInteger(start) || !Number.isInteger(end) ||
      start < 540 || end > 1080 || end <= start ||
      start % 30 !== 0 || end % 30 !== 0) {
    fail(400, 'Sessions begin and end on the hour or half hour between 09:00 and 18:00, with positive duration.');
  }
  const venue = await Venue.findOne({ code: clean(venueCode).toUpperCase() });
  if (!venue) fail(400, 'Choose an existing venue.');
  if (venue.seats < logic.seatsNeeded(event)) {
    fail(400, venue.code + ' has ' + venue.seats + ' seats but ' + event.code +
      ' needs ' + logic.seatsNeeded(event) + ' seats.');
  }
  const isMove = Boolean(scheduleOf(event));
  if (isMove && Number(expectedVersion) !== event.scheduleVersion) {
    const error = new Error('This session has changed since you loaded it. Retrieve the current allocation and try again.');
    error.status = 409;
    error.current = serializeSchedule(event);
    throw error;
  }
  const candidate = { day, startMin: start, endMin: end, venueCode: venue.code };
  const conflicts = await scheduleConflicts(event, candidate);
  if (conflicts.length) {
    const error = new Error('This allocation conflicts with existing commitments.');
    error.status = 409;
    error.conflicts = conflicts;
    throw error;
  }
  const before = serializeSchedule(event);
  const days = festivalDays(festival);
  event.venueCode = venue.code;
  event.venueName = venue.name;
  event.festivalDay = day;
  event.dayDate = days[day - 1].date;
  event.startMin = start;
  event.endMin = end;
  event.scheduleVersion += 1;
  await event.save();
  await audit({
    festival, event, action: isMove ? 'allocation-move' : 'allocation', actor: user,
    before, after: serializeSchedule(event),
  });
  const confirmed = await Entry.find({ event: event._id, status: 'confirmed' });
  for (const entry of confirmed) {
    await notifyRoster(
      entry, festival, event, isMove ? 'session-moved' : 'session-allocated',
      event.code + ' ' + event.title + ' is scheduled on day ' + day +
        ' (' + event.dayDate + ') ' + fmtTime(start) + '-' + fmtTime(end) +
        ' at ' + venue.name + ' (' + venue.code + ').'
    );
  }
  // A schedule change can free waiting claims elsewhere.
  await participation.settle(festival);
  return event;
}

async function program({ festival, viewer, day, venueCode }) {
  const events = await Event.find({ published: true }).populate('owner', 'name');
  const stats = await participation.statsForEvents(events, viewer);
  let rows = events.map((event) => ({
    event,
    schedule: serializeSchedule(event),
    stats: stats.get(String(event._id)),
  }));
  if (day) rows = rows.filter((row) => row.schedule && row.schedule.festivalDay === Number(day));
  if (venueCode) rows = rows.filter((row) => row.schedule && row.schedule.venueCode === clean(venueCode).toUpperCase());
  rows.sort((a, b) => {
    const sa = a.schedule; const sb = b.schedule;
    if (sa && sb) return sa.festivalDay - sb.festivalDay || sa.startMin - sb.startMin || a.event.code.localeCompare(b.event.code);
    if (sa) return -1;
    if (sb) return 1;
    return a.event.code.localeCompare(b.event.code);
  });
  return {
    days: festivalDays(festival),
    venues: await listVenues(),
    events: rows.map(({ event, schedule, stats: eventStats }) => ({
      id: event._id, code: event.code, title: event.title,
      description: event.description, format: event.format,
      capacity: event.capacity, fee: event.fee,
      opensAt: event.opensAt, closesAt: event.closesAt,
      state: event.cancelled ? 'Cancelled' : eventState(event, festival.clock),
      organizerName: event.owner && event.owner.name ? event.owner.name : '',
      occupancy: eventStats.occupancy, vacancies: eventStats.vacancies,
      queueSize: eventStats.queueSize,
      scheduled: Boolean(schedule), schedule,
      attendanceState: event.attendanceState,
      cancelled: Boolean(event.cancelled),
      cancelledAt: event.cancelledAt,
      cancellationReason: event.cancellationReason,
    })),
  };
}

async function mySchedule({ festival, user }) {
  const entries = await Entry.find({
    memberIds: user._id, status: { $in: ['confirmed', 'waiting'] },
  });
  const confirmedSessions = [];
  const waiting = [];
  const unscheduled = [];
  for (const entry of entries) {
    const event = await Event.findById(entry.event);
    if (!event) continue;
    const row = {
      entryId: entry._id, eventCode: event.code, eventTitle: event.title,
      format: event.format, teamName: entry.teamName, status: entry.status,
      schedule: serializeSchedule(event),
      state: event.cancelled ? 'Cancelled' : eventState(event, festival.clock),
    };
    if (entry.status === 'waiting') waiting.push(row);
    else if (row.schedule) confirmedSessions.push(row);
    else unscheduled.push(row);
  }
  confirmedSessions.sort((a, b) =>
    a.schedule.festivalDay - b.schedule.festivalDay ||
    a.schedule.startMin - b.schedule.startMin);
  return { confirmedSessions, waiting, unscheduled };
}

// ---------- Invoices, payments, refunds ----------

async function loadEntry(entryId) {
  if (!mongoose.isValidObjectId(entryId)) fail(404, 'Entry not found.');
  const entry = await Entry.findById(entryId);
  if (!entry) fail(404, 'Entry not found.');
  return entry;
}

async function statementFor(inputEntry) {
  const entry = await Entry.findById(inputEntry._id) || inputEntry;
  const event = await Event.findById(entry.event);
  ensureInvoice(entry, event);
  if (entry.isModified()) await entry.save();
  const payments = await Payment.find({ entry: entry._id }).sort({ seq: 1 });
  const refunds = await Refund.find({ entry: entry._id }).sort({ seq: 1 });
  return {
    entry: participation.serializeEntry(entry),
    eventCode: entry.eventCode,
    eventTitle: entry.eventTitle,
    teamName: entry.teamName,
    roster: entry.roster.map((member) => ({
      id: member.user, name: member.name, email: member.email,
    })),
    captain: {
      id: entry.captain.user, name: entry.captain.name, email: entry.captain.email,
    },
    status: entry.status,
    invoice: invoiceSummary(entry, event),
    payments: payments.map((payment) => ({
      id: payment._id, reference: payment.reference, amount: payment.amount,
      status: payment.status, submittedAt: payment.submittedAt,
      decidedAt: payment.decidedAt, rejectionReason: payment.rejectionReason,
      verifiedBeforeCancellation: payment.verifiedBeforeCancellation,
      pendingAtCancellation: payment.pendingAtCancellation,
    })),
    refunds: refunds.map((refund) => ({
      id: refund._id, transactionId: refund.transactionId,
      amount: refund.amount, paidAt: refund.paidAt,
    })),
  };
}

async function myStatements({ user }) {
  const entries = await Entry.find({ memberIds: user._id, confirmedAt: { $ne: null } })
    .sort({ seq: -1 });
  const statements = [];
  for (const entry of entries) statements.push(await statementFor(entry));
  return statements;
}

async function submitPayment({ festival, user, entryId, reference, amount }) {
  const entry = await loadEntry(entryId);
  const event = await Event.findById(entry.event);
  if (String(entry.captain.user) !== String(user._id)) {
    fail(403, 'Only the workshop entrant or the captain recorded at confirmation may pay.');
  }
  if (entry.status !== 'confirmed') fail(400, 'Only a confirmed entry can be paid for.');
  if (event.cancelled) fail(400, 'This event was canceled; its unpaid balance is void.');
  ensureInvoice(entry, event);
  const summary = invoiceSummary(entry, event);
  if (summary.settled) fail(400, 'This invoice is already settled and cannot accept further payments.');
  if (summary.balanceVoided) fail(400, 'The outstanding balance on this invoice was voided.');
  const ref = clean(reference);
  if (!ref) fail(400, 'A payment reference is required.');
  if (Number(amount) !== summary.balance) {
    fail(400, 'Payment must be for the entire outstanding balance of PKR ' + summary.balance + '.');
  }
  const pending = await Payment.findOne({ entry: entry._id, status: 'pending' });
  if (pending) fail(400, 'A payment submission is already pending for this entry.');
  const referenceKey = ref.toLowerCase();
  const duplicate = await Payment.findOne({ referenceKey });
  if (duplicate) {
    fail(400, 'That reference has already been used. A replacement requires a fresh reference.');
  }
  const payment = await Payment.create({
    entry: entry._id, event: event._id, eventCode: event.code,
    reference: ref, referenceKey, amount: summary.balance,
    status: 'pending', submittedBy: user._id,
    submittedAt: festival.clock, seq: await nextSeq(),
  });
  await audit({
    festival, event, action: 'payment-submitted', actor: user,
    before: { entryId: String(entry._id), balance: summary.balance },
    after: { entryId: String(entry._id), reference: ref, amount: payment.amount, status: 'pending' },
  });
  return { entry, event, payment };
}

async function decidePayment({ festival, user, paymentId, verify, reason }) {
  if (!mongoose.isValidObjectId(paymentId)) fail(404, 'Payment not found.');
  const payment = await Payment.findById(paymentId);
  if (!payment) fail(404, 'Payment not found.');
  const entry = await Entry.findById(payment.entry);
  const event = await Event.findById(payment.event);
  if (payment.status !== 'pending') {
    // Repeating a completed decision has no further effect.
    return { payment, entry, event, repeated: true };
  }
  if (!verify && !clean(reason)) fail(400, 'A reason is required to reject a payment.');
  ensureInvoice(entry, event);
  const before = invoiceSummary(entry, event);
  payment.status = verify ? 'verified' : 'rejected';
  payment.decidedBy = user._id;
  payment.decidedAt = festival.clock;
  payment.rejectionReason = verify ? '' : clean(reason);
  await payment.save();
  if (verify) {
    entry.invoice.verifiedAmount = (entry.invoice.verifiedAmount || 0) + payment.amount;
    await entry.save();
  }
  await audit({
    festival, event,
    action: verify ? 'payment-verified' : 'payment-rejected', actor: user,
    before: { entryId: String(entry._id), reference: payment.reference, ...before },
    after: {
      entryId: String(entry._id), reference: payment.reference,
      status: payment.status, reason: payment.rejectionReason,
      ...invoiceSummary(entry, event),
    },
  });
  await notifyRoster(
    entry, festival, event,
    verify ? 'payment-verified' : 'payment-rejected',
    event.code + ' ' + event.title + ': payment reference ' + payment.reference +
      ' (PKR ' + payment.amount + ') was ' +
      (verify ? 'verified. The invoice is settled.' :
        'rejected. Reason: ' + payment.rejectionReason)
  );
  return { payment, entry, event, repeated: false };
}

async function payRefund({ festival, user, entryId, transactionId, amount }) {
  const entry = await loadEntry(entryId);
  const event = await Event.findById(entry.event);
  const txId = clean(transactionId);
  if (!txId) fail(400, 'A distinct transaction ID is required for each installment.');
  const value = Number(amount);
  if (!Number.isInteger(value) || value < 1) fail(400, 'Installment amount must be a positive whole number of rupees.');
  const transactionKey = txId.toLowerCase();
  const existing = await Refund.findOne({ transactionKey });
  if (existing) {
    if (String(existing.entry) === String(entry._id) && existing.amount === value) {
      return { refund: existing, entry, event, repeated: true };
    }
    fail(400, 'That transaction ID has already been used for a different operation.');
  }
  ensureInvoice(entry, event);
  const summary = invoiceSummary(entry, event);
  if (value > summary.refundStillDue) {
    fail(400, 'No installment may exceed the unpaid entitlement of PKR ' + summary.refundStillDue + '.');
  }
  const refund = await Refund.create({
    entry: entry._id, event: event._id, eventCode: event.code,
    transactionId: txId, transactionKey, amount: value,
    paidBy: user._id, paidAt: festival.clock, seq: await nextSeq(),
  });
  entry.invoice.refundedAmount = (entry.invoice.refundedAmount || 0) + value;
  await entry.save();
  await audit({
    festival, event, action: 'refund-installment', actor: user,
    before: { entryId: String(entry._id), refundStillDue: summary.refundStillDue },
    after: {
      entryId: String(entry._id), transactionId: txId, amount: value,
      refundStillDue: invoiceSummary(entry, event).refundStillDue,
    },
  });
  await notifyRoster(
    entry, festival, event, 'refund-installment',
    event.code + ' ' + event.title + ': refund installment of PKR ' + value +
      ' paid (transaction ' + txId + '). Refund still due: PKR ' +
      invoiceSummary(entry, event).refundStillDue + '.'
  );
  return { refund, entry, event, repeated: false };
}

async function adminPayments({ festival }) {
  const payments = await Payment.find().sort({ seq: -1 });
  const rows = [];
  for (const payment of payments) {
    const entry = await Entry.findById(payment.entry);
    rows.push({
      id: payment._id, reference: payment.reference, amount: payment.amount,
      status: payment.status, eventCode: payment.eventCode,
      entryId: payment.entry, teamName: entry ? entry.teamName : '',
      submittedAt: payment.submittedAt, decidedAt: payment.decidedAt,
      rejectionReason: payment.rejectionReason,
      verifiedBeforeCancellation: payment.verifiedBeforeCancellation,
      pendingAtCancellation: payment.pendingAtCancellation,
    });
  }
  // Entries with refund still due, for installment settlement.
  const entries = await Entry.find({ confirmedAt: { $ne: null } });
  const refundDue = [];
  for (const entry of entries) {
    const event = await Event.findById(entry.event);
    ensureInvoice(entry, event);
    const summary = invoiceSummary(entry, event);
    if (summary.refundStillDue > 0) {
      refundDue.push({
        entryId: entry._id, eventCode: entry.eventCode,
        teamName: entry.teamName, status: entry.status,
        captain: entry.captain.name, ...summary,
      });
    }
  }
  return { payments: rows, refundDue };
}

async function adminEntryHistory({ entryId, reference }) {
  let entry = null;
  if (entryId) entry = await loadEntry(entryId);
  if (!entry && clean(reference)) {
    const payment = await Payment.findOne({
      referenceKey: clean(reference).toLowerCase(),
    });
    if (!payment) fail(404, 'No payment has that reference.');
    entry = await Entry.findById(payment.entry);
  }
  if (!entry) fail(400, 'Give an entry ID or a payment reference.');
  return statementFor(entry);
}

async function adminReports({ organizerId, eventCode }) {
  let events = await Event.find();
  if (organizerId) events = events.filter((event) => String(event.owner) === String(organizerId));
  if (eventCode) events = events.filter((event) => event.code === clean(eventCode).toUpperCase());
  const eventIds = events.map((event) => event._id);
  const entries = await Entry.find({ event: { $in: eventIds } });
  const countsByStatus = {};
  let verifiedReceipts = 0;
  let refundsPaid = 0;
  let refundsOutstanding = 0;
  for (const entry of entries) {
    countsByStatus[entry.status] = (countsByStatus[entry.status] || 0) + 1;
    const event = events.find((item) => String(item._id) === String(entry.event));
    ensureInvoice(entry, event);
    const summary = invoiceSummary(entry, event);
    verifiedReceipts += summary.verifiedAmount;
    refundsPaid += summary.refundedAmount;
    refundsOutstanding += summary.refundStillDue;
  }
  const organizers = await User.find({ role: 'organizer' }).sort({ name: 1 });
  return {
    filters: {
      organizers: organizers.map((user) => ({ id: user._id, name: user.name, email: user.email })),
      events: (await Event.find().sort({ code: 1 })).map((event) => ({
        code: event.code, title: event.title, ownerId: event.owner,
      })),
    },
    countsByStatus,
    entryCount: entries.length,
    verifiedReceipts,
    refundsPaid,
    refundsOutstanding,
    netCashRetained: verifiedReceipts - refundsPaid,
  };
}

// ---------- Attendance ----------

async function openAttendance({ festival, user, code }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner can open attendance.');
  }
  if (event.cancelled) fail(400, 'A canceled event has no attendance.');
  if (!scheduleOf(event)) fail(400, 'Attendance can only open for a scheduled event.');
  if (!(festival.clock >= event.closesAt)) {
    fail(400, 'Attendance opens after registration closes.');
  }
  if (event.attendanceState !== 'not-open') {
    return { event, repeated: true };
  }
  const confirmed = await Entry.find({ event: event._id, status: 'confirmed' })
    .sort({ seq: 1 });
  for (const entry of confirmed) {
    for (const member of entry.roster) {
      await Attendance.create({
        event: event._id, eventCode: event.code, entry: entry._id,
        teamName: entry.teamName, user: member.user, name: member.name,
        email: member.email,
        isCaptain: String(member.user) === String(entry.captain.user),
        decision: 'pending',
      });
    }
  }
  event.attendanceState = 'open';
  event.attendanceOpenedAt = festival.clock;
  await event.save();
  await audit({
    festival, event, action: 'attendance-opened', actor: user,
    before: { attendanceState: 'not-open' },
    after: {
      attendanceState: 'open', schedule: serializeSchedule(event),
      rosterSize: confirmed.reduce((sum, entry) => sum + entry.roster.length, 0),
    },
  });
  return { event, repeated: false };
}

async function attendanceSheet({ user, code, organizerOnly = true }) {
  const event = await requireFestivalEvent(code);
  if (organizerOnly && String(event.owner) !== String(user._id)) {
    fail(403, 'Organizers can only see attendance for their own events.');
  }
  const records = await Attendance.find({ event: event._id });
  const rows = [];
  for (const record of records) {
    const entry = await Entry.findById(record.entry);
    ensureInvoice(entry, event);
    rows.push({
      id: record._id, entryId: record.entry, teamName: record.teamName,
      userId: record.user, name: record.name, email: record.email,
      isCaptain: record.isCaptain, decision: record.decision,
      entrySettled: invoiceSummary(entry, event).settled,
    });
  }
  rows.sort((a, b) => a.teamName.localeCompare(b.teamName) || a.name.localeCompare(b.name));
  return {
    eventCode: event.code, eventTitle: event.title, format: event.format,
    attendanceState: event.attendanceState, schedule: serializeSchedule(event),
    records: rows,
  };
}

async function markAttendance({ festival, user, code, recordId, decision }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner can mark attendance.');
  }
  if (event.attendanceState !== 'open') {
    fail(400, event.attendanceState === 'final'
      ? 'Final attendance cannot be revised.'
      : 'Attendance is not open for this event.');
  }
  if (!['present', 'absent'].includes(decision)) fail(400, 'Decision must be present or absent.');
  if (!mongoose.isValidObjectId(recordId)) fail(404, 'Attendance record not found.');
  const record = await Attendance.findById(recordId);
  if (!record || String(record.event) !== String(event._id)) {
    fail(404, 'Attendance record not found.');
  }
  if (decision === 'present') {
    const entry = await Entry.findById(record.entry);
    ensureInvoice(entry, event);
    if (!invoiceSummary(entry, event).settled) {
      fail(400, 'Only members of fully settled entries may be marked present.');
    }
  }
  const before = record.decision;
  record.decision = decision;
  record.decidedAt = festival.clock;
  await record.save();
  await audit({
    festival, event, action: 'attendance-marked', actor: user,
    before: { recordId: String(record._id), name: record.name, decision: before },
    after: { recordId: String(record._id), name: record.name, decision },
  });
  return record;
}

async function finalizeAttendance({ festival, user, code }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner can finalize attendance.');
  }
  if (event.attendanceState === 'final') return { event, repeated: true };
  if (event.attendanceState !== 'open') fail(400, 'Attendance is not open for this event.');
  const pending = await Attendance.countDocuments({ event: event._id, decision: 'pending' });
  if (pending) {
    fail(400, 'Every confirmed member must receive a present or absent decision first (' + pending + ' still pending).');
  }
  event.attendanceState = 'final';
  event.attendanceFinalAt = festival.clock;
  await event.save();
  await audit({
    festival, event, action: 'attendance-final', actor: user,
    before: { attendanceState: 'open' }, after: { attendanceState: 'final' },
  });
  return { event, repeated: false };
}

async function eligibilityFor(event) {
  const confirmed = await Entry.find({ event: event._id, status: 'confirmed' })
    .sort({ seq: 1 });
  const records = await Attendance.find({ event: event._id });
  return confirmed.map((entry) => {
    const presentIds = records
      .filter((record) => String(record.entry) === String(entry._id) && record.decision === 'present')
      .map((record) => record.user);
    const result = logic.teamEligibility(
      entry.memberIds, entry.captain.user, presentIds
    );
    return { entry, ...result };
  });
}

// ---------- Judges ----------

async function judgeCandidates() {
  const judges = await User.find({ role: 'judge' }).sort({ name: 1 });
  return judges.map((judge) => ({ id: judge._id, name: judge.name, email: judge.email }));
}

async function assignJudges({ festival, user, code, judgeIds }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner can select judges.');
  }
  if (event.format !== 'Competition') fail(400, 'Workshops record attendance without competitive scores.');
  if (event.cancelled) fail(400, 'A canceled event has no judges.');
  if (!scheduleOf(event)) fail(400, 'Judges are selected for a scheduled competition.');
  const ids = [...new Set((judgeIds || []).map(String))];
  if (ids.length !== 3) fail(400, 'Each scheduled competition requires exactly three distinct judges.');
  const submitted = await Evaluation.countDocuments({ event: event._id, kind: 'submitted' });
  if (submitted) fail(400, 'Assignments became fixed when the first evaluation was submitted.');
  const judges = [];
  for (const id of ids) {
    if (!mongoose.isValidObjectId(id)) fail(400, 'Choose registered judges.');
    const judge = await User.findById(id);
    if (!judge || judge.role !== 'judge') fail(400, 'Every selected judge must be a registered judge.');
    judges.push(judge);
  }
  // Assigned judges cannot be booked for overlapping sessions.
  const schedule = scheduleOf(event);
  const others = await Event.find({
    _id: { $ne: event._id }, published: true, cancelled: { $ne: true },
    festivalDay: schedule.day,
  });
  const overlapping = others.filter((other) => {
    const otherSchedule = scheduleOf(other);
    return otherSchedule && logic.sessionsOverlap(schedule, otherSchedule);
  });
  if (overlapping.length) {
    const clash = await JudgeAssignment.findOne({
      event: { $in: overlapping.map((other) => other._id) },
      active: true, judge: { $in: ids },
    });
    if (clash) {
      fail(409, 'Judge ' + clash.judgeName + ' is already assigned to overlapping event ' + clash.eventCode + '.');
    }
  }
  const before = (await JudgeAssignment.find({ event: event._id, active: true }))
    .map((assignment) => assignment.judgeEmail);
  await JudgeAssignment.updateMany({ event: event._id, active: true }, { $set: { active: false } });
  for (const judge of judges) {
    await JudgeAssignment.create({
      event: event._id, eventCode: event.code, judge: judge._id,
      judgeName: judge.name, judgeEmail: judge.email, active: true,
      assignedAt: festival.clock, seq: await nextSeq(),
    });
  }
  await audit({
    festival, event, action: 'judges-assigned', actor: user,
    before: { judges: before },
    after: { judges: judges.map((judge) => judge.email) },
  });
  return judges;
}

async function eventJudges(event) {
  const assignments = await JudgeAssignment.find({ event: event._id, active: true })
    .sort({ seq: 1 });
  return assignments.map((assignment) => ({
    id: assignment.judge, name: assignment.judgeName, email: assignment.judgeEmail,
  }));
}

async function judgeDashboard({ festival, user }) {
  const assignments = await JudgeAssignment.find({ judge: user._id, active: true })
    .sort({ seq: 1 });
  const competitions = [];
  for (const assignment of assignments) {
    const event = await Event.findById(assignment.event);
    if (!event || event.cancelled) continue;
    const eligibility = event.attendanceState === 'final'
      ? await eligibilityFor(event) : [];
    const teams = [];
    for (const item of eligibility) {
      const drafts = await Evaluation.find({
        event: event._id, entry: item.entry._id, judge: user._id, kind: 'draft',
      }).sort({ seq: -1 });
      const submissions = await Evaluation.find({
        event: event._id, entry: item.entry._id, judge: user._id, kind: 'submitted',
      }).sort({ seq: 1 });
      teams.push({
        entryId: item.entry._id, teamName: item.entry.teamName,
        eligible: item.eligible, reason: item.reason,
        presentCount: item.presentCount, required: item.required,
        rosterSize: item.entry.roster.length,
        draft: drafts.length ? {
          design: drafts[0].design, execution: drafts[0].execution, impact: drafts[0].impact,
        } : null,
        mySubmissions: submissions.map((evaluation) => ({
          version: evaluation.version, design: evaluation.design,
          execution: evaluation.execution, impact: evaluation.impact,
          savedAt: evaluation.savedAt,
        })),
      });
    }
    const published = await Publication.countDocuments({ event: event._id });
    competitions.push({
      eventCode: event.code, eventTitle: event.title,
      schedule: serializeSchedule(event),
      attendanceState: event.attendanceState,
      resultsPublished: published > 0,
      teams,
      progress: {
        eligibleTeams: teams.filter((team) => team.eligible).length,
        submitted: teams.filter((team) => team.mySubmissions.length).length,
      },
    });
  }
  return competitions;
}

function validateScores(body, requireAll) {
  const scores = {};
  for (const criterion of ['design', 'execution', 'impact']) {
    const value = body[criterion];
    if (value === null || value === undefined || value === '') {
      if (requireAll) fail(400, 'A submission requires Design, Execution and Impact scores.');
      scores[criterion] = null;
    } else if (!Number.isInteger(Number(value)) || Number(value) < 0 || Number(value) > 100) {
      fail(400, 'Scores are whole numbers from 0 through 100.');
    } else {
      scores[criterion] = Number(value);
    }
  }
  return scores;
}

async function saveEvaluation({ festival, user, code, entryId, scores, submit }) {
  const event = await requireFestivalEvent(code);
  const assignment = await JudgeAssignment.findOne({
    event: event._id, judge: user._id, active: true,
  });
  if (!assignment) fail(403, 'Judges see and score only their assigned competitions.');
  if (event.attendanceState !== 'final') {
    fail(400, 'Scores can only be saved after attendance is final.');
  }
  const entry = await loadEntry(entryId);
  if (String(entry.event) !== String(event._id) || entry.status !== 'confirmed') {
    fail(404, 'Team not found in this competition.');
  }
  const eligibility = (await eligibilityFor(event))
    .find((item) => String(item.entry._id) === String(entry._id));
  if (!eligibility || !eligibility.eligible) {
    fail(400, 'Only eligible teams can be scored. ' + (eligibility ? eligibility.reason : ''));
  }
  const cleanScores = validateScores(scores, submit);
  if (submit) {
    const published = await Publication.countDocuments({ event: event._id });
    if (published) fail(400, 'Results are published, so ordinary score edits are locked.');
  }
  const previous = await Evaluation.find({
    event: event._id, entry: entry._id, judge: user._id, kind: 'submitted',
  }).sort({ seq: -1 });
  const evaluation = await Evaluation.create({
    event: event._id, eventCode: event.code, entry: entry._id,
    teamName: entry.teamName, judge: user._id, judgeName: user.name,
    kind: submit ? 'submitted' : 'draft',
    ...cleanScores,
    version: submit ? (previous.length ? previous[0].version + 1 : 1) : 0,
    savedAt: festival.clock, seq: await nextSeq(),
  });
  await audit({
    festival, event,
    action: submit ? 'evaluation-submitted' : 'evaluation-draft', actor: user,
    before: previous.length ? {
      entryId: String(entry._id), version: previous[0].version,
      design: previous[0].design, execution: previous[0].execution, impact: previous[0].impact,
    } : null,
    after: {
      entryId: String(entry._id), teamName: entry.teamName,
      version: evaluation.version, ...cleanScores,
    },
  });
  return evaluation;
}

// ---------- Results and appeals ----------

async function currentEvaluations(event) {
  const submitted = await Evaluation.find({ event: event._id, kind: 'submitted' })
    .sort({ seq: 1 });
  const current = new Map();
  for (const evaluation of submitted) {
    current.set(String(evaluation.entry) + ':' + String(evaluation.judge), evaluation);
  }
  return [...current.values()];
}

async function computeRanking(event, overrides) {
  const eligibility = await eligibilityFor(event);
  const eligible = eligibility.filter((item) => item.eligible);
  const evaluations = await currentEvaluations(event);
  const teams = eligible.map((item) => {
    const own = evaluations.filter(
      (evaluation) => String(evaluation.entry) === String(item.entry._id));
    const averages = {};
    for (const criterion of ['design', 'execution', 'impact']) {
      const override = (overrides || []).find((row) =>
        String(row.entry) === String(item.entry._id) && row.criterion === criterion);
      averages[criterion] = override
        ? override.certifiedScore
        : own.reduce((sum, evaluation) => sum + evaluation[criterion], 0) / own.length;
    }
    return {
      entryId: item.entry._id, entry: item.entry, seq: item.entry.seq,
      teamName: item.entry.teamName, averages, evaluationCount: own.length,
    };
  });
  return { eligibility, eligible, teams, ranking: logic.rankTeams(teams) };
}

async function publishResults({ festival, user, code }) {
  const event = await requireFestivalEvent(code);
  if (String(event.owner) !== String(user._id)) {
    fail(403, 'Only the event owner may publish results.');
  }
  if (event.format !== 'Competition') fail(400, 'Workshops have no competitive results.');
  if (event.attendanceState !== 'final') fail(400, 'Attendance must be final before results.');
  const existing = await Publication.countDocuments({ event: event._id });
  if (existing) fail(400, 'Results are already published; a new ranking is published only for an accepted appeal.');
  const judges = await eventJudges(event);
  if (judges.length !== 3) fail(400, 'Three judges must be assigned before publication.');
  const { eligible, teams, ranking } = await computeRanking(event, []);
  if (!eligible.length) fail(400, 'At least one team must qualify before results can be published.');
  const incomplete = teams.filter((team) => team.evaluationCount < 3);
  if (incomplete.length) {
    fail(400, 'Every eligible team needs three submitted evaluations first. Incomplete: ' +
      incomplete.map((team) => team.teamName).join(', ') + '.');
  }
  const publication = await Publication.create({
    event: event._id, eventCode: event.code, version: 1,
    ranking: ranking.map((row) => ({
      entry: row.entryId, teamName: row.teamName,
      captainId: row.entry.captain.user, memberIds: row.entry.memberIds,
      rank: row.rank, total: row.total, displayedTotal: row.displayedTotal,
      averages: row.averages, displayedAverages: row.displayedAverages,
    })),
    overrides: [],
    publishedBy: user._id, publishedAt: festival.clock, seq: await nextSeq(),
  });
  await audit({
    festival, event, action: 'results-published', actor: user,
    before: null,
    after: {
      version: 1,
      ranking: publication.ranking.map((row) => ({
        teamName: row.teamName, rank: row.rank, displayedTotal: row.displayedTotal,
      })),
      appealWindowEnds: new Date(festival.clock.getTime() + 18 * 3600000),
    },
  });
  for (const row of ranking) {
    await notifyRoster(
      row.entry, festival, event, 'results-published',
      event.code + ' ' + event.title + ': results published. Team "' +
        row.teamName + '" ranked ' + row.rank + ' with score ' +
        row.displayedTotal.toFixed(2) + '.'
    );
  }
  return publication;
}

async function resultsFor({ festival, user, code, version }) {
  const event = await requireFestivalEvent(code);
  if (event.format !== 'Competition') fail(400, 'Workshops have no competitive results.');
  const publications = await Publication.find({ event: event._id }).sort({ version: 1 });
  const selected = version
    ? publications.find((publication) => publication.version === Number(version))
    : publications[publications.length - 1];
  const first = publications[0] || null;
  const appealWindowEnds = first
    ? new Date(first.publishedAt.getTime() + 18 * 3600000) : null;
  let myTeam = null;
  if (user && user.role === 'participant') {
    const entry = await Entry.findOne({
      event: event._id, status: 'confirmed', memberIds: user._id,
    });
    if (entry) {
      const eligibility = event.attendanceState === 'final'
        ? (await eligibilityFor(event))
          .find((item) => String(item.entry._id) === String(entry._id))
        : null;
      const row = selected
        ? selected.ranking.find((item) => String(item.entry) === String(entry._id))
        : null;
      const appeal = await Appeal.findOne({ event: event._id, entry: entry._id });
      myTeam = {
        entryId: entry._id, teamName: entry.teamName,
        isCaptain: String(entry.captain.user) === String(user._id),
        eligible: eligibility ? eligibility.eligible : null,
        exclusionReason: eligibility && !eligibility.eligible ? eligibility.reason : '',
        rank: row ? row.rank : null,
        displayedTotal: row ? row.displayedTotal : null,
        displayedAverages: row ? row.displayedAverages : null,
        appeal: appeal ? {
          criterion: appeal.criterion, grounds: appeal.grounds,
          status: appeal.status, rulingReason: appeal.rulingReason,
          certifiedScore: appeal.certifiedScore, submittedAt: appeal.submittedAt,
        } : null,
      };
    }
  }
  return {
    eventCode: event.code, eventTitle: event.title,
    attendanceState: event.attendanceState,
    versions: publications.map((publication) => ({
      version: publication.version, publishedAt: publication.publishedAt,
    })),
    selectedVersion: selected ? selected.version : null,
    ranking: selected ? selected.ranking.map((row) => ({
      entryId: row.entry, teamName: row.teamName, rank: row.rank,
      displayedTotal: row.displayedTotal,
      displayedAverages: user && row.memberIds.some((id) => String(id) === String(user._id))
        ? row.displayedAverages : undefined,
    })) : [],
    appealWindowEnds,
    appealWindowOpen: Boolean(first && festival.clock < appealWindowEnds),
    myTeam,
  };
}

async function submitAppeal({ festival, user, code, criterion, grounds }) {
  const event = await requireFestivalEvent(code);
  if (!['design', 'execution', 'impact'].includes(criterion)) {
    fail(400, 'Challenge one criterion: design, execution or impact.');
  }
  if (!clean(grounds)) fail(400, 'Written grounds are required for an appeal.');
  const publications = await Publication.find({ event: event._id }).sort({ version: 1 });
  if (!publications.length) fail(400, 'Results have not been published yet.');
  const first = publications[0];
  const windowEnds = new Date(first.publishedAt.getTime() + 18 * 3600000);
  if (!(festival.clock < windowEnds)) {
    fail(400, 'The appeal window closed exactly 18 festival hours after first publication.');
  }
  const latest = publications[publications.length - 1];
  const row = latest.ranking.find(
    (item) => String(item.captainId) === String(user._id));
  if (!row) fail(403, 'Only the recorded captain of a ranked team may appeal.');
  const existing = await Appeal.findOne({ event: event._id, entry: row.entry });
  if (existing) fail(400, 'This team has already challenged one criterion in this competition.');
  const entry = await Entry.findById(row.entry);
  const appeal = await Appeal.create({
    event: event._id, eventCode: event.code, entry: row.entry,
    teamName: row.teamName, captain: user._id, criterion,
    grounds: clean(grounds), baseVersion: latest.version,
    status: 'pending', submittedAt: festival.clock, seq: await nextSeq(),
  });
  await audit({
    festival, event, action: 'appeal-submitted', actor: user,
    before: { version: latest.version },
    after: {
      entryId: String(row.entry), teamName: row.teamName,
      criterion, grounds: appeal.grounds,
    },
  });
  return { appeal, entry, event };
}

async function ruleAppeal({ festival, user, appealId, accept, reason, certifiedScore, reviewedVersion }) {
  if (!mongoose.isValidObjectId(appealId)) fail(404, 'Appeal not found.');
  const appeal = await Appeal.findById(appealId);
  if (!appeal) fail(404, 'Appeal not found.');
  if (appeal.status !== 'pending') {
    return { appeal, repeated: true, publication: null };
  }
  if (!clean(reason)) fail(400, 'The administrator rules with reasons.');
  const event = await Event.findById(appeal.event);
  const publications = await Publication.find({ event: event._id }).sort({ version: 1 });
  const latest = publications[publications.length - 1];
  if (appeal.baseVersion < latest.version && Number(reviewedVersion) !== latest.version) {
    fail(409, 'This appeal was based on a superseded ranking. Review the current version (' +
      latest.version + ') afresh and confirm reviewedVersion.');
  }
  const entry = await Entry.findById(appeal.entry);
  let publication = null;
  if (accept) {
    const score = Number(certifiedScore);
    if (!Number.isInteger(score) || score < 0 || score > 100) {
      fail(400, 'The certified score must be a whole number from 0 to 100.');
    }
    const currentRow = latest.ranking.find(
      (row) => String(row.entry) === String(appeal.entry));
    if (currentRow && score === currentRow.averages[appeal.criterion]) {
      fail(400, 'The certified score must differ from the disputed average.');
    }
    const overrides = [
      ...latest.overrides
        .filter((row) => !(String(row.entry) === String(appeal.entry) && row.criterion === appeal.criterion))
        .map((row) => ({
          entry: row.entry, criterion: row.criterion,
          certifiedScore: row.certifiedScore, appeal: row.appeal,
        })),
      { entry: appeal.entry, criterion: appeal.criterion, certifiedScore: score, appeal: appeal._id },
    ];
    const { ranking } = await computeRanking(event, overrides);
    publication = await Publication.create({
      event: event._id, eventCode: event.code, version: latest.version + 1,
      ranking: ranking.map((row) => ({
        entry: row.entryId, teamName: row.teamName,
        captainId: row.entry.captain.user, memberIds: row.entry.memberIds,
        rank: row.rank, total: row.total, displayedTotal: row.displayedTotal,
        averages: row.averages, displayedAverages: row.displayedAverages,
      })),
      overrides,
      publishedBy: user._id, publishedAt: festival.clock, seq: await nextSeq(),
    });
    appeal.certifiedScore = score;
  }
  appeal.status = accept ? 'accepted' : 'rejected';
  appeal.ruledBy = user._id;
  appeal.ruledAt = festival.clock;
  appeal.rulingReason = clean(reason);
  appeal.reviewedVersion = latest.version;
  await appeal.save();
  await audit({
    festival, event, action: accept ? 'appeal-accepted' : 'appeal-rejected', actor: user,
    before: { version: latest.version, entryId: String(appeal.entry), criterion: appeal.criterion },
    after: {
      version: publication ? publication.version : latest.version,
      entryId: String(appeal.entry), criterion: appeal.criterion,
      certifiedScore: appeal.certifiedScore, reason: appeal.rulingReason,
    },
  });
  // Notify the appellant and every member whose rank or displayed score changed.
  const notified = new Set();
  const notifyEntry = async (targetEntry, message) => {
    for (const member of targetEntry.roster) {
      const key = String(member.user) + ':' + message;
      if (notified.has(key)) continue;
      notified.add(key);
      await notify({
        recipientId: member.user, festival, event,
        action: accept ? 'appeal-accepted' : 'appeal-rejected',
        message, entry: targetEntry,
      });
    }
  };
  await notifyEntry(entry,
    event.code + ' ' + event.title + ': the appeal on ' + appeal.criterion +
      ' for team "' + appeal.teamName + '" was ' + appeal.status +
      '. Reason: ' + appeal.rulingReason +
      (publication ? ' A new ranking (version ' + publication.version + ') is published.' : ''));
  if (publication) {
    for (const row of publication.ranking) {
      const old = latest.ranking.find((item) => String(item.entry) === String(row.entry));
      if (old && (old.rank !== row.rank || old.displayedTotal !== row.displayedTotal)) {
        const changedEntry = await Entry.findById(row.entry);
        await notifyEntry(changedEntry,
          event.code + ' ' + event.title + ': team "' + row.teamName +
            '" is now ranked ' + row.rank + ' with score ' +
            row.displayedTotal.toFixed(2) + ' in ranking version ' +
            publication.version + '.');
      }
    }
  }
  return { appeal, repeated: false, publication };
}

async function adminAppeals() {
  const appeals = await Appeal.find().sort({ seq: -1 });
  const rows = [];
  for (const appeal of appeals) {
    const publications = await Publication.find({ event: appeal.event }).sort({ version: 1 });
    const latest = publications[publications.length - 1];
    rows.push({
      id: appeal._id, eventCode: appeal.eventCode, teamName: appeal.teamName,
      criterion: appeal.criterion, grounds: appeal.grounds,
      baseVersion: appeal.baseVersion,
      currentVersion: latest ? latest.version : null,
      status: appeal.status, submittedAt: appeal.submittedAt,
      rulingReason: appeal.rulingReason, certifiedScore: appeal.certifiedScore,
    });
  }
  return rows;
}

// ---------- Cancellation ----------

async function cancelEvent({ festival, user, code, reason }) {
  const event = await requireFestivalEvent(code);
  if (!event.published) fail(400, 'Only a published event can be canceled.');
  if (event.cancelled) return { event, repeated: true };
  if (event.attendanceState !== 'not-open') {
    fail(400, 'An event cannot be canceled once attendance has opened.');
  }
  const before = {
    schedule: serializeSchedule(event),
    judges: (await eventJudges(event)).map((judge) => judge.email),
  };
  const active = await Entry.find({
    event: event._id, status: { $in: ['confirmed', 'waiting'] },
  });
  const previouslyWithdrawn = await Entry.find({
    event: event._id, status: 'withdrawn', confirmedAt: { $ne: null },
  });
  const affected = [];
  for (const entry of [...active, ...previouslyWithdrawn]) {
    ensureInvoice(entry, event);
    const oldEntitlement = entry.invoice.refundEntitlement || 0;
    const wasActive = ['confirmed', 'waiting'].includes(entry.status);
    if (entry.confirmedAt) {
      // Every verified payment becomes fully refundable, replacing any
      // earlier entitlement; amounts already refunded are deducted.
      entry.invoice.refundKind = 'cancellation';
      entry.invoice.refundEntitlement = entry.invoice.verifiedAmount || 0;
      entry.invoice.balanceVoided = true;
    }
    if (wasActive) {
      entry.status = 'withdrawn';
      entry.withdrawnAt = festival.clock;
      entry.withdrawalReason = clean(reason) || 'Event canceled';
      entry.withdrawnBy = { user: user._id, name: user.name, role: user.role };
      if (entry.team) {
        await Team.updateOne(
          { _id: entry.team, status: 'active' }, { $set: { locked: false } });
      }
    }
    await entry.save();
    const refundChanged =
      (entry.invoice.refundEntitlement || 0) !== oldEntitlement;
    if (wasActive || refundChanged) affected.push({ entry, refundChanged });
  }
  // Distinguish verified-before-cancellation from pending-at-cancellation.
  const payments = await Payment.find({ event: event._id });
  for (const payment of payments) {
    if (payment.status === 'verified') payment.verifiedBeforeCancellation = true;
    if (payment.status === 'pending') {
      payment.pendingAtCancellation = true;
      payment.status = 'void';
    }
    await payment.save();
  }
  await Invitation.updateMany(
    { event: event._id, status: 'pending' },
    { $set: { status: 'expired', outcomeAt: festival.clock } }
  );
  await JudgeAssignment.updateMany(
    { event: event._id, active: true }, { $set: { active: false } });
  event.cancelledSession = serializeSchedule(event);
  event.venueCode = '';
  event.venueName = '';
  event.festivalDay = null;
  event.dayDate = '';
  event.startMin = null;
  event.endMin = null;
  event.scheduleVersion += 1;
  event.cancelled = true;
  event.cancelledAt = festival.clock;
  event.cancellationReason = clean(reason);
  await event.save();
  await audit({
    festival, event, action: 'event-cancelled', actor: user,
    before,
    after: {
      cancelled: true, reason: event.cancellationReason,
      affectedEntries: affected.map(({ entry }) => String(entry._id)),
    },
  });
  for (const { entry, refundChanged } of affected) {
    const summary = invoiceSummary(entry, event);
    await notifyRoster(
      entry, festival, event, 'event-cancelled',
      event.code + ' ' + event.title + ' has been canceled' +
        (event.cancellationReason ? '. Reason: ' + event.cancellationReason : '.') +
        (summary.refundStillDue > 0
          ? ' Refund due: PKR ' + summary.refundStillDue + '.'
          : refundChanged ? ' Your refund entitlement changed.' : '')
    );
  }
  // Settle eligible claims elsewhere; nobody is admitted to the canceled event.
  await participation.settle(festival);
  return { event, repeated: false };
}

// ---------- Audit ----------

async function adminAudit({ eventCode, action }) {
  const query = {};
  if (eventCode) query.eventCode = clean(eventCode).toUpperCase();
  if (action) query.action = clean(action);
  const rows = await Audit.find(query).sort({ seq: -1 }).limit(300);
  return rows.map((row) => ({
    id: row._id, eventCode: row.eventCode, action: row.action,
    actor: row.actor, actorRole: row.actorRole,
    festivalTime: row.festivalTime, before: row.before, after: row.after,
    seq: row.seq,
  }));
}

module.exports = {
  fmtTime,
  serializeSchedule,
  festivalDays,
  listVenues,
  saveVenue,
  allocateEvent,
  program,
  mySchedule,
  statementFor,
  myStatements,
  submitPayment,
  decidePayment,
  payRefund,
  adminPayments,
  adminEntryHistory,
  adminReports,
  openAttendance,
  attendanceSheet,
  markAttendance,
  finalizeAttendance,
  eligibilityFor,
  judgeCandidates,
  assignJudges,
  eventJudges,
  judgeDashboard,
  saveEvaluation,
  publishResults,
  resultsFor,
  submitAppeal,
  ruleAppeal,
  adminAppeals,
  cancelEvent,
  adminAudit,
};
