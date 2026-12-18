import { useEffect, useMemo, useState } from 'react';
import './App.css';

async function api(path, options = {}) {
  const token = localStorage.getItem('token');
  const response = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
      ...(options.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Something went wrong.');
  return data;
}

function formatDateTime(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(new Date(value)) + ' PKT';
}

function toInputValue(value) {
  if (!value) return '';
  return new Date(new Date(value).getTime() + 5 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 16);
}

function getRoute() {
  const hash = window.location.hash.replace('#', '') || '/home';
  return hash;
}

function go(path) {
  window.location.hash = path;
}
const eventImages = {
  WS1: 'https://images.unsplash.com/photo-1498050108023-c5249f4df085?auto=format&fit=crop&w=800&q=80',
  CP1: 'https://images.unsplash.com/photo-1515879218367-8466d910aaa4?auto=format&fit=crop&w=800&q=80',
  WS2: 'https://images.unsplash.com/photo-1677442136019-21780ecad995?auto=format&fit=crop&w=800&q=80',
  CP2: 'https://images.unsplash.com/photo-1485827404703-89b55fcc595e?auto=format&fit=crop&w=800&q=80',
  WS3: 'https://images.unsplash.com/photo-1551288049-bebda4e38f71?auto=format&fit=crop&w=800&q=80',
  CP3: 'https://images.unsplash.com/photo-1504384308090-c894fdcc538d?auto=format&fit=crop&w=800&q=80',
  WS4: 'https://images.unsplash.com/photo-1550751827-4bd374c3f58b?auto=format&fit=crop&w=800&q=80',
};

function EventCard({ event }) {
  const image = eventImages[event.code] || 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=800&q=80';
  return (
    <article className="card">
      <img className="card-image" src={image} alt={event.title} />
      <p className="code">{event.code}</p>
      <h3>{event.title}</h3>
      <p>Format: {event.format}</p>
      <p>Fee: PKR {event.fee}</p>
      <p>Registration closes: {formatDateTime(event.closesAt)}</p>
      <p>State: {event.state}</p>
      <button onClick={() => go('/events/' + event.code)}>View Details</button>
    </article>
  );
}

function HomeView({ festival, events }) {
  if (!festival) {
    return (
      <section>
        <h1>Home</h1>
        <p>The festival has not been configured yet.</p>
        <p>Profile ID: P23</p>
      </section>
    );
  }

  const dates = [0, 1, 2].map((days) => {
    const date = new Date(festival.firstDate + 'T00:00:00+05:00');
    date.setDate(date.getDate() + days);
    return new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Karachi',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  });

  const nextDeadlines = events
    .filter((event) => new Date(event.closesAt) > new Date(festival.clock))
    .sort((a, b) =>
      new Date(a.closesAt) - new Date(b.closesAt) ||
      b.code.localeCompare(a.code)
    )
    .slice(0, 3);

  return (
    <section>
      <h1>Home</h1>
    <div className="hero">
  <h2>{festival.title}</h2>
  <p>Festival dates: {dates.join(', ')}</p>
  <p>Profile ID: P23</p>
  <p>Current festival time: {formatDateTime(festival.clock)}</p>
  <p>Total published events: {events.length}</p>
  <div className="actions">
    <button onClick={() => go('/events')}>Browse Events</button>
    <button onClick={() => go('/register')}>Register</button>
    <button onClick={() => go('/sign-in')}>Sign In</button>
  </div>
</div>

      <h2>Next registration deadlines</h2>
      {nextDeadlines.length === 0 ? (
        <p>No upcoming registration deadlines.</p>
      ) : (
        <div className="grid">
          {nextDeadlines.map((event) => (
            <EventCard key={event.code} event={event} />
          ))}
        </div>
      )}
    </section>
  );
}

function EventsView({ events }) {
  const [search, setSearch] = useState('');
  const [format, setFormat] = useState('');
  const [state, setState] = useState('');
  const [sort, setSort] = useState('default');
  const [page, setPage] = useState(1);

  const filtered = useMemo(() => {
    const text = search.trim().toLowerCase();
    const result = events.filter((event) =>
      (!text || event.title.toLowerCase().includes(text)) &&
      (!format || event.format === format) &&
      (!state || event.state === state)
    );

    const byCode = (a, b) => b.code.localeCompare(a.code);
    if (sort === 'fee-asc') result.sort((a, b) => a.fee - b.fee || byCode(a, b));
    else if (sort === 'fee-desc') result.sort((a, b) => b.fee - a.fee || byCode(a, b));
    else if (sort === 'closing-asc') result.sort((a, b) => new Date(a.closesAt) - new Date(b.closesAt) || byCode(a, b));
    else if (sort === 'closing-desc') result.sort((a, b) => new Date(b.closesAt) - new Date(a.closesAt) || byCode(a, b));
    else {
      const order = { Closed: 0, Open: 1, Upcoming: 2 };
      result.sort((a, b) =>
        order[a.state] - order[b.state] ||
        new Date(a.closesAt) - new Date(b.closesAt) ||
        byCode(a, b)
      );
    }
    return result;
  }, [events, search, format, state, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / 6));
  const pageEvents = filtered.slice((page - 1) * 6, page * 6);

  function clearFilters() {
    setSearch('');
    setFormat('');
    setState('');
    setSort('default');
    setPage(1);
  }

  return (
    <section>
      <h1>Events</h1>
      <div className="filters">
        <label>
          Search by title
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} />
        </label>
        <label>
          Format
          <select value={format} onChange={(e) => { setFormat(e.target.value); setPage(1); }}>
            <option value="">All formats</option>
            <option>Workshop</option>
            <option>Competition</option>
          </select>
        </label>
        <label>
          State
          <select value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}>
            <option value="">All states</option>
            <option>Upcoming</option>
            <option>Open</option>
            <option>Closed</option>
          </select>
        </label>
        <label>
          Sort
          <select value={sort} onChange={(e) => { setSort(e.target.value); setPage(1); }}>
            <option value="default">Default</option>
            <option value="fee-asc">Fee: low to high</option>
            <option value="fee-desc">Fee: high to low</option>
            <option value="closing-asc">Closing: earliest first</option>
            <option value="closing-desc">Closing: latest first</option>
          </select>
        </label>
        <button onClick={clearFilters}>Clear Filters</button>
      </div>

      <p>{filtered.length} result(s) found</p>
      {pageEvents.length === 0 ? (
        <p>No events match your filters.</p>
      ) : (
        <div className="grid">
          {pageEvents.map((event) => (
            <EventCard key={event.code} event={event} />
          ))}
        </div>
      )}

      <div className="actions">
        <button disabled={page <= 1} onClick={() => setPage(page - 1)}>Previous</button>
        <span>Page {page} of {pageCount}</span>
        <button disabled={page >= pageCount} onClick={() => setPage(page + 1)}>Next</button>
      </div>
    </section>
  );
}
function EventDetailsView({ code }) {
  const [event, setEvent] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/api/events/' + code)
      .then((data) => setEvent(data.event))
      .catch((err) => setError(err.message));
  }, [code]);

  if (error) return <section><h1>Event Details</h1><p>{error}</p></section>;
  if (!event) return <section><h1>Event Details</h1><p>Loading...</p></section>;

  return (
    <section>
      <h1>Event Details</h1>
      <p className="code">{event.code}</p>
      <h2>{event.title}</h2>
      <p>{event.description}</p>
      <p>Format: {event.format}</p>
      <p>Capacity: {event.capacity}</p>
      <p>Fee: PKR {event.fee}</p>
      <p>Registration opens: {formatDateTime(event.opensAt)}</p>
      <p>Registration closes: {formatDateTime(event.closesAt)}</p>
      <p>Organizer: {event.organizerName}</p>
      <p>Registration state: {event.state}</p>
      <button onClick={() => go('/events')}>Back to Events</button>
    </section>
  );
}

