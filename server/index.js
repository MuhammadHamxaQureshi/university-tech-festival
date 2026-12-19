require('dotenv').config();
const express = require('express');
const app = express();
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('./models/User');
const Festival = require('./models/Festival');
const Event = require('./models/Event');
const {
  publicUser,
  requireAuth,
  requireRole,
  parsePakistanDateTime,
  eventState,
  overlapIsAllowed,
} = require('./utils');
const participation = require('./participationService');
const finalTask = require('./finalService');
const { Operation } = require('./models/Final');

app.use(express.json());

let databasePromise;

function connectDatabase() {
  if (!databasePromise) {
    databasePromise = mongoose.connect(process.env.MONGO_URI)
      .then(() => {
        console.log('MongoDB connected');
      })
      .catch((error) => {
        databasePromise = null;
        throw error;
      });
  }
  return databasePromise;
}

app.use(async (req, res, next) => {
  try {
    await connectDatabase();
    next();
  } catch (error) {
    console.log('MongoDB connection failed');
    console.log(error.message);
    res.status(500).json({ message: 'Database connection failed.' });
  }
});

app.get('/api/health', (req, res) => {
  res.send('Server is running');
});

function clean(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function makeToken(user) {
  return jwt.sign({ id: user._id }, process.env.JWT_SECRET, { expiresIn: '7d' });
}

// Public listings also show the signed-in participant's own status when a
// valid token is present; anonymous visitors simply see no personal status.
async function optionalAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (token) {
    try {
      const data = jwt.verify(token, process.env.JWT_SECRET);
      req.viewer = await User.findById(data.id);
    } catch (error) {
      req.viewer = null;
    }
  }
  next();
}

function sendError(res, error) {
  if (res.headersSent) return;
  res.status(error.status || 500).json({
    message: error.status ? error.message : 'Something went wrong.',
  });
}

// Mutation routes run inside the participation mutex so simultaneous
// requests are decided one at a time under the same rules.
function lockedRoute(handler) {
  return (req, res) => {
    participation.withLock(() => handler(req, res)).catch((error) => sendError(res, error));
  };
}

function route(handler) {
  return (req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => sendError(res, error));
  };
}

