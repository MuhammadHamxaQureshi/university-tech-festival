import { useEffect, useMemo, useState } from 'react';
import './App.css';
import {
  ProgramView, ResultsView, MySchedulePaymentsView, JudgeView,
  OrganizerFinalView, AdminFinalView,
} from './FinalViews.jsx';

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

function Badge({ tone, children }) {
  return <span className={'badge badge-' + (tone || 'neutral')}>{children}</span>;
}

function stateTone(state) {
  if (state === 'Open' || state === 'confirmed') return 'green';
  if (state === 'Upcoming' || state === 'waiting') return 'amber';
  if (state === 'Closed' || state === 'declined' || state === 'expired') return 'red';
  return 'neutral';
}

function statusLabel(status) {
  if (!status) return '';
  return status.charAt(0).toUpperCase() + status.slice(1);
}

function CapacityBar({ event }) {
  const occupancy = event.occupancy || 0;
  const percent = event.capacity
    ? Math.min(100, Math.round((occupancy / event.capacity) * 100))
    : 0;
  return (
    <div className="capacity">
      <div className="capacity-track">
        <div className="capacity-fill" style={{ width: percent + '%' }} />
      </div>
      <div className="capacity-text">
        <span>{occupancy} / {event.capacity} places filled</span>
        <span>{event.vacancies ?? event.capacity} vacancies</span>
        <span>Queue: {event.queueSize || 0}</span>
      </div>
    </div>
  );
}

