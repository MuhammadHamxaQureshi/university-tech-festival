const jwt = require('jsonwebtoken');
const User = require('./models/User');

function publicUser(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    university: user.university,
    division: user.division,
  };
}

async function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';

  if (!token) {
    return res.status(401).json({ message: 'Sign in required.' });
  }

  try {
    const data = jwt.verify(token, process.env.JWT_SECRET);
    const user = await User.findById(data.id);

    if (!user) {
      return res.status(401).json({ message: 'Sign in required.' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ message: 'Sign in required.' });
  }
}

function requireRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You do not have permission for this action.' });
    }
    next();
  };
}
function parsePakistanDateTime(value) {
  if (typeof value !== 'string') return null;
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;

  const date = new Date(value + ':00+05:00');
  const check = new Date(date.getTime() + 5 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);

  return check === value ? date : null;
}

function eventState(event, clock) {
  if (clock < event.opensAt) return 'Upcoming';
  if (clock < event.closesAt) return 'Open';
  return 'Closed';
}

function overlapIsAllowed(candidate, publishedEvents) {
  if (candidate.format !== 'Competition') return true;

  const others = publishedEvents.filter((event) =>
    event.format === 'Competition' &&
    event.fee === candidate.fee &&
    String(event._id) !== String(candidate._id || '')
  );

  const points = [candidate.opensAt];
  others.forEach((event) => {
    if (event.opensAt > candidate.opensAt && event.opensAt < candidate.closesAt) {
      points.push(event.opensAt);
    }
  });

  return points.every((point) => {
    const active = others.filter((event) =>
      event.opensAt <= point && point < event.closesAt
    ).length;
    return active + 1 <= 2;
  });
}

module.exports = {
  publicUser,
  requireAuth,
  requireRole,
  parsePakistanDateTime,
  eventState,
  overlapIsAllowed,
};