app.post('/api/auth/register', async (req, res) => {
  try {
    const name = clean(req.body.name);
    const email = clean(req.body.email).toLowerCase();
    const password = typeof req.body.password === 'string' ? req.body.password : '';
    const university = clean(req.body.university);
    const division = clean(req.body.division);

    if (!name || !email || !password || !university || !['A', 'B', 'C'].includes(division)) {
      return res.status(400).json({ message: 'Name, email, password, university and division are required.' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ message: 'Enter a valid email address.' });
    }

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(400).json({ message: 'An account with this email already exists.' });
    }

    const user = await User.create({
      name,
      email,
      passwordHash: await bcrypt.hash(password, 10),
      role: 'participant',
      university,
      division,
    });

    res.status(201).json({ token: makeToken(user), user: publicUser(user) });
  } catch (error) {
    res.status(400).json({ message: 'Registration could not be completed.' });
  }
});
app.post('/api/auth/sign-in', async (req, res) => {
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const user = await User.findOne({ email });

  if (!user || !(await bcrypt.compare(password, user.passwordHash))) {
    return res.status(401).json({ message: 'Email or password is incorrect.' });
  }

  res.json({ token: makeToken(user), user: publicUser(user) });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

app.put('/api/profile', requireAuth, async (req, res) => {
  const name = clean(req.body.name);
  const university = clean(req.body.university);

  if (!name || !university) {
    return res.status(400).json({ message: 'Name and university are required.' });
  }

  req.user.name = name;
  req.user.university = university;
  await req.user.save();

  res.json({ user: publicUser(req.user) });
});
async function getFestival() {
  return Festival.findOne({ key: 'main' });
}

app.get('/api/festival', async (req, res) => {
  const festival = await getFestival();
  res.json({ festival, profileId: 'P23' });
});

app.put('/api/admin/festival', requireAuth, requireRole('admin'), async (req, res) => {
  const title = clean(req.body.title);
  const firstDate = clean(req.body.firstDate);
  const start = parsePakistanDateTime(firstDate + 'T00:00');

  if (!title || !start) {
    return res.status(400).json({ message: 'Festival title and first date are required.' });
  }

  let festival = await getFestival();

  if (!festival) {
    const clock = parsePakistanDateTime(clean(req.body.clock));
    if (!clock) {
      return res.status(400).json({ message: 'Initial festival clock is required.' });
    }
    festival = await Festival.create({ title, firstDate, clock });
    return res.json({ festival });
  }

  if (festival.datesLocked && festival.firstDate !== firstDate) {
    return res.status(400).json({ message: 'Festival dates are locked after first publication.' });
  }

  const invalidEvent = await Event.findOne({ closesAt: { $gte: start } });
  if (invalidEvent) {
    return res.status(400).json({ message: 'This change would make an existing event invalid.' });
  }

  festival.title = title;
  festival.firstDate = firstDate;
  await festival.save();
  res.json({ festival });
});

app.post('/api/admin/clock', requireAuth, requireRole('admin'), lockedRoute(async (req, res) => {
  const festival = await getFestival();
  const clock = parsePakistanDateTime(clean(req.body.clock));

  if (!festival) {
    return res.status(400).json({ message: 'Configure the festival first.' });
  }
  if (!clock || clock <= festival.clock) {
    return res.status(400).json({ message: 'Choose a later festival date and time.' });
  }

  const oldClock = festival.clock;
  festival.clock = clock;
  await festival.save();
  const closed = await participation.processClosings(festival, oldClock, clock);
  const promoted = await participation.settle(festival);
  res.json({ festival, closed, promoted });
}));
function serializeEvent(event, festival, stats) {
  return {
    id: event._id,
    code: event.code,
    title: event.title,
    description: event.description,
    format: event.format,
    capacity: event.capacity,
    fee: event.fee,
    opensAt: event.opensAt,
    closesAt: event.closesAt,
    published: event.published,
    organizerName: event.owner && event.owner.name ? event.owner.name : '',
    ownerId: event.owner && event.owner._id ? event.owner._id : event.owner,
    state: event.cancelled ? 'Cancelled' : event.published && festival ? eventState(event, festival.clock) : 'Draft',
    occupancy: stats ? stats.occupancy : 0,
    vacancies: stats ? stats.vacancies : event.capacity,
    queueSize: stats ? stats.queueSize : 0,
    scheduled: Boolean(finalTask.serializeSchedule(event)),
    schedule: finalTask.serializeSchedule(event),
    attendanceState: event.attendanceState || 'not-open',
    cancelled: Boolean(event.cancelled),
    cancelledAt: event.cancelledAt || null,
    cancellationReason: event.cancellationReason || '',
    stateOverride: event.cancelled ? 'Cancelled' : undefined,
    myStatus: stats ? stats.myStatus : null,
    myEntryId: stats ? stats.myEntryId : null,
    myQueuePosition: stats ? stats.myQueuePosition : null,
  };
}

async function serializeEvents(events, festival, viewer) {
  const stats = await participation.statsForEvents(events, viewer);
  return events.map((event) =>
    serializeEvent(event, festival, stats.get(String(event._id)))
  );
}

function validateEventInput(body, festival) {
  const data = {
    code: clean(body.code),
    title: clean(body.title),
    description: clean(body.description),
    format: clean(body.format),
    capacity: Number(body.capacity),
    fee: Number(body.fee),
    opensAt: parsePakistanDateTime(clean(body.opensAt)),
    closesAt: parsePakistanDateTime(clean(body.closesAt)),
  };

  if (!/^[A-Z0-9]+$/.test(data.code)) return { error: 'Event code must use only uppercase letters and digits.' };
  if (!data.title || !data.description) return { error: 'Title and description are required.' };
  if (!['Workshop', 'Competition'].includes(data.format)) return { error: 'Format must be Workshop or Competition.' };
  if (!Number.isInteger(data.capacity) || data.capacity < 1 || data.capacity > 28) return { error: 'Capacity must be a whole number from 1 to 28.' };
  if (!Number.isInteger(data.fee) || data.fee < 0 || data.fee > 5500) return { error: 'Fee must be a whole number from PKR 0 to PKR 5,500.' };
  if (!data.opensAt || !data.closesAt) return { error: 'Opening and closing times are required.' };
  if (!(data.opensAt < data.closesAt)) return { error: 'Registration opening must be before closing.' };

  const festivalStart = parsePakistanDateTime(festival.firstDate + 'T00:00');
  if (!(data.closesAt < festivalStart)) return { error: 'Registration must close before the first festival date.' };

  return { data };
}

app.get('/api/events', optionalAuth, route(async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find({ published: true }).populate('owner', 'name');
  res.json({ festival, events: await serializeEvents(events, festival, req.viewer) });
}));

app.get('/api/events/:code', optionalAuth, route(async (req, res) => {
  const festival = await getFestival();
  const event = await Event.findOne({ code: req.params.code }).populate('owner', 'name');

  if (!event) return res.status(404).json({ message: 'Event not found.' });
  if (!event.published) {
    const canSeeDraft = req.viewer && (
      req.viewer.role === 'admin' ||
      String(event.owner && event.owner._id ? event.owner._id : event.owner) === String(req.viewer._id)
    );
    if (!canSeeDraft) {
      return res.status(403).json({ message: 'This event is not published.' });
    }
  }

  const stats = await participation.statsForEvents([event], req.viewer);
  let viewer = null;
  if (req.viewer && req.viewer.role === 'participant') {
    viewer = { allowance: await participation.allowanceFor(req.viewer._id), team: null };
    if (event.format === 'Competition') {
      const team = await participation.activeTeamFor(event._id, req.viewer._id);
      if (team) viewer.team = await participation.serializeTeam(team, festival);
    }
  }
  res.json({
    festival,
    event: serializeEvent(event, festival, stats.get(String(event._id))),
    viewer,
  });
}));
app.get('/api/organizer/events', requireAuth, requireRole('organizer'), route(async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find({ owner: req.user._id }).populate('owner', 'name');
  res.json({ festival, events: await serializeEvents(events, festival, null) });
}));

app.post('/api/organizer/events', requireAuth, requireRole('organizer'), async (req, res) => {
  const festival = await getFestival();
  if (!festival) {
    return res.status(400).json({ message: 'The festival has not been configured yet.' });
  }

  const result = validateEventInput(req.body, festival);
  if (result.error) return res.status(400).json({ message: result.error });

  const existing = await Event.findOne({ code: result.data.code });
  if (existing) {
    return res.status(400).json({ message: 'An event with this code already exists.' });
  }

  const event = await Event.create({
    ...result.data,
    owner: req.user._id,
    published: false,
  });
  await event.populate('owner', 'name');

  res.status(201).json({ event: serializeEvent(event, festival) });
});
app.put('/api/organizer/events/:code', requireAuth, requireRole('organizer'), async (req, res) => {
  const festival = await getFestival();
  const event = await Event.findOne({ code: req.params.code });

  if (!event) return res.status(404).json({ message: 'Event not found.' });
  if (String(event.owner) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Only the event owner can edit this event.' });
  }
  if (event.cancelled) {
    return res.status(400).json({ message: 'A canceled event cannot be reopened or edited.' });
  }
  if (clean(req.body.code) && clean(req.body.code) !== event.code) {
    return res.status(400).json({ message: 'Event code cannot be changed.' });
  }

  if (event.published && festival.clock >= event.opensAt) {
    const title = clean(req.body.title);
    const description = clean(req.body.description);
    if (!title || !description) {
      return res.status(400).json({ message: 'Title and description are required.' });
    }

    const changedOther =
      clean(req.body.format) !== event.format ||
      Number(req.body.capacity) !== event.capacity ||
      Number(req.body.fee) !== event.fee ||
      clean(req.body.opensAt) !== '' && parsePakistanDateTime(clean(req.body.opensAt))?.getTime() !== event.opensAt.getTime() ||
      clean(req.body.closesAt) !== '' && parsePakistanDateTime(clean(req.body.closesAt))?.getTime() !== event.closesAt.getTime();

    if (changedOther) {
      return res.status(400).json({ message: 'After opening, only title and description can be changed.' });
    }

    event.title = title;
    event.description = description;
    await event.save();
    await event.populate('owner', 'name');
    return res.json({ event: serializeEvent(event, festival) });
  }

  const result = validateEventInput({ ...req.body, code: event.code }, festival);
  if (result.error) return res.status(400).json({ message: result.error });

  if (event.published) {
    if (!(result.data.opensAt > festival.clock)) {
      return res.status(400).json({ message: 'A published event can only be rescheduled before opening.' });
    }
    const publishedEvents = await Event.find({ published: true });
    const candidate = { ...result.data, _id: event._id };
    if (!overlapIsAllowed(candidate, publishedEvents)) {
      return res.status(400).json({ message: 'At most two published competitions with the same fee can have overlapping registration windows.' });
    }
  }

  Object.assign(event, result.data);
  await event.save();
  await event.populate('owner', 'name');
  res.json({ event: serializeEvent(event, festival) });
});
function changePublication(published) {
  return async (req, res) => {
    const festival = await getFestival();
    const event = await Event.findOne({ code: req.params.code });

    if (!event) return res.status(404).json({ message: 'Event not found.' });
    if (String(event.owner) !== String(req.user._id)) {
      return res.status(403).json({ message: 'Only the event owner can change publication.' });
    }
    if (event.cancelled) {
      return res.status(400).json({ message: 'A canceled event cannot be reopened.' });
    }
    if (!(festival.clock < event.opensAt)) {
      return res.status(400).json({ message: 'Publication can only be changed before registration opens.' });
    }

    if (published && !event.published) {
      const publishedEvents = await Event.find({ published: true });
      if (!overlapIsAllowed(event, publishedEvents)) {
        return res.status(400).json({ message: 'At most two published competitions with the same fee can have overlapping registration windows.' });
      }
    }

    event.published = published;
    await event.save();

    if (published && !festival.datesLocked) {
      festival.datesLocked = true;
      await festival.save();
    }

    await event.populate('owner', 'name');
    res.json({ event: serializeEvent(event, festival) });
  };
}