function EventCard({ event }) {
  const image = eventImages[event.code] || 'https://images.unsplash.com/photo-1519389950473-47ba0277781c?auto=format&fit=crop&w=800&q=80';
  return (
    <article className="card event-card">
      <img className="card-image" src={image} alt={event.title} />
      <div className="card-body">
        <div className="badge-row">
          <span className="code">{event.code}</span>
          <Badge tone={event.format === 'Competition' ? 'purple' : 'blue'}>{event.format}</Badge>
          <Badge tone={stateTone(event.state)}>{event.state}</Badge>
          {event.myStatus && (
            <Badge tone={stateTone(event.myStatus)}>
              You: {statusLabel(event.myStatus)}
              {event.myQueuePosition ? ' #' + event.myQueuePosition : ''}
            </Badge>
          )}
        </div>
        <h3>{event.title}</h3>
        <p className="muted">Fee: PKR {event.fee.toLocaleString()}</p>
        <p className="muted">Registration closes: {formatDateTime(event.closesAt)}</p>
        <CapacityBar event={event} />
        <button onClick={() => go('/events/' + event.code)}>View Details</button>
      </div>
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
function EventDetailsView({ code, user, refreshPublic, onNoticeChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [teamName, setTeamName] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    const result = await api('/api/events/' + code);
    setData(result);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, [code]);

  async function reloadAll() {
    await load();
    if (refreshPublic) await refreshPublic();
    if (onNoticeChange) await onNoticeChange();
  }

  async function act(action, successMessage) {
    setBusy(true);
    setMessage('');
    try {
      const result = await action();
      setMessage(
        typeof successMessage === 'function'
          ? successMessage(result)
          : successMessage
      );
      await reloadAll();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  if (error) return <section><h1>Event Details</h1><p className="message">{error}</p></section>;
  if (!data) return <section><h1>Event Details</h1><p>Loading...</p></section>;

  const event = data.event;
  const viewer = data.viewer;
  const isParticipant = user?.role === 'participant';
  const isOpen = event.state === 'Open';
  const entryLabel = event.vacancies > 0 ? 'Request a Place' : 'Join Waiting List';

  return (
    <section>
      <h1>Event Details</h1>
      <article className="card detail-card">
        <div className="badge-row">
          <span className="code">{event.code}</span>
          <Badge tone={event.format === 'Competition' ? 'purple' : 'blue'}>{event.format}</Badge>
          <Badge tone={stateTone(event.state)}>{event.state}</Badge>
          {event.myStatus && (
            <Badge tone={stateTone(event.myStatus)}>
              Your status: {statusLabel(event.myStatus)}
              {event.myQueuePosition ? ' #' + event.myQueuePosition : ''}
            </Badge>
          )}
        </div>
        <h2>{event.title}</h2>
        <p>{event.description}</p>
        <div className="detail-grid">
          <p><strong>Format:</strong> {event.format}</p>
          <p><strong>Capacity:</strong> {event.capacity} entries</p>
          <p><strong>Fee:</strong> PKR {event.fee.toLocaleString()}</p>
          <p><strong>Organizer:</strong> {event.organizerName}</p>
          <p><strong>Registration opens:</strong> {formatDateTime(event.opensAt)}</p>
          <p><strong>Registration closes:</strong> {formatDateTime(event.closesAt)}</p>
          <p><strong>Registration state:</strong> {event.state}</p>
          <p><strong>Current festival time:</strong> {formatDateTime(data.festival?.clock)}</p>
        </div>
        <CapacityBar event={event} />
        <div className="stats">
          <div className="stat"><strong>{event.vacancies}</strong><span>Vacancies</span></div>
          <div className="stat"><strong>{event.queueSize}</strong><span>Waiting queue</span></div>
          {viewer?.allowance && (
            <div className="stat">
              <strong>{viewer.allowance.remaining} / {viewer.allowance.limit}</strong>
              <span>Your remaining allowance</span>
            </div>
          )}
        </div>
      </article>

      {message && <p className="message">{message}</p>}

      {!user && (
        <div className="card">
          <h2>Take part</h2>
          <p>Sign in as a participant to request a place or join a team.</p>
          <div className="actions">
            <button onClick={() => go('/sign-in')}>Sign In</button>
            <button className="button-secondary" onClick={() => go('/register')}>Register</button>
          </div>
        </div>
      )}

      {user && !isParticipant && (
        <div className="card">
          <h2>Take part</h2>
          <p>Only participants can enter events. Your role is {user.role}.</p>
        </div>
      )}

      {isParticipant && !isOpen && (
        <div className="card">
          <h2>Take part</h2>
          <p>
            Registration is {event.state.toLowerCase()}.
            {event.myStatus
              ? ' Your entry status is ' + statusLabel(event.myStatus) + '.'
              : ' Entries are accepted only while registration is open.'}
          </p>
          <button className="button-secondary" onClick={() => go('/my-entries')}>
            My Entries
          </button>
        </div>
      )}

      {isParticipant && isOpen && event.format === 'Workshop' && (
        <div className="card">
          <h2>Workshop entry</h2>
          <p>Workshops are entered individually and each entry occupies one place.</p>
          {event.myStatus ? (
            <>
              <p>
                Your status is <strong>{statusLabel(event.myStatus)}</strong>
                {event.myQueuePosition ? ' at queue position ' + event.myQueuePosition : ''}.
              </p>
              <div className="actions">
                <button className="button-secondary" onClick={() => go('/my-entries')}>
                  My Entries
                </button>
                <button
                  className="button-danger"
                  disabled={busy}
                  onClick={() => act(
                    () => api('/api/my/entries/' + event.myEntryId + '/withdraw', {
                      method: 'POST',
                      body: JSON.stringify({}),
                    }),
                    'Entry withdrawn.'
                  )}
                >
                  Withdraw Entry
                </button>
              </div>
            </>
          ) : (
            <button
              disabled={busy}
              onClick={() => act(
                () => api('/api/events/' + event.code + '/entries', {
                  method: 'POST',
                  body: JSON.stringify({}),
                }),
                (result) =>
                  'Your entry is ' + statusLabel(result.entry.status) + '.'
              )}
            >
              {entryLabel}
            </button>
          )}
        </div>
      )}

      {isParticipant && isOpen && event.format === 'Competition' && (
        <div>
          <h2>Competition team</h2>
          <p className="muted">
            Competitions are entered as a team of 2–4 accepted members.
            Only the captain can invite members and submit the team entry.
          </p>
          {viewer?.team ? (
            <TeamCard
              team={viewer.team}
              user={user}
              onChange={reloadAll}
              submitLabel={entryLabel}
            />
          ) : (
            <form
              className="form"
              onSubmit={(formEvent) => {
                formEvent.preventDefault();
                act(
                  () => api('/api/teams', {
                    method: 'POST',
                    body: JSON.stringify({ eventCode: event.code, name: teamName }),
                  }).then((result) => {
                    setTeamName('');
                    return result;
                  }),
                  'Team formed. You are the captain — invite your members by email.'
                );
              }}
            >
              <label>
                Team name
                <input
                  required
                  value={teamName}
                  onChange={(e) => setTeamName(e.target.value)}
                  placeholder="e.g. Code Rangers"
                />
              </label>
              <button type="submit" disabled={busy}>Form Team</button>
              <p className="muted">
                Or accept an invitation from another captain in Invitations.
              </p>
              <button
                type="button"
                className="button-secondary"
                onClick={() => go('/invitations')}
              >
                View Invitations
              </button>
            </form>
          )}
        </div>
      )}

      <div className="actions">
        <button className="button-secondary" onClick={() => go('/events')}>
          Back to Events
        </button>
      </div>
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
  const [allowance, setAllowance] = useState(null);
  const [entryCount, setEntryCount] = useState(null);

  useEffect(() => {
    api('/api/my/entries')
      .then((data) => {
        setAllowance(data.allowance);
        setEntryCount(
          data.entries.filter(
            (entry) => entry.status === 'confirmed' || entry.status === 'waiting'
          ).length
        );
      })
      .catch(() => {});
  }, []);

  return (
    <section>
      <h1>Participant Dashboard</h1>
      <p className="muted">Current festival time: {formatDateTime(festival?.clock)}</p>
      <AllowanceStats allowance={allowance} />
      <div className="actions">
        <button onClick={() => go('/my-entries')}>
          My Entries{entryCount !== null ? ' (' + entryCount + ' active)' : ''}
        </button>
        <button className="button-secondary" onClick={() => go('/my-teams')}>My Teams</button>
        <button className="button-secondary" onClick={() => go('/invitations')}>Invitations</button>
        <button className="button-secondary" onClick={() => go('/notices')}>Notices</button>
      </div>
      <div className="card">
        <h2>Personal details</h2>
        <p>Name: {user.name}</p>
        <p>Email: {user.email}</p>
        <p>University: {user.university}</p>
        <p>Division: {user.division}</p>
      </div>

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


function TeamCard({ team, user, onChange, submitLabel }) {
  const [inviteEmail, setInviteEmail] = useState('');
  const [transferId, setTransferId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const isCaptain = user && team.captain && String(team.captain.id) === String(user.id);
  const isOpen = team.eventState === 'Open';
  const canManage = isOpen && !team.locked;

  async function act(action, successMessage) {
    setBusy(true);
    setMessage('');
    try {
      await action();
      setMessage(successMessage);
      if (onChange) await onChange();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card team-card">
      <div className="badge-row">
        <span className="code">{team.eventCode}</span>
        <Badge tone={stateTone(team.eventState)}>{team.eventState}</Badge>
        <Badge tone={stateTone(team.registrationStatus)}>
          {statusLabel(team.registrationStatus)}
          {team.queuePosition ? ' #' + team.queuePosition : ''}
        </Badge>
        {team.locked && <Badge tone="neutral">Roster locked</Badge>}
      </div>
      <h3>{team.name}</h3>
      <p className="muted">{team.eventTitle} · Registration closes {formatDateTime(team.closesAt)}</p>
      <p>Captain: <strong>{team.captain?.name}</strong> ({team.captain?.email})</p>
      <h4>Accepted roster ({team.roster.length} / 4)</h4>
      <ul className="roster">
        {team.roster.map((member) => (
          <li key={member.id}>
            <span>{member.name} <span className="muted">({member.email})</span></span>
            <span className="badge-row">
              {member.division && <Badge tone="blue">Division {member.division}</Badge>}
              {team.captain && String(member.id) === String(team.captain.id) && (
                <Badge tone="purple">Captain</Badge>
              )}
            </span>
          </li>
        ))}
      </ul>

      <h4>Outstanding invitations ({team.outstandingInvitations.length})</h4>
      {team.outstandingInvitations.length === 0 ? (
        <p className="muted">No outstanding invitations. An invitation reserves no place.</p>
      ) : (
        <ul className="roster">
          {team.outstandingInvitations.map((invitation) => (
            <li key={invitation.id}>
              <span>{invitation.recipient.name} <span className="muted">({invitation.recipient.email})</span></span>
              {isCaptain && (
                <button
                  className="button-small button-danger"
                  disabled={busy}
                  onClick={() => act(
                    () => api('/api/invitations/' + invitation.id + '/revoke', {
                      method: 'POST',
                      body: JSON.stringify({}),
                    }),
                    'Invitation revoked.'
                  )}
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {message && <p className="message">{message}</p>}

      {isCaptain && canManage && team.roster.length < 4 && (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            act(
              () => api('/api/teams/' + team.id + '/invite', {
                method: 'POST',
                body: JSON.stringify({ email: inviteEmail }),
              }).then(() => setInviteEmail('')),
              'Invitation sent.'
            );
          }}
        >
          <label>
            Invite participant by email
            <input
              required
              type="email"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="participant@example.com"
            />
          </label>
          <button type="submit" disabled={busy}>Invite</button>
        </form>
      )}

      {isCaptain && canManage && team.registrationStatus === 'Not entered' && (
        <div className="actions">
          <button
            disabled={busy || team.roster.length < 2}
            onClick={() => act(
              () => api('/api/teams/' + team.id + '/submit', {
                method: 'POST',
                body: JSON.stringify({}),
              }),
              'Team entry submitted.'
            )}
          >
            {submitLabel || 'Submit Team Entry'}
          </button>
          {team.roster.length < 2 && (
            <span className="muted">Invite at least one more accepted member (2–4 required).</span>
          )}
        </div>
      )}

      {isCaptain && canManage && team.roster.length > 1 && (
        <form
          className="inline-form"
          onSubmit={(event) => {
            event.preventDefault();
            act(
              () => api('/api/teams/' + team.id + '/transfer', {
                method: 'POST',
                body: JSON.stringify({ memberId: transferId }),
              }),
              'Team leadership transferred.'
            );
          }}
        >
          <label>
            Transfer leadership to
            <select required value={transferId} onChange={(e) => setTransferId(e.target.value)}>
              <option value="">Select a member</option>
              {team.roster
                .filter((member) => String(member.id) !== String(user.id))
                .map((member) => (
                  <option key={member.id} value={member.id}>{member.name}</option>
                ))}
            </select>
          </label>
          <button type="submit" disabled={busy}>Transfer</button>
        </form>
      )}

      {canManage && (
        <div className="actions">
          <button
            className="button-secondary"
            disabled={busy}
            onClick={() => act(
              () => api('/api/teams/' + team.id + '/leave', {
                method: 'POST',
                body: JSON.stringify({}),
              }),
              isCaptain && team.roster.length === 1 ? 'Team dissolved.' : 'You left the team.'
            )}
          >
            {isCaptain && team.roster.length === 1 ? 'Dissolve Team' : 'Leave Team'}
          </button>
          {isCaptain && team.roster.length > 1 && (
            <span className="muted">Transfer leadership before leaving.</span>
          )}
        </div>
      )}
      {!isOpen && <p className="muted">Membership changes are only allowed while registration is open.</p>}
    </article>
  );
}


function AllowanceStats({ allowance }) {
  if (!allowance) return null;
  return (
    <div className="stats">
      <div className="stat">
        <strong>{allowance.confirmed} / {allowance.limit}</strong>
        <span>Confirmed entries</span>
      </div>
      <div className="stat">
        <strong>{allowance.remaining}</strong>
        <span>Remaining allowance</span>
      </div>
    </div>
  );
}

function EntryCard({ entry, user, onChange }) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const isCaptain = user && String(entry.captain.id) === String(user.id);
  const canWithdraw =
    isCaptain &&
    (entry.status === 'confirmed' || entry.status === 'waiting') &&
    entry.eventState === 'Open';

  async function withdraw() {
    setBusy(true);
    setMessage('');
    try {
      await api('/api/my/entries/' + entry.id + '/withdraw', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessage('Entry withdrawn.');
      if (onChange) await onChange();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <article className="card">
      <div className="badge-row">
        <span className="code">{entry.eventCode}</span>
        <Badge tone={entry.format === 'Competition' ? 'purple' : 'blue'}>{entry.format}</Badge>
        <Badge tone={stateTone(entry.status)}>
          {statusLabel(entry.status)}
          {entry.queuePosition ? ' #' + entry.queuePosition : ''}
        </Badge>
        <Badge tone="blue">Division {entry.division}</Badge>
      </div>
      <h3>{entry.eventTitle}</h3>
      {entry.teamName && <p>Team: <strong>{entry.teamName}</strong></p>}
      <p className="muted">Entry ID: {entry.id}</p>
      <p>Captain: {entry.captain.name} ({entry.captain.email})</p>
      <h4>Roster</h4>
      <ul className="roster">
        {entry.roster.map((member) => (
          <li key={member.id}>
            <span>{member.name} <span className="muted">({member.email})</span></span>
            {member.division && <Badge tone="blue">Division {member.division}</Badge>}
          </li>
        ))}
      </ul>
      <p>Submitted: {formatDateTime(entry.submittedAt)}</p>
      {entry.confirmedAt && <p>Confirmed: {formatDateTime(entry.confirmedAt)}</p>}
      {entry.withdrawnAt && (
        <p>
          Withdrawn: {formatDateTime(entry.withdrawnAt)}
          {entry.withdrawalReason ? ' · Reason: ' + entry.withdrawalReason : ''}
        </p>
      )}
      {entry.expiredAt && <p>Waiting list expired: {formatDateTime(entry.expiredAt)}</p>}
      {entry.blockingMembers?.length > 0 && (
        <p className="message">
          Waiting because {entry.blockingMembers.map((m) => m.name).join(', ')}
          {' '}reached the confirmed-entry limit. This entry keeps its queue position.
        </p>
      )}
      {message && <p className="message">{message}</p>}
      <div className="actions">
        <button className="button-secondary" onClick={() => go('/events/' + entry.eventCode)}>
          View Event
        </button>
        {canWithdraw && (
          <button className="button-danger" disabled={busy} onClick={withdraw}>
            Withdraw Entry
          </button>
        )}
      </div>
    </article>
  );
}

function MyEntriesView({ user, festival }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    const result = await api('/api/my/entries');
    setData(result);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  return (
    <section>
      <h1>My Entries</h1>
      <p className="muted">Current festival time: {formatDateTime(festival?.clock)}</p>
      {error && <p className="message">{error}</p>}
      {!data && !error && <p>Loading...</p>}
      {data && (
        <>
          <AllowanceStats allowance={data.allowance} />
          <p className="muted">
            You may hold up to 4 confirmed entries across the festival.
            Waiting-list entries do not use your allowance.
          </p>
          {data.entries.length === 0 ? (
            <div className="empty">
              <p>You have no entries yet.</p>
              <button onClick={() => go('/events')}>Browse Events</button>
            </div>
          ) : (
            <div className="grid grid-wide">
              {data.entries.map((entry) => (
                <EntryCard key={entry.id} entry={entry} user={user} onChange={load} />
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

function MyTeamsView({ user, festival }) {
  const [teams, setTeams] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    const data = await api('/api/my/teams');
    setTeams(data.teams);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  return (
    <section>
      <h1>My Teams</h1>
      <p className="muted">Current festival time: {formatDateTime(festival?.clock)}</p>
      {error && <p className="message">{error}</p>}
      {!teams && !error && <p>Loading...</p>}
      {teams && teams.length === 0 && (
        <div className="empty">
          <p>You do not belong to any team yet. Open a competition to form one.</p>
          <button onClick={() => go('/events')}>Browse Events</button>
        </div>
      )}
      {teams && teams.length > 0 && (
        <div className="grid grid-wide">
          {teams.map((team) => (
            <TeamCard key={team.id} team={team} user={user} onChange={load} />
          ))}
        </div>
      )}
    </section>
  );
}

function InvitationsView({ festival, onNoticeChange }) {
  const [invitations, setInvitations] = useState(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [busyId, setBusyId] = useState('');

  async function load() {
    const data = await api('/api/my/invitations');
    setInvitations(data.invitations);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function act(invitation, action) {
    setBusyId(invitation.id);
    setMessage('');
    try {
      await api('/api/invitations/' + invitation.id + '/' + action, {
        method: 'POST',
        body: JSON.stringify({}),
      });
      setMessage(
        action === 'accept'
          ? 'Invitation accepted. You joined the team.'
          : action === 'decline'
            ? 'Invitation declined.'
            : 'Invitation revoked.'
      );
      await load();
      if (onNoticeChange) await onNoticeChange();
    } catch (err) {
      setMessage(err.message);
    } finally {
      setBusyId('');
    }
  }

  const pending = (invitations || []).filter((item) => item.status === 'pending');
  const history = (invitations || []).filter((item) => item.status !== 'pending');

  function invitationCard(invitation) {
    return (
      <article className="card" key={invitation.id}>
        <div className="badge-row">
          <span className="code">{invitation.eventCode}</span>
          <Badge tone={invitation.direction === 'received' ? 'blue' : 'purple'}>
            {statusLabel(invitation.direction)}
          </Badge>
          <Badge tone={stateTone(
            invitation.status === 'accepted' ? 'confirmed'
              : invitation.status === 'pending' ? 'waiting'
                : invitation.status
          )}>
            {statusLabel(invitation.status)}
          </Badge>
        </div>
        <h3>Team {invitation.teamName}</h3>
        <p>From: {invitation.sender.name} ({invitation.sender.email})</p>
        <p>To: {invitation.recipient.name} ({invitation.recipient.email})</p>
        <p>Invited: {formatDateTime(invitation.createdAt)}</p>
        {invitation.outcomeAt && <p>Outcome: {formatDateTime(invitation.outcomeAt)}</p>}
        {invitation.status === 'pending' && invitation.direction === 'received' && (
          <div className="actions">
            <button disabled={busyId === invitation.id} onClick={() => act(invitation, 'accept')}>
              Accept
            </button>
            <button
              className="button-secondary"
              disabled={busyId === invitation.id}
              onClick={() => act(invitation, 'decline')}
            >
              Decline
            </button>
          </div>
        )}
        {invitation.status === 'pending' && invitation.direction === 'sent' && (
          <div className="actions">
            <button
              className="button-danger"
              disabled={busyId === invitation.id}
              onClick={() => act(invitation, 'revoke')}
            >
              Revoke
            </button>
          </div>
        )}
      </article>
    );
  }

  return (
    <section>
      <h1>Invitations</h1>
      <p className="muted">Current festival time: {formatDateTime(festival?.clock)}</p>
      {error && <p className="message">{error}</p>}
      {message && <p className="message">{message}</p>}
      {!invitations && !error && <p>Loading...</p>}
      {invitations && (
        <>
          <h2>Outstanding invitations</h2>
          {pending.length === 0 ? (
            <p className="muted">No outstanding invitations. An invitation reserves no place.</p>
          ) : (
            <div className="grid">{pending.map(invitationCard)}</div>
          )}
          <h2>Invitation history</h2>
          {history.length === 0 ? (
            <p className="muted">No past invitations yet.</p>
          ) : (
            <div className="grid">{history.map(invitationCard)}</div>
          )}
        </>
      )}
    </section>
  );
}

function NoticesView({ festival, onNoticeChange }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  async function load() {
    const result = await api('/api/my/notices');
    setData(result);
  }

  useEffect(() => {
    load().catch((err) => setError(err.message));
  }, []);

  async function markRead(notice) {
    try {
      await api('/api/my/notices/' + notice.id + '/read', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await load();
      if (onNoticeChange) await onNoticeChange();
    } catch (err) {
      setError(err.message);
    }
  }

  async function markAllRead() {
    try {
      await api('/api/my/notices/read-all', {
        method: 'POST',
        body: JSON.stringify({}),
      });
      await load();
      if (onNoticeChange) await onNoticeChange();
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h1>Notices</h1>
      <p className="muted">Current festival time: {formatDateTime(festival?.clock)}</p>
      {error && <p className="message">{error}</p>}
      {!data && !error && <p>Loading...</p>}
      {data && (
        <>
          <div className="actions">
            <Badge tone={data.unreadCount ? 'amber' : 'green'}>
              {data.unreadCount} unread
            </Badge>
            {data.unreadCount > 0 && (
              <button className="button-secondary" onClick={markAllRead}>
                Mark all as read
              </button>
            )}
          </div>
          {data.notices.length === 0 ? (
            <div className="empty"><p>You have no notices yet.</p></div>
          ) : (
            <div className="notice-list">
              {data.notices.map((notice) => (
                <article
                  className={'card notice-card' + (notice.read ? '' : ' notice-unread')}
                  key={notice.id}
                >
                  <div className="badge-row">
                    {notice.eventCode && <span className="code">{notice.eventCode}</span>}
                    <Badge tone={notice.read ? 'neutral' : 'amber'}>
                      {notice.read ? 'Read' : 'Unread'}
                    </Badge>
                    <span className="muted">{formatDateTime(notice.createdAt)}</span>
                  </div>
                  <p>{notice.message}</p>
                  {!notice.read && (
                    <button
                      className="button-small button-secondary"
                      onClick={() => markRead(notice)}
                    >
                      Mark as read
                    </button>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}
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
  const [claimsCode, setClaimsCode] = useState('');
  const [claimsData, setClaimsData] = useState(null);
  const [withdrawReasons, setWithdrawReasons] = useState({});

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

  async function loadClaims(code) {
    const data = await api('/api/organizer/events/' + code + '/claims');
    setClaimsData(data);
    setClaimsCode(code);
  }

  async function toggleClaims(event) {
    try {
      if (claimsCode === event.code) {
        setClaimsCode('');
        setClaimsData(null);
      } else {
        await loadClaims(event.code);
      }
    } catch (err) {
      setMessage(err.message);
    }
  }

  async function withdrawClaim(claim) {
    const reason = (withdrawReasons[claim.id] || '').trim();
    if (!reason) {
      setMessage('Give a reason before withdrawing an entry as the event owner.');
      return;
    }
    try {
      await api('/api/organizer/entries/' + claim.id + '/withdraw', {
        method: 'POST',
        body: JSON.stringify({ reason }),
      });
      setMessage('Entry withdrawn and the waiting list has been settled.');
      await loadClaims(claimsCode);
      await loadOwn();
      await refreshPublic();
    } catch (err) {
      setMessage(err.message);
    }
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
            <div className="badge-row">
              <Badge tone={event.format === 'Competition' ? 'purple' : 'blue'}>{event.format}</Badge>
              <Badge tone={stateTone(event.published ? event.state : 'Draft')}>
                {event.published ? event.state : 'Draft'}
              </Badge>
            </div>
            <p>Fee: PKR {event.fee.toLocaleString()}</p>
            <p>Registration opens: {formatDateTime(event.opensAt)}</p>
            <p>Registration closes: {formatDateTime(event.closesAt)}</p>
            <CapacityBar event={event} />
            <div className="actions">
              <button onClick={() => edit(event)}>Edit</button>
              <button className="button-secondary" onClick={() => toggleClaims(event)}>
                {claimsCode === event.code ? 'Hide Claims' : 'View Claims'}
              </button>
              {event.published ? (
                <button onClick={() => changePublication(event, 'unpublish')}>Unpublish</button>
              ) : (
                <button onClick={() => changePublication(event, 'publish')}>Publish</button>
              )}
            </div>
          </article>
        ))}
      </div>

      {claimsData && claimsCode && (
        <div className="card claims-panel">
          <h2>Claims for {claimsData.event.code} — {claimsData.event.title}</h2>
          <div className="stats">
            <div className="stat"><strong>{claimsData.stats.capacity}</strong><span>Capacity</span></div>
            <div className="stat"><strong>{claimsData.stats.occupancy}</strong><span>Occupancy</span></div>
            <div className="stat"><strong>{claimsData.stats.vacancies}</strong><span>Vacancies</span></div>
            <div className="stat"><strong>{claimsData.stats.queueSize}</strong><span>Queue size</span></div>
          </div>
          {claimsData.claims.length === 0 ? (
            <p className="muted">No entries or claims for this event yet.</p>
          ) : (
            <div className="claim-list">
              {claimsData.claims.map((claim) => (
                <article className="claim" key={claim.id}>
                  <div className="badge-row">
                    <Badge tone={stateTone(claim.status)}>
                      {statusLabel(claim.status)}
                      {claim.queuePosition ? ' #' + claim.queuePosition : ''}
                    </Badge>
                    <Badge tone="blue">Division {claim.division}</Badge>
                    {claim.teamName && <Badge tone="purple">Team {claim.teamName}</Badge>}
                  </div>
                  <p className="muted">Entry ID: {claim.id}</p>
                  <p>Captain: {claim.captain.name} ({claim.captain.email})</p>
                  <ul className="roster">
                    {claim.roster.map((member) => (
                      <li key={member.id}>
                        <span>{member.name} <span className="muted">({member.email})</span></span>
                        {member.division && <Badge tone="blue">Division {member.division}</Badge>}
                      </li>
                    ))}
                  </ul>
                  <p>Submitted: {formatDateTime(claim.submittedAt)}</p>
                  {claim.confirmedAt && <p>Confirmed: {formatDateTime(claim.confirmedAt)}</p>}
                  {claim.blockingMembers?.length > 0 && (
                    <p className="message">
                      Blocked by: {claim.blockingMembers
                        .map((member) => member.name + ' (' + member.email + ')')
                        .join(', ')}
                      {' '}— reached the confirmed-entry limit.
                    </p>
                  )}
                  {(claim.status === 'confirmed' || claim.status === 'waiting') &&
                    claimsData.event.state === 'Open' && (
                      <div className="inline-form">
                        <label>
                          Withdrawal reason (required)
                          <input
                            value={withdrawReasons[claim.id] || ''}
                            onChange={(e) => setWithdrawReasons({
                              ...withdrawReasons,
                              [claim.id]: e.target.value,
                            })}
                            placeholder="Reason shown to the entrants"
                          />
                        </label>
                        <button
                          className="button-danger"
                          onClick={() => withdrawClaim(claim)}
                        >
                          Withdraw Entry
                        </button>
                      </div>
                    )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}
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
  const [unreadNotices, setUnreadNotices] = useState(0);

  async function loadPublic() {
    const data = await api('/api/events');
    setFestival(data.festival);
    setEvents(data.events);
  }

  async function loadUnreadNotices(currentUser) {
    const account = currentUser || user;
    if (!account || account.role !== 'participant') {
      setUnreadNotices(0);
      return;
    }
    try {
      const data = await api('/api/my/notices/unread-count');
      setUnreadNotices(data.unreadCount);
    } catch (error) {
      setUnreadNotices(0);
    }
  }

  useEffect(() => {
    const onHashChange = () => setRoute(getRoute());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!loading) {
      loadPublic().catch(() => {});
      loadUnreadNotices().catch(() => {});
    }
  }, [route]);

  useEffect(() => {
    async function start() {
      try {
        await loadPublic();
        if (localStorage.getItem('token')) {
          const data = await api('/api/auth/me');
          setUser(data.user);
          await loadUnreadNotices(data.user);
          await loadPublic();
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
    setUnreadNotices(0);
    go('/home');
  }
  function handleAuth(data) {
  localStorage.setItem('token', data.token);
  setUser(data.user);
  setMessage('');
  loadUnreadNotices(data.user);
  loadPublic().catch(() => {});
  if (data.user.role === 'participant') go('/participant-dashboard');
  else if (data.user.role === 'organizer') go('/organizer-dashboard');
  else if (data.user.role === 'admin') go('/admin-dashboard');
  else if (data.user.role === 'judge') go('/judge-dashboard');
  else go('/my-profile');
}

  return (
    <div className="app">
      <header className="topbar">
        <button className="brand" onClick={() => go('/home')}>
          University Technology Festival
        </button>
        <nav>
          <button className={route === '/home' ? 'nav-active' : ''} onClick={() => go('/home')}>Home</button>
          <button className={route.startsWith('/events') ? 'nav-active' : ''} onClick={() => go('/events')}>Events</button>
          <button className={route === '/program' ? 'nav-active' : ''} onClick={() => go('/program')}>Program</button>
          <button className={route.startsWith('/results') ? 'nav-active' : ''} onClick={() => go('/results')}>Results</button>
          {!user && <button onClick={() => go('/register')}>Register</button>}
          {!user && <button onClick={() => go('/sign-in')}>Sign In</button>}
          {user?.role === 'participant' && (
            <>
              <button onClick={() => go('/participant-dashboard')}>Participant Dashboard</button>
              <button onClick={() => go('/my-entries')}>My Entries</button>
              <button onClick={() => go('/my-teams')}>My Teams</button>
              <button onClick={() => go('/my-schedule-payments')}>Schedule & Payments</button>
              <button onClick={() => go('/invitations')}>Invitations</button>
              <button onClick={() => go('/notices')}>
                Notices{unreadNotices > 0 ? ' (' + unreadNotices + ')' : ''}
              </button>
            </>
          )}
          {user?.role === 'organizer' && (
            <>
              <button onClick={() => go('/organizer-dashboard')}>Organizer Dashboard</button>
              <button onClick={() => go('/manage-events')}>Manage Events</button>
              <button onClick={() => go('/organizer-final')}>Schedule & Attendance</button>
            </>
          )}
          {user?.role === 'admin' && (
            <>
              <button onClick={() => go('/admin-dashboard')}>Admin Dashboard</button>
              <button onClick={() => go('/users')}>Users</button>
              <button onClick={() => go('/admin-final')}>Venues & Payments</button>
            </>
          )}
          {user?.role === 'judge' && (
            <button onClick={() => go('/judge-dashboard')}>Judge Dashboard</button>
          )}
          {user && <button onClick={() => go('/my-profile')}>My Profile</button>}
          {user && <button onClick={signOut}>Sign Out</button>}
        </nav>
      </header>

      <main>
        {message && <p className="message">{message}</p>}
        {loading ? (
  <p>Loading...</p>
) : route === '/program' ? (
  <ProgramView />
) : route === '/results' || route.startsWith('/results/') ? (
  <ResultsView code={route.split('/')[2] || ''} events={events} />
) : route === '/my-schedule-payments' ? (
  user?.role === 'participant'
    ? <MySchedulePaymentsView user={user} />
    : <NoAccessView title="Schedule & Payments" />
) : route === '/judge-dashboard' ? (
  user?.role === 'judge'
    ? <JudgeView />
    : <NoAccessView title="Judge Dashboard" />
) : route === '/organizer-final' ? (
  user?.role === 'organizer'
    ? <OrganizerFinalView events={events} refreshPublic={loadPublic} />
    : <NoAccessView title="Schedule & Attendance" />
) : route === '/admin-final' ? (
  user?.role === 'admin'
    ? <AdminFinalView events={events} refreshPublic={loadPublic} />
    : <NoAccessView title="Venues & Payments" />
) : route === '/events' ? (
  <EventsView events={events} />
) : route.startsWith('/events/') ? (
  <EventDetailsView
    code={route.split('/')[2]}
    user={user}
    refreshPublic={loadPublic}
    onNoticeChange={() => loadUnreadNotices()}
  />
) : route === '/register' ? (
  <AuthView mode="register" onAuth={handleAuth} />
) : route === '/sign-in' ? (
  <AuthView mode="sign-in" onAuth={handleAuth} />
) : route === '/participant-dashboard' ? (
  user?.role === 'participant'
    ? <ParticipantDashboardView festival={festival} events={events} user={user} />
    : <NoAccessView title="Participant Dashboard" />
) : route === '/my-entries' ? (
  user?.role === 'participant'
    ? <MyEntriesView user={user} festival={festival} />
    : <NoAccessView title="My Entries" />
) : route === '/my-teams' ? (
  user?.role === 'participant'
    ? <MyTeamsView user={user} festival={festival} />
    : <NoAccessView title="My Teams" />
) : route === '/invitations' ? (
  user?.role === 'participant'
    ? <InvitationsView festival={festival} onNoticeChange={() => loadUnreadNotices()} />
    : <NoAccessView title="Invitations" />
) : route === '/notices' ? (
  user?.role === 'participant'
    ? <NoticesView festival={festival} onNoticeChange={() => loadUnreadNotices()} />
    : <NoAccessView title="Notices" />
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