function AuthView({ mode, onAuth }) {
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    university: '',
    division: 'A',
  });
  const [error, setError] = useState('');
  const isRegister = mode === 'register';

  function update(field, value) {
    setForm({ ...form, [field]: value });
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    try {
      const data = await api(
        isRegister ? '/api/auth/register' : '/api/auth/sign-in',
        { method: 'POST', body: JSON.stringify(form) }
      );
      onAuth(data);
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h1>{isRegister ? 'Register' : 'Sign In'}</h1>
      {error && <p className="message">{error}</p>}
      <form className="form" onSubmit={submit}>
        {isRegister && (
          <label>
            Name
            <input required value={form.name} onChange={(e) => update('name', e.target.value)} />
          </label>
        )}
        <label>
          Email
          <input required type="email" value={form.email} onChange={(e) => update('email', e.target.value)} />
        </label>
        <label>
          Password
          <input required type="password" value={form.password} onChange={(e) => update('password', e.target.value)} />
        </label>
        {isRegister && (
          <>
            <label>
              University
              <input required value={form.university} onChange={(e) => update('university', e.target.value)} />
            </label>
            <label>
              Division
              <select value={form.division} onChange={(e) => update('division', e.target.value)}>
                <option>A</option>
                <option>B</option>
                <option>C</option>
              </select>
            </label>
          </>
        )}
        <button type="submit">{isRegister ? 'Register' : 'Sign In'}</button>
      </form>
    </section>
  );
}
function ParticipantDashboardView({ festival, events, user }) {
  const openEvents = events.filter((event) => event.state === 'Open');

  return (
    <section>
      <h1>Participant Dashboard</h1>
      <p>Current festival time: {formatDateTime(festival?.clock)}</p>
      <h2>Personal details</h2>
      <p>Name: {user.name}</p>
      <p>Email: {user.email}</p>
      <p>University: {user.university}</p>
      <p>Division: {user.division}</p>

      <h2>Open events</h2>
      {openEvents.length === 0 ? (
        <p>No events are open right now.</p>
      ) : (
        <div className="grid">
          {openEvents.map((event) => (
            <EventCard key={event.code} event={event} />
          ))}
        </div>
      )}
    </section>
  );
}