app.post('/api/organizer/events/:code/publish', requireAuth, requireRole('organizer'), changePublication(true));
app.post('/api/organizer/events/:code/unpublish', requireAuth, requireRole('organizer'), changePublication(false));
app.get('/api/admin/users', requireAuth, requireRole('admin'), async (req, res) => {
  const users = await User.find().sort({ createdAt: 1 });
  res.json({ users: users.map(publicUser) });
});

app.post('/api/admin/users', requireAuth, requireRole('admin'), async (req, res) => {
  const name = clean(req.body.name);
  const email = clean(req.body.email).toLowerCase();
  const password = typeof req.body.password === 'string' ? req.body.password : '';
  const role = clean(req.body.role);
  const university = clean(req.body.university);
  const division = clean(req.body.division);

  if (!name || !email || !password || !['organizer', 'judge'].includes(role)) {
    return res.status(400).json({ message: 'Name, email, password and role are required.' });
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  if (division && !['A', 'B', 'C'].includes(division)) {
    return res.status(400).json({ message: 'Division must be A, B or C.' });
  }

  const existing = await User.findOne({ email });
  if (existing) {
    return res.status(400).json({ message: 'An account with this email already exists.' });
  }

  const user = await User.create({
    name,
    email,
    passwordHash: await bcrypt.hash(password, 10),
    role,
    university,
    division,
  });

  res.status(201).json({ user: publicUser(user) });
});

app.get('/api/admin/events', requireAuth, requireRole('admin'), route(async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find().populate('owner', 'name');
  res.json({ festival, events: await serializeEvents(events, festival, null) });
}));

// ---------- Entries, teams, invitations and notices ----------

const participantOnly = [requireAuth, requireRole('participant')];

async function requireConfiguredFestival() {
  const festival = await getFestival();
  if (!festival) participation.fail(400, 'The festival has not been configured yet.');
  return festival;
}

app.post('/api/events/:code/entries', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { event, entry } = await participation.requestWorkshopPlace({
    festival,
    user: req.user,
    code: req.params.code,
  });
  const stats = await participation.statsForEvents([event], req.user);
  res.status(201).json({
    entry: participation.serializeEntry(entry),
    event: serializeEvent(event, festival, stats.get(String(event._id))),
    allowance: await participation.allowanceFor(req.user._id),
  });
}));

app.get('/api/my/entries', ...participantOnly, route(async (req, res) => {
  const festival = await getFestival();
  const data = await participation.myEntries(req.user, festival);
  res.json({ festival, ...data });
}));

app.get('/api/my/allowance', ...participantOnly, route(async (req, res) => {
  res.json({ allowance: await participation.allowanceFor(req.user._id) });
}));

app.post('/api/my/entries/:id/withdraw', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { entry, repeated } = await participation.withdrawEntry({
    festival,
    user: req.user,
    entryId: req.params.id,
    reason: req.body.reason,
  });
  res.json({
    entry: participation.serializeEntry(entry),
    repeated,
    allowance: await participation.allowanceFor(req.user._id),
  });
}));

app.post('/api/teams', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { team } = await participation.formTeam({
    festival,
    user: req.user,
    code: req.body.eventCode,
    name: req.body.name,
  });
  res.status(201).json({ team: await participation.serializeTeam(team, festival) });
}));

app.get('/api/my/teams', ...participantOnly, route(async (req, res) => {
  const festival = await getFestival();
  res.json({ festival, teams: await participation.myTeams(req.user, festival) });
}));

app.post('/api/teams/:id/invite', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { team, invitation } = await participation.inviteToTeam({
    festival,
    user: req.user,
    teamId: req.params.id,
    email: req.body.email,
  });
  res.status(201).json({
    invitation: participation.serializeInvitation(invitation, req.user._id),
    team: await participation.serializeTeam(team, festival),
  });
}));

app.post('/api/teams/:id/submit', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { event, entry, team } = await participation.submitTeamEntry({
    festival,
    user: req.user,
    teamId: req.params.id,
  });
  const stats = await participation.statsForEvents([event], req.user);
  res.status(201).json({
    entry: participation.serializeEntry(entry),
    team: await participation.serializeTeam(team, festival),
    event: serializeEvent(event, festival, stats.get(String(event._id))),
    allowance: await participation.allowanceFor(req.user._id),
  });
}));

app.post('/api/teams/:id/leave', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { team, dissolved } = await participation.leaveTeam({
    festival,
    user: req.user,
    teamId: req.params.id,
  });
  res.json({
    dissolved,
    team: dissolved ? null : await participation.serializeTeam(team, festival),
  });
}));

app.post('/api/teams/:id/transfer', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { team } = await participation.transferCaptaincy({
    festival,
    user: req.user,
    teamId: req.params.id,
    memberId: req.body.memberId,
    email: req.body.email,
  });
  res.json({ team: await participation.serializeTeam(team, festival) });
}));

app.get('/api/my/invitations', ...participantOnly, route(async (req, res) => {
  const festival = await getFestival();
  res.json({
    festival,
    invitations: await participation.myInvitations(req.user),
  });
}));

app.post('/api/invitations/:id/accept', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { invitation, team } = await participation.respondToInvitation({
    festival,
    user: req.user,
    invitationId: req.params.id,
    accept: true,
  });
  res.json({
    invitation: participation.serializeInvitation(invitation, req.user._id),
    team: await participation.serializeTeam(team, festival),
  });
}));

app.post('/api/invitations/:id/decline', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { invitation } = await participation.respondToInvitation({
    festival,
    user: req.user,
    invitationId: req.params.id,
    accept: false,
  });
  res.json({
    invitation: participation.serializeInvitation(invitation, req.user._id),
  });
}));

app.post('/api/invitations/:id/revoke', ...participantOnly, lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { invitation } = await participation.revokeInvitation({
    festival,
    user: req.user,
    invitationId: req.params.id,
  });
  res.json({
    invitation: participation.serializeInvitation(invitation, req.user._id),
  });
}));

app.get('/api/my/notices', ...participantOnly, route(async (req, res) => {
  const festival = await getFestival();
  const data = await participation.myNotices(req.user);
  res.json({ festival, ...data });
}));

app.get('/api/my/notices/unread-count', ...participantOnly, route(async (req, res) => {
  res.json({ unreadCount: await participation.unreadNoticeCount(req.user) });
}));

app.post('/api/my/notices/read-all', ...participantOnly, lockedRoute(async (req, res) => {
  const data = await participation.markAllNoticesRead(req.user);
  res.json(data);
}));

app.post('/api/my/notices/:id/read', ...participantOnly, lockedRoute(async (req, res) => {
  const notice = await participation.markNoticeRead(req.user, req.params.id);
  res.json({
    notice: participation.serializeNotice(notice),
    unreadCount: await participation.unreadNoticeCount(req.user),
  });
}));

app.get('/api/organizer/events/:code/claims', requireAuth, requireRole('organizer'), route(async (req, res) => {
  const festival = await getFestival();
  const { event, stats, claims } = await participation.organizerClaims({
    festival,
    user: req.user,
    code: req.params.code,
  });
  await event.populate('owner', 'name');
  res.json({
    festival,
    event: serializeEvent(event, festival, {
      ...stats,
      myStatus: null,
      myEntryId: null,
      myQueuePosition: null,
    }),
    stats,
    claims,
  });
}));

app.post('/api/organizer/entries/:id/withdraw', requireAuth, requireRole('organizer'), lockedRoute(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const { entry, repeated } = await participation.withdrawEntry({
    festival,
    user: req.user,
    entryId: req.params.id,
    reason: req.body.reason,
  });
  res.json({ entry: participation.serializeEntry(entry), repeated });
}));

// ---------- Final task: program, payments, attendance, results ----------

const organizerOnly = [requireAuth, requireRole('organizer')];
const adminOnly = [requireAuth, requireRole('admin')];
const judgeOnly = [requireAuth, requireRole('judge')];

// Identical requests retried after a lost response leave one recorded
// outcome when the client sends an Idempotency-Key header or a
// clientRequestId in the body.
function finalMutation(handler) {
  return lockedRoute(async (req, res) => {
    const festival = await requireConfiguredFestival();
    const key = clean(req.headers['idempotency-key']) || clean(req.body.clientRequestId);
    let fingerprint = '';
    if (key) {
      const body = { ...req.body };
      delete body.clientRequestId;
      fingerprint = JSON.stringify({ route: req.path, params: req.params, body });
      const existing = await Operation.findOne({ key });
      if (existing) {
        if (existing.fingerprint !== fingerprint ||
            String(existing.actor) !== String(req.user._id)) {
          return res.status(409).json({
            message: 'That request ID was already used for a different operation.',
          });
        }
        return res.status(existing.statusCode).json(existing.response);
      }
    }
    try {
      const result = await handler(req, festival);
      const statusCode = result && result.__status ? result.__status : 200;
      const body = result && result.__status ? result.body : result;
      if (key) {
        await Operation.create({
          key, actor: req.user._id, route: req.path, fingerprint,
          statusCode, response: body, createdAt: festival.clock,
        });
      }
      res.status(statusCode).json(body);
    } catch (error) {
      if (error.conflicts) {
        return res.status(error.status || 409).json({
          message: error.message, conflicts: error.conflicts,
          current: error.current || null,
        });
      }
      if (error.current) {
        return res.status(error.status || 409).json({
          message: error.message, current: error.current,
        });
      }
      throw error;
    }
  });
}

app.get('/api/program', optionalAuth, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    ...(await finalTask.program({
      festival, viewer: req.viewer,
      day: req.query.day, venueCode: req.query.venue,
    })),
  });
}));

app.get('/api/venues', route(async (req, res) => {
  res.json({ venues: await finalTask.listVenues() });
}));

app.post('/api/admin/venues', ...adminOnly, finalMutation(async (req, festival) => ({
  venue: await finalTask.saveVenue({ festival, user: req.user, ...req.body }),
})));

app.get('/api/organizer/events/:code/allocation', ...organizerOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  const event = await participation.requireFestivalEvent(req.params.code);
  if (String(event.owner) !== String(req.user._id)) {
    return res.status(403).json({ message: 'Only the event owner can see this allocation.' });
  }
  res.json({
    festival, eventCode: event.code,
    schedule: finalTask.serializeSchedule(event),
    venues: await finalTask.listVenues(),
    days: finalTask.festivalDays(festival),
    judges: await finalTask.eventJudges(event),
    judgeCandidates: await finalTask.judgeCandidates(),
    attendanceState: event.attendanceState,
  });
}));

