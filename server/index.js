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

app.post('/api/admin/clock', requireAuth, requireRole('admin'), async (req, res) => {
  const festival = await getFestival();
  const clock = parsePakistanDateTime(clean(req.body.clock));

  if (!festival) {
    return res.status(400).json({ message: 'Configure the festival first.' });
  }
  if (!clock || clock <= festival.clock) {
    return res.status(400).json({ message: 'Choose a later festival date and time.' });
  }

  festival.clock = clock;
  await festival.save();
  res.json({ festival });
});
function serializeEvent(event, festival) {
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
    state: event.published && festival ? eventState(event, festival.clock) : 'Draft',
  };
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

app.get('/api/events', async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find({ published: true }).populate('owner', 'name');
  res.json({ festival, events: events.map((event) => serializeEvent(event, festival)) });
});

app.get('/api/events/:code', async (req, res) => {
  const festival = await getFestival();
  const event = await Event.findOne({ code: req.params.code }).populate('owner', 'name');

  if (!event) return res.status(404).json({ message: 'Event not found.' });
  if (!event.published) return res.status(403).json({ message: 'This event is not published.' });

  res.json({ festival, event: serializeEvent(event, festival) });
});
app.get('/api/organizer/events', requireAuth, requireRole('organizer'), async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find({ owner: req.user._id }).populate('owner', 'name');
  res.json({ festival, events: events.map((event) => serializeEvent(event, festival)) });
});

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

app.get('/api/admin/events', requireAuth, requireRole('admin'), async (req, res) => {
  const festival = await getFestival();
  const events = await Event.find().populate('owner', 'name');
  res.json({ festival, events: events.map((event) => serializeEvent(event, festival)) });
});
const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log('Server running on port ' + PORT);
});