function MyProfileView({ user, onUser }) {
  const [name, setName] = useState(user.name);
  const [university, setUniversity] = useState(user.university);
  const [message, setMessage] = useState('');

  async function submit(event) {
    event.preventDefault();
    try {
      const data = await api('/api/profile', {
        method: 'PUT',
        body: JSON.stringify({ name, university }),
      });
      onUser(data.user);
      setMessage('Profile saved.');
    } catch (err) {
      setMessage(err.message);
    }
  }

  return (
    <section>
      <h1>My Profile</h1>
      <p>Name: {user.name}</p>
      <p>Email: {user.email}</p>
      <p>Role: {user.role}</p>
      <p>University: {user.university}</p>
      {user.division && <p>Division: {user.division}</p>}
      {message && <p className="message">{message}</p>}

      <form className="form" onSubmit={submit}>
        <label>
          Name
          <input required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          University
          <input required value={university} onChange={(e) => setUniversity(e.target.value)} />
        </label>
        <button type="submit">Save</button>
      </form>
    </section>
  );
}

function NoAccessView({ title }) {
  return (
    <section>
      <h1>{title}</h1>
      <p>You do not have permission to view this page. Please sign in with the correct account.</p>
      <button onClick={() => go('/sign-in')}>Sign In</button>
    </section>
  );
}
function OrganizerView({ mode, festival, refreshPublic }) {
  const emptyForm = {
    code: '',
    title: '',
    description: '',
    format: 'Workshop',
    capacity: 10,
    fee: 0,
    opensAt: '',
    closesAt: '',
  };
  const [ownEvents, setOwnEvents] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [editingCode, setEditingCode] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');

  async function loadOwn() {
    const data = await api('/api/organizer/events');
    setOwnEvents(data.events);
  }

  useEffect(() => {
    loadOwn().catch((err) => setMessage(err.message));
  }, []);

  function update(field, value) {
    setForm({ ...form, [field]: value });
  }

  async function submit(event) {
    event.preventDefault();
    try {
      if (editingCode) {
        await api('/api/organizer/events/' + editingCode, {
          method: 'PUT',
          body: JSON.stringify(form),
        });
        setMessage('Event saved.');
      } else {
        await api('/api/organizer/events', {
          method: 'POST',
          body: JSON.stringify(form),
        });
        setMessage('Draft event created.');
      }
      setForm(emptyForm);
      setEditingCode('');
      await loadOwn();
      await refreshPublic();
    } catch (err) {
      setMessage(err.message);
    }
  }

  function edit(event) {
    setEditingCode(event.code);
    setForm({
      code: event.code,
      title: event.title,
      description: event.description,
      format: event.format,
      capacity: event.capacity,
      fee: event.fee,
      opensAt: toInputValue(event.opensAt),
      closesAt: toInputValue(event.closesAt),
    });
    go('/manage-events');
  }

  async function changePublication(event, action) {
    try {
      await api('/api/organizer/events/' + event.code + '/' + action, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessage(action === 'publish' ? 'Event published.' : 'Event unpublished.');
      await loadOwn();
      await refreshPublic();
    } catch (err) {
      setMessage(err.message);
    }
  }

  const counts = {
    Draft: ownEvents.filter((event) => !event.published).length,
    Upcoming: ownEvents.filter((event) => event.state === 'Upcoming').length,
    Open: ownEvents.filter((event) => event.state === 'Open').length,
    Closed: ownEvents.filter((event) => event.state === 'Closed').length,
  };

  const text = search.trim().toLowerCase();
  const visible = ownEvents.filter((event) =>
    !text ||
    event.title.toLowerCase().includes(text) ||
    event.code.toLowerCase().includes(text)
  );

  return (
    <section>
      <h1>{mode === 'dashboard' ? 'Organizer Dashboard' : 'Manage Events'}</h1>
      <p>Current festival time: {formatDateTime(festival?.clock)}</p>
      <p>
        Draft: {counts.Draft} | Upcoming: {counts.Upcoming} |
        Open: {counts.Open} | Closed: {counts.Closed}
      </p>
      {message && <p className="message">{message}</p>}

      {mode === 'manage' && (
        <form className="form" onSubmit={submit}>
          <h2>{editingCode ? 'Edit Event' : 'Create Event'}</h2>
          <label>
            Event code
            <input required disabled={!!editingCode} value={form.code}
              onChange={(e) => update('code', e.target.value.toUpperCase())} />
          </label>
          <label>
            Title
            <input required value={form.title} onChange={(e) => update('title', e.target.value)} />
          </label>
          <label>
            Description
            <textarea required value={form.description}
              onChange={(e) => update('description', e.target.value)} />
          </label>
          <label>
            Format
            <select value={form.format} onChange={(e) => update('format', e.target.value)}>
              <option>Workshop</option>
              <option>Competition</option>
            </select>
          </label>
          <label>
            Capacity
            <input required type="number" min="1" max="28" value={form.capacity}
              onChange={(e) => update('capacity', e.target.value)} />
          </label>
          <label>
            Fee (PKR)
            <input required type="number" min="0" max="5500" value={form.fee}
              onChange={(e) => update('fee', e.target.value)} />
          </label>
          <label>
            Registration opening
            <input required type="datetime-local" value={form.opensAt}
              onChange={(e) => update('opensAt', e.target.value)} />
          </label>
          <label>
            Registration closing
            <input required type="datetime-local" value={form.closesAt}
              onChange={(e) => update('closesAt', e.target.value)} />
          </label>
          <button type="submit">{editingCode ? 'Save' : 'Create Event'}</button>
        </form>
      )}

      <label>
        Search by title or code
        <input value={search} onChange={(e) => setSearch(e.target.value)} />
      </label>

      <div className="grid">
        {visible.map((event) => (
          <article className="card" key={event.code}>
            <p className="code">{event.code}</p>
            <h3>{event.title}</h3>
            <p>Format: {event.format}</p>
            <p>Fee: PKR {event.fee}</p>
            <p>State: {event.published ? event.state : 'Draft'}</p>
            <p>Registration opens: {formatDateTime(event.opensAt)}</p>
            <p>Registration closes: {formatDateTime(event.closesAt)}</p>
            <div className="actions">
              <button onClick={() => edit(event)}>Edit</button>
              {event.published ? (
                <button onClick={() => changePublication(event, 'unpublish')}>Unpublish</button>
              ) : (
                <button onClick={() => changePublication(event, 'publish')}>Publish</button>
              )}
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
function AdminView({ mode, festival, setFestival, refreshPublic }) {
  const [users, setUsers] = useState([]);
  const [allEvents, setAllEvents] = useState([]);
  const [message, setMessage] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [festivalForm, setFestivalForm] = useState({ title: '', firstDate: '', clock: '' });
  const [clock, setClock] = useState('');
  const [userForm, setUserForm] = useState({
    name: '',
    email: '',
    password: '',
    role: 'organizer',
    university: '',
    division: '',
  });

  async function loadAdmin() {
    const usersData = await api('/api/admin/users');
    const eventsData = await api('/api/admin/events');
    setUsers(usersData.users);
    setAllEvents(eventsData.events);
    if (eventsData.festival) setFestival(eventsData.festival);
  }

  useEffect(() => {
    loadAdmin().catch((err) => setMessage(err.message));
  }, []);

  useEffect(() => {
    if (festival) {
      setFestivalForm({
        title: festival.title,
        firstDate: festival.firstDate,
        clock: toInputValue(festival.clock),
      });
      setClock(toInputValue(festival.clock));
    }
  }, [festival]);

  async function saveFestival(event) {
    event.preventDefault();
    try {
      const data = await api('/api/admin/festival', {
        method: 'PUT',
        body: JSON.stringify(festivalForm),
      });
      setFestival(data.festival);
      setMessage('Festival saved.');
      await refreshPublic();
      await loadAdmin();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function advanceClock(event) {
    event.preventDefault();
    try {
      const data = await api('/api/admin/clock', {
        method: 'POST',
        body: JSON.stringify({ clock }),
      });
      setFestival(data.festival);
      setMessage('Festival clock advanced.');
      await refreshPublic();
      await loadAdmin();
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function createUser(event) {
    event.preventDefault();
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify(userForm),
      });
      setMessage('User created.');
      setUserForm({ name: '', email: '', password: '', role: 'organizer', university: '', division: '' });
      await loadAdmin();
    } catch (err) {
      setMessage(err.message);
    }
  }

  const roleCounts = ['participant', 'organizer', 'admin', 'judge'].map((role) => ({
    role,
    count: users.filter((item) => item.role === role).length,
  }));
  const eventCounts = {
    Draft: allEvents.filter((event) => !event.published).length,
    Upcoming: allEvents.filter((event) => event.state === 'Upcoming').length,
    Open: allEvents.filter((event) => event.state === 'Open').length,
    Closed: allEvents.filter((event) => event.state === 'Closed').length,
  };

  const text = search.trim().toLowerCase();
  const visibleUsers = users.filter((item) =>
    (!text || item.name.toLowerCase().includes(text) || item.email.toLowerCase().includes(text)) &&
    (!roleFilter || item.role === roleFilter)
  );

  return (
    <section>
      <h1>{mode === 'dashboard' ? 'Admin Dashboard' : 'Users'}</h1>
      <p>Current festival time: {formatDateTime(festival?.clock)}</p>
      {message && <p className="message">{message}</p>}

      {mode === 'dashboard' && (
        <>
          <h2>Accounts by role</h2>
          {roleCounts.map((item) => (
            <p key={item.role}>{item.role}: {item.count}</p>
          ))}

          <h2>Events by state</h2>
          <p>
            Draft: {eventCounts.Draft} | Upcoming: {eventCounts.Upcoming} |
            Open: {eventCounts.Open} | Closed: {eventCounts.Closed}
          </p>

          <form className="form" onSubmit={saveFestival}>
            <h2>Festival configuration</h2>
            <label>
              Festival title
              <input required value={festivalForm.title}
                onChange={(e) => setFestivalForm({ ...festivalForm, title: e.target.value })} />
            </label>
            <label>
              First festival date
              <input required type="date" value={festivalForm.firstDate}
                onChange={(e) => setFestivalForm({ ...festivalForm, firstDate: e.target.value })} />
            </label>
            {!festival && (
              <label>
                Initial festival clock
                <input required type="datetime-local" value={festivalForm.clock}
                  onChange={(e) => setFestivalForm({ ...festivalForm, clock: e.target.value })} />
              </label>
            )}
            <button type="submit">Save</button>
          </form>

          <form className="form" onSubmit={advanceClock}>
            <h2>Festival clock</h2>
            <label>
              New festival date and time
              <input required type="datetime-local" value={clock}
                onChange={(e) => setClock(e.target.value)} />
            </label>
            <button type="submit">Advance Clock</button>
          </form>
        </>
      )}

      {mode === 'users' && (
        <>
          <form className="form" onSubmit={createUser}>
            <h2>Create User</h2>
            <label>
              Name
              <input required value={userForm.name}
                onChange={(e) => setUserForm({ ...userForm, name: e.target.value })} />
            </label>
            <label>
              Email
              <input required type="email" value={userForm.email}
                onChange={(e) => setUserForm({ ...userForm, email: e.target.value })} />
            </label>
            <label>
              Password
              <input required type="password" value={userForm.password}
                onChange={(e) => setUserForm({ ...userForm, password: e.target.value })} />
            </label>
            <label>
              Role
              <select value={userForm.role}
                onChange={(e) => setUserForm({ ...userForm, role: e.target.value })}>
                <option value="organizer">organizer</option>
                <option value="judge">judge</option>
              </select>
            </label>
            <label>
              University
              <input value={userForm.university}
                onChange={(e) => setUserForm({ ...userForm, university: e.target.value })} />
            </label>
            <label>
              Division
              <select value={userForm.division}
                onChange={(e) => setUserForm({ ...userForm, division: e.target.value })}>
                <option value="">None</option>
                <option>A</option>
                <option>B</option>
                <option>C</option>
              </select>
            </label>
            <button type="submit">Create User</button>
          </form>

          <div className="filters">
            <label>
              Search by name or email
              <input value={search} onChange={(e) => setSearch(e.target.value)} />
            </label>
            <label>
              Role
              <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
                <option value="">All roles</option>
                <option value="participant">participant</option>
                <option value="organizer">organizer</option>
                <option value="admin">admin</option>
                <option value="judge">judge</option>
              </select>
            </label>
          </div>

          <div className="grid">
            {visibleUsers.map((item) => (
              <article className="card" key={item.id}>
                <h3>{item.name}</h3>
                <p>Email: {item.email}</p>
                <p>Role: {item.role}</p>
                <p>University: {item.university || '-'}</p>
                <p>Division: {item.division || '-'}</p>
              </article>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
export default function App() {
  const [route, setRoute] = useState(getRoute());
  const [festival, setFestival] = useState(null);
  const [events, setEvents] = useState([]);
  const [user, setUser] = useState(null);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);

  async function loadPublic() {
    const data = await api('/api/events');
    setFestival(data.festival);
    setEvents(data.events);
  }

  useEffect(() => {
    const onHashChange = () => setRoute(getRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    async function start() {
      try {
        await loadPublic();
        if (localStorage.getItem('token')) {
          const data = await api('/api/auth/me');
          setUser(data.user);
        }
      } catch (error) {
        localStorage.removeItem('token');
        setMessage(error.message);
      } finally {
        setLoading(false);
      }
    }
    start();
  }, []);

  function signOut() {
    localStorage.removeItem('token');
    setUser(null);
    go('/home');
  }
  function handleAuth(data) {
  localStorage.setItem('token', data.token);
  setUser(data.user);
  setMessage('');
  if (data.user.role === 'participant') go('/participant-dashboard');
  else if (data.user.role === 'organizer') go('/organizer-dashboard');
  else if (data.user.role === 'admin') go('/admin-dashboard');
  else go('/my-profile');
}

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go('/home')}>
          University Technology Festival
        </button>
        <nav>
          <button onClick={() => go('/home')}>Home</button>
          <button onClick={() => go('/events')}>Events</button>
          {!user && <button onClick={() => go('/register')}>Register</button>}
          {!user && <button onClick={() => go('/sign-in')}>Sign In</button>}
          {user?.role === 'participant' && (
            <button onClick={() => go('/participant-dashboard')}>Participant Dashboard</button>
          )}
          {user?.role === 'organizer' && (
            <>
              <button onClick={() => go('/organizer-dashboard')}>Organizer Dashboard</button>
              <button onClick={() => go('/manage-events')}>Manage Events</button>
            </>
          )}
          {user?.role === 'admin' && (
            <>
              <button onClick={() => go('/admin-dashboard')}>Admin Dashboard</button>
              <button onClick={() => go('/users')}>Users</button>
            </>
          )}
          {user && <button onClick={() => go('/my-profile')}>My Profile</button>}
          {user && <button onClick={signOut}>Sign Out</button>}
        </nav>
      </header>

      <main>
        {message && <p className="message">{message}</p>}
        {loading ? (
  <p>Loading...</p>
) : route === '/events' ? (
  <EventsView events={events} />
) : route.startsWith('/events/') ? (
  <EventDetailsView code={route.split('/')[2]} />
) : route === '/register' ? (
  <AuthView mode="register" onAuth={handleAuth} />
) : route === '/sign-in' ? (
  <AuthView mode="sign-in" onAuth={handleAuth} />
) : route === '/participant-dashboard' ? (
  user?.role === 'participant'
    ? <ParticipantDashboardView festival={festival} events={events} user={user} />
    : <NoAccessView title="Participant Dashboard" />
) : route === '/my-profile' ? (
  user
    ? <MyProfileView user={user} onUser={setUser} />
    : <NoAccessView title="My Profile" />
) : route === '/organizer-dashboard' ? (
  user?.role === 'organizer'
    ? <OrganizerView mode="dashboard" festival={festival} refreshPublic={loadPublic} />
    : <NoAccessView title="Organizer Dashboard" />
) : route === '/manage-events' ? (
  user?.role === 'organizer'
    ? <OrganizerView mode="manage" festival={festival} refreshPublic={loadPublic} />
    : <NoAccessView title="Manage Events" />
) : route === '/admin-dashboard' ? (
  user?.role === 'admin'
    ? <AdminView mode="dashboard" festival={festival} setFestival={setFestival} refreshPublic={loadPublic} />
    : <NoAccessView title="Admin Dashboard" />
) : route === '/users' ? (
  user?.role === 'admin'
    ? <AdminView mode="users" festival={festival} setFestival={setFestival} refreshPublic={loadPublic} />
    : <NoAccessView title="Users" />
) : (
  <HomeView festival={festival} events={events} />
)}
      </main>
      <footer className="footer">
  <p>University Technology Festival</p>
  <p>Profile ID: P23</p>
</footer>
    </div>
  );
}