app.post('/api/organizer/events/:code/allocation', ...organizerOnly, finalMutation(async (req, festival) => {
  const event = await finalTask.allocateEvent({
    festival, user: req.user, code: req.params.code, ...req.body,
  });
  await event.populate('owner', 'name');
  const stats = await participation.statsForEvents([event], null);
  return { event: serializeEvent(event, festival, stats.get(String(event._id))) };
}));

app.get('/api/my/schedule', ...participantOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({ festival, ...(await finalTask.mySchedule({ festival, user: req.user })) });
}));

app.get('/api/my/statements', ...participantOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({ festival, statements: await finalTask.myStatements({ user: req.user }) });
}));

app.post('/api/my/entries/:id/payments', ...participantOnly, finalMutation(async (req, festival) => {
  const { entry, payment } = await finalTask.submitPayment({
    festival, user: req.user, entryId: req.params.id,
    reference: req.body.reference, amount: req.body.amount,
  });
  return {
    __status: 201,
    body: {
      payment: {
        id: payment._id, reference: payment.reference,
        amount: payment.amount, status: payment.status,
      },
      statement: await finalTask.statementFor(entry),
    },
  };
}));

app.get('/api/admin/payments', ...adminOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({ festival, ...(await finalTask.adminPayments({ festival })) });
}));

app.post('/api/admin/payments/:id/verify', ...adminOnly, finalMutation(async (req, festival) => {
  const { payment, entry, repeated } = await finalTask.decidePayment({
    festival, user: req.user, paymentId: req.params.id, verify: true,
  });
  return {
    payment: { id: payment._id, reference: payment.reference, status: payment.status },
    repeated, statement: await finalTask.statementFor(entry),
  };
}));

app.post('/api/admin/payments/:id/reject', ...adminOnly, finalMutation(async (req, festival) => {
  const { payment, entry, repeated } = await finalTask.decidePayment({
    festival, user: req.user, paymentId: req.params.id, verify: false,
    reason: req.body.reason,
  });
  return {
    payment: {
      id: payment._id, reference: payment.reference, status: payment.status,
      rejectionReason: payment.rejectionReason,
    },
    repeated, statement: await finalTask.statementFor(entry),
  };
}));

app.post('/api/admin/entries/:id/refunds', ...adminOnly, finalMutation(async (req, festival) => {
  const { refund, entry, repeated } = await finalTask.payRefund({
    festival, user: req.user, entryId: req.params.id,
    transactionId: req.body.transactionId, amount: req.body.amount,
  });
  return {
    refund: {
      id: refund._id, transactionId: refund.transactionId, amount: refund.amount,
    },
    repeated, statement: await finalTask.statementFor(entry),
  };
}));

app.get('/api/admin/entry-history', ...adminOnly, route(async (req, res) => {
  res.json({
    statement: await finalTask.adminEntryHistory({
      entryId: req.query.entryId, reference: req.query.reference,
    }),
  });
}));

app.get('/api/admin/reports', ...adminOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    report: await finalTask.adminReports({
      organizerId: req.query.organizer, eventCode: req.query.event,
    }),
  });
}));

app.post('/api/admin/events/:code/cancel', ...adminOnly, finalMutation(async (req, festival) => {
  const { event, repeated } = await finalTask.cancelEvent({
    festival, user: req.user, code: req.params.code, reason: req.body.reason,
  });
  await event.populate('owner', 'name');
  const stats = await participation.statsForEvents([event], null);
  return {
    repeated,
    event: serializeEvent(event, festival, stats.get(String(event._id))),
  };
}));

app.get('/api/admin/audit', ...adminOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    audit: await finalTask.adminAudit({
      eventCode: req.query.event, action: req.query.action,
    }),
  });
}));

app.post('/api/organizer/events/:code/attendance/open', ...organizerOnly, finalMutation(async (req, festival) => {
  const { event, repeated } = await finalTask.openAttendance({
    festival, user: req.user, code: req.params.code,
  });
  return {
    repeated, attendanceState: event.attendanceState,
    sheet: await finalTask.attendanceSheet({ user: req.user, code: req.params.code }),
  };
}));

app.get('/api/organizer/events/:code/attendance', ...organizerOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    sheet: await finalTask.attendanceSheet({ user: req.user, code: req.params.code }),
  });
}));

app.post('/api/organizer/events/:code/attendance/mark', ...organizerOnly, finalMutation(async (req, festival) => {
  await finalTask.markAttendance({
    festival, user: req.user, code: req.params.code,
    recordId: req.body.recordId, decision: req.body.decision,
  });
  return {
    sheet: await finalTask.attendanceSheet({ user: req.user, code: req.params.code }),
  };
}));

app.post('/api/organizer/events/:code/attendance/finalize', ...organizerOnly, finalMutation(async (req, festival) => {
  const { event, repeated } = await finalTask.finalizeAttendance({
    festival, user: req.user, code: req.params.code,
  });
  return {
    repeated, attendanceState: event.attendanceState,
    sheet: await finalTask.attendanceSheet({ user: req.user, code: req.params.code }),
  };
}));

app.post('/api/organizer/events/:code/judges', ...organizerOnly, finalMutation(async (req, festival) => {
  const judges = await finalTask.assignJudges({
    festival, user: req.user, code: req.params.code, judgeIds: req.body.judgeIds,
  });
  return {
    judges: judges.map((judge) => ({ id: judge._id, name: judge.name, email: judge.email })),
  };
}));

app.get('/api/judge/competitions', ...judgeOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    competitions: await finalTask.judgeDashboard({ festival, user: req.user }),
  });
}));

app.post('/api/judge/events/:code/evaluations', ...judgeOnly, finalMutation(async (req, festival) => {
  const evaluation = await finalTask.saveEvaluation({
    festival, user: req.user, code: req.params.code,
    entryId: req.body.entryId, scores: req.body, submit: Boolean(req.body.submit),
  });
  return {
    evaluation: {
      id: evaluation._id, kind: evaluation.kind, version: evaluation.version,
      design: evaluation.design, execution: evaluation.execution,
      impact: evaluation.impact, savedAt: evaluation.savedAt,
    },
    competitions: await finalTask.judgeDashboard({ festival, user: req.user }),
  };
}));

app.post('/api/organizer/events/:code/results/publish', ...organizerOnly, finalMutation(async (req, festival) => {
  const publication = await finalTask.publishResults({
    festival, user: req.user, code: req.params.code,
  });
  return {
    version: publication.version, publishedAt: publication.publishedAt,
    results: await finalTask.resultsFor({
      festival, user: req.user, code: req.params.code,
    }),
  };
}));

app.get('/api/events/:code/results', optionalAuth, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({
    festival,
    results: await finalTask.resultsFor({
      festival, user: req.viewer, code: req.params.code,
      version: req.query.version,
    }),
  });
}));

app.post('/api/events/:code/appeals', ...participantOnly, finalMutation(async (req, festival) => {
  const { appeal } = await finalTask.submitAppeal({
    festival, user: req.user, code: req.params.code,
    criterion: req.body.criterion, grounds: req.body.grounds,
  });
  return {
    __status: 201,
    body: {
      appeal: {
        id: appeal._id, criterion: appeal.criterion, status: appeal.status,
        baseVersion: appeal.baseVersion, submittedAt: appeal.submittedAt,
      },
      results: await finalTask.resultsFor({
        festival, user: req.user, code: req.params.code,
      }),
    },
  };
}));

app.get('/api/admin/appeals', ...adminOnly, route(async (req, res) => {
  const festival = await requireConfiguredFestival();
  res.json({ festival, appeals: await finalTask.adminAppeals() });
}));

app.post('/api/admin/appeals/:id/rule', ...adminOnly, finalMutation(async (req, festival) => {
  const { appeal, repeated, publication } = await finalTask.ruleAppeal({
    festival, user: req.user, appealId: req.params.id,
    accept: Boolean(req.body.accept), reason: req.body.reason,
    certifiedScore: req.body.certifiedScore,
    reviewedVersion: req.body.reviewedVersion,
  });
  return {
    repeated,
    appeal: {
      id: appeal._id, status: appeal.status,
      certifiedScore: appeal.certifiedScore, rulingReason: appeal.rulingReason,
    },
    publicationVersion: publication ? publication.version : null,
    appeals: await finalTask.adminAppeals(),
  };
}));


const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log('Server running on port ' + PORT);
});






