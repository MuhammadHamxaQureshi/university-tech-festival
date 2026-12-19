import { useEffect, useState } from 'react';

// Final task views: program, schedule, payments, attendance, judges,
// results, appeals, cancellation, reports and audit.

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
  if (!response.ok) {
    const error = new Error(data.message || 'Something went wrong.');
    error.data = data;
    throw error;
  }
  return data;
}

function go(path) {
  window.location.hash = path;
}

function fmtDateTime(value) {
  if (!value) return '-';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', hour12: true,
  }).format(new Date(value)) + ' PKT';
}

function money(value) {
  return 'PKR ' + Number(value || 0).toLocaleString();
}

function requestId() {
  return 'req-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

function ScheduleLine({ schedule }) {
  if (!schedule) return <span className="badge badge-amber">Unscheduled</span>;
  return (
    <span>
      Day {schedule.festivalDay} ({schedule.dayDate}) {schedule.start}-{schedule.end}
      {' '}at {schedule.venueName} ({schedule.venueCode})
    </span>
  );
}

export function ProgramView() {
  const [data, setData] = useState(null);
  const [day, setDay] = useState('');
  const [venue, setVenue] = useState('');
  const [error, setError] = useState('');

  async function load(nextDay = day, nextVenue = venue) {
    try {
      const params = new URLSearchParams();
      if (nextDay) params.set('day', nextDay);
      if (nextVenue) params.set('venue', nextVenue);
      setData(await api('/api/program?' + params.toString()));
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load('', ''); }, []);

  if (!data) return <p>{error || 'Loading program...'}</p>;
  return (
    <section>
      <h1>Festival Program</h1>
      <p className="muted">
        Browse the three-day program by day and venue. Published events still
        awaiting allocation are shown as unscheduled and remain open for
        registration.
      </p>
      {error && <p className="message">{error}</p>}
      <div className="filters">
        <label>
          Day
          <select value={day} onChange={(event) => { setDay(event.target.value); load(event.target.value, venue); }}>
            <option value="">All days</option>
            {data.days.map((item) => (
              <option key={item.day} value={item.day}>Day {item.day} - {item.date}</option>
            ))}
          </select>
        </label>
        <label>
          Venue
          <select value={venue} onChange={(event) => { setVenue(event.target.value); load(day, event.target.value); }}>
            <option value="">All venues</option>
            {data.venues.map((item) => (
              <option key={item.code} value={item.code}>{item.name} ({item.code})</option>
            ))}
          </select>
        </label>
      </div>
      <div className="grid">
        {data.events.map((event) => (
          <article className="card" key={event.code}>
            <div className="card-body">
              <div className="badge-row">
                <span className="code">{event.code}</span>
                <span className="badge badge-purple">{event.format}</span>
                <span className={'badge ' + (event.cancelled ? 'badge-red' : 'badge-green')}>
                  {event.state}
                </span>
                {!event.scheduled && !event.cancelled && (
                  <span className="badge badge-amber">Unscheduled</span>
                )}
              </div>
              <h3>{event.title}</h3>
              <p><ScheduleLine schedule={event.schedule} /></p>
              <p className="muted">
                {event.vacancies} places remaining of {event.capacity}
                {' '}- queue {event.queueSize} - fee {money(event.fee)}
              </p>
              {event.cancelled && (
                <p className="muted">
                  Cancelled {fmtDateTime(event.cancelledAt)}
                  {event.cancellationReason ? ': ' + event.cancellationReason : ''}
                </p>
              )}
              <div className="actions">
                <button onClick={() => go('/events/' + event.code)}>View Event</button>
                {event.format === 'Competition' && (
                  <button className="button-secondary" onClick={() => go('/results/' + event.code)}>
                    Results
                  </button>
                )}
              </div>
            </div>
          </article>
        ))}
      </div>
      {!data.events.length && <p className="empty">No events match this day and venue.</p>}
    </section>
  );
}

export function ResultsView({ code, events }) {
  const competitions = (events || []).filter((event) => event.format === 'Competition');
  const [selectedCode, setSelectedCode] = useState(code || '');
  const [version, setVersion] = useState('');
  const [results, setResults] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [appeal, setAppeal] = useState({ criterion: 'design', grounds: '' });

  async function load(nextCode = selectedCode, nextVersion = version) {
    if (!nextCode) return;
    try {
      const data = await api('/api/events/' + nextCode + '/results' +
        (nextVersion ? '?version=' + nextVersion : ''));
      setResults(data.results);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    const initial = code || (competitions[0] && competitions[0].code) || '';
    setSelectedCode(initial);
    if (initial) load(initial, '');
  }, [code]);

  async function submitAppeal(event) {
    event.preventDefault();
    try {
      const data = await api('/api/events/' + selectedCode + '/appeals', {
        method: 'POST',
        body: JSON.stringify({ ...appeal, clientRequestId: requestId() }),
      });
      setResults(data.results);
      setNotice('Appeal submitted. The administrator will rule on it.');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h1>Competition Results</h1>
      {error && <p className="message">{error}</p>}
      {notice && <p className="message">{notice}</p>}
      <div className="filters">
        <label>
          Competition
          <select value={selectedCode} onChange={(event) => {
            setSelectedCode(event.target.value); setVersion(''); load(event.target.value, '');
          }}>
            {competitions.map((event) => (
              <option key={event.code} value={event.code}>{event.code} - {event.title}</option>
            ))}
          </select>
        </label>
        {results && results.versions.length > 0 && (
          <label>
            Publication version
            <select value={version || results.selectedVersion} onChange={(event) => {
              setVersion(event.target.value); load(selectedCode, event.target.value);
            }}>
              {results.versions.map((item) => (
                <option key={item.version} value={item.version}>
                  Version {item.version} - {fmtDateTime(item.publishedAt)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {!results ? <p>Loading results...</p> : !results.ranking.length ? (
        <p className="empty">Results for {results.eventCode} have not been published yet.</p>
      ) : (
        <div className="card"><div className="card-body">
          <h3>{results.eventCode} - {results.eventTitle} (version {results.selectedVersion})</h3>
          <ol className="ranking">
            {results.ranking.map((row) => (
              <li key={row.entryId}>
                <strong>#{row.rank} {row.teamName}</strong> - {Number(row.displayedTotal).toFixed(2)}
                {row.displayedAverages && (
                  <span className="muted">
                    {' '}(Design {Number(row.displayedAverages.design).toFixed(2)},
                    Execution {Number(row.displayedAverages.execution).toFixed(2)},
                    Impact {Number(row.displayedAverages.impact).toFixed(2)})
                  </span>
                )}
              </li>
            ))}
          </ol>
          {results.appealWindowEnds && (
            <p className="muted">
              Appeal window {results.appealWindowOpen ? 'open until' : 'closed at'}{' '}
              {fmtDateTime(results.appealWindowEnds)}.
            </p>
          )}
        </div></div>
      )}
      {results && results.myTeam && (
        <div className="card"><div className="card-body">
          <h3>Your team: {results.myTeam.teamName}</h3>
          {results.myTeam.exclusionReason && <p>{results.myTeam.exclusionReason} No rank is awarded.</p>}
          {results.myTeam.rank && (
            <p>Rank {results.myTeam.rank}, score {Number(results.myTeam.displayedTotal).toFixed(2)}.</p>
          )}
          {results.myTeam.appeal ? (
            <p className="muted">
              Appeal on {results.myTeam.appeal.criterion}: {results.myTeam.appeal.status}
              {results.myTeam.appeal.rulingReason
                ? ' - ' + results.myTeam.appeal.rulingReason : ''}
            </p>
          ) : results.myTeam.isCaptain && results.myTeam.rank && results.appealWindowOpen && (
            <form className="form" onSubmit={submitAppeal}>
              <h4>Challenge one criterion</h4>
              <label>
                Criterion
                <select value={appeal.criterion} onChange={(event) =>
                  setAppeal({ ...appeal, criterion: event.target.value })}>
                  <option value="design">Design</option>
                  <option value="execution">Execution</option>
                  <option value="impact">Impact</option>
                </select>
              </label>
              <label>
                Written grounds
                <textarea required value={appeal.grounds} onChange={(event) =>
                  setAppeal({ ...appeal, grounds: event.target.value })} />
              </label>
              <button type="submit">Submit Appeal</button>
            </form>
          )}
        </div></div>
      )}
    </section>
  );
}

export function MySchedulePaymentsView({ user }) {
  const [schedule, setSchedule] = useState(null);
  const [statements, setStatements] = useState([]);
  const [references, setReferences] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const [scheduleData, statementData] = await Promise.all([
        api('/api/my/schedule'),
        api('/api/my/statements'),
      ]);
      setSchedule(scheduleData);
      setStatements(statementData.statements);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function pay(statement) {
    try {
      await api('/api/my/entries/' + statement.entry.id + '/payments', {
        method: 'POST',
        body: JSON.stringify({
          reference: references[statement.entry.id] || '',
          amount: statement.invoice.balance,
          clientRequestId: requestId(),
        }),
      });
      setNotice('Payment submitted for verification.');
      setError('');
      await load();
    } catch (err) {
      setError(err.message);
    }
  }

  if (!schedule) return <p>{error || 'Loading your schedule...'}</p>;
  return (
    <section>
      <h1>My Schedule & Payments</h1>
      {error && <p className="message">{error}</p>}
      {notice && <p className="message">{notice}</p>}
      <h2>Confirmed sessions</h2>
      {schedule.confirmedSessions.length ? (
        <div className="grid">
          {schedule.confirmedSessions.map((row) => (
            <article className="card" key={row.entryId}><div className="card-body">
              <span className="code">{row.eventCode}</span>
              <h3>{row.eventTitle}</h3>
              <p><ScheduleLine schedule={row.schedule} /></p>
              {row.teamName && <p className="muted">Team {row.teamName}</p>}
            </div></article>
          ))}
        </div>
      ) : <p className="empty">No scheduled confirmed sessions yet.</p>}
      <h2>Unscheduled commitments</h2>
      {schedule.unscheduled.length ? schedule.unscheduled.map((row) => (
        <p key={row.entryId}>{row.eventCode} - {row.eventTitle} <ScheduleLine schedule={null} /></p>
      )) : <p className="empty">None.</p>}
      <h2>Waiting entries</h2>
      {schedule.waiting.length ? schedule.waiting.map((row) => (
        <p key={row.entryId}>{row.eventCode} - {row.eventTitle} (waiting)</p>
      )) : <p className="empty">None.</p>}

      <h2>My statements</h2>
      <div className="grid grid-wide">
        {statements.map((statement) => {
          const invoice = statement.invoice;
          const isPayer = String(statement.captain.id) === String(user.id);
          const pending = statement.payments.some((payment) => payment.status === 'pending');
          return (
            <article className="card" key={statement.entry.id}><div className="card-body">
              <div className="badge-row">
                <span className="code">{statement.eventCode}</span>
                <span className="badge badge-neutral">{statement.status}</span>
                {invoice.settled && <span className="badge badge-green">Settled</span>}
              </div>
              <h3>{statement.eventTitle}{statement.teamName ? ' - ' + statement.teamName : ''}</h3>
              <p className="muted">Entry {statement.entry.id}</p>
              <ul className="statement">
                <li>Original fee: {money(invoice.originalFee)}</li>
                <li>Discount: {money(invoice.discount)}</li>
                <li>Charge: {money(invoice.charge)}</li>
                <li>Verified: {money(invoice.verifiedAmount)}</li>
                <li>Balance: {money(invoice.balance)}{invoice.balanceVoided ? ' (voided)' : ''}</li>
                <li>Refund entitlement: {money(invoice.refundEntitlement)}</li>
                <li>Refunds paid: {money(invoice.refundedAmount)}</li>
                <li>Refund still due: {money(invoice.refundStillDue)}</li>
              </ul>
              {statement.payments.map((payment) => (
                <p className="muted" key={payment.id}>
                  Reference {payment.reference}: {money(payment.amount)} - {payment.status}
                  {payment.rejectionReason ? ' (' + payment.rejectionReason + ')' : ''}
                </p>
              ))}
              {statement.refunds.map((refund) => (
                <p className="muted" key={refund.id}>
                  Refund {refund.transactionId}: {money(refund.amount)}
                </p>
              ))}
              {isPayer && statement.status === 'confirmed' && !invoice.settled && !pending && (
                <div className="inline-form">
                  <input
                    placeholder="Payment reference"
                    value={references[statement.entry.id] || ''}
                    onChange={(event) => setReferences({
                      ...references, [statement.entry.id]: event.target.value,
                    })}
                  />
                  <button onClick={() => pay(statement)}>
                    Pay {money(invoice.balance)}
                  </button>
                </div>
              )}
              {pending && <p className="muted">A payment submission is awaiting verification.</p>}
            </div></article>
          );
        })}
      </div>
      {!statements.length && <p className="empty">No confirmed entries yet, so no invoices.</p>}
    </section>
  );
}

export function JudgeView() {
  const [competitions, setCompetitions] = useState(null);
  const [scores, setScores] = useState({});
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const data = await api('/api/judge/competitions');
      setCompetitions(data.competitions);
      const initial = {};
      for (const competition of data.competitions) {
        for (const team of competition.teams) {
          const latest = team.mySubmissions[team.mySubmissions.length - 1];
          initial[team.entryId] = team.draft || (latest ? {
            design: latest.design, execution: latest.execution, impact: latest.impact,
          } : { design: '', execution: '', impact: '' });
        }
      }
      setScores(initial);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function save(competition, team, submit) {
    try {
      const data = await api('/api/judge/events/' + competition.eventCode + '/evaluations', {
        method: 'POST',
        body: JSON.stringify({
          entryId: team.entryId, submit,
          design: scores[team.entryId]?.design === '' ? null : Number(scores[team.entryId]?.design),
          execution: scores[team.entryId]?.execution === '' ? null : Number(scores[team.entryId]?.execution),
          impact: scores[team.entryId]?.impact === '' ? null : Number(scores[team.entryId]?.impact),
          clientRequestId: requestId(),
        }),
      });
      setCompetitions(data.competitions);
      setNotice(submit ? 'Evaluation submitted.' : 'Private draft saved.');
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  if (!competitions) return <p>{error || 'Loading assigned competitions...'}</p>;
  return (
    <section>
      <h1>Judge Dashboard</h1>
      <p className="muted">Only your assigned competitions, eligible teams and your own evaluation progress are shown.</p>
      {error && <p className="message">{error}</p>}
      {notice && <p className="message">{notice}</p>}
      {!competitions.length && <p className="empty">No competitions are assigned to you yet.</p>}
      {competitions.map((competition) => (
        <div className="card" key={competition.eventCode}><div className="card-body">
          <h3>{competition.eventCode} - {competition.eventTitle}</h3>
          <p><ScheduleLine schedule={competition.schedule} /></p>
          <p className="muted">
            Attendance: {competition.attendanceState}. Progress:{' '}
            {competition.progress.submitted} of {competition.progress.eligibleTeams} eligible teams scored.
            {competition.resultsPublished ? ' Results published; scores are locked.' : ''}
          </p>
          {competition.attendanceState !== 'final' && (
            <p className="empty">Teams appear here after attendance is final.</p>
          )}
          {competition.teams.map((team) => (
            <div className="claim" key={team.entryId}>
              <strong>{team.teamName}</strong>{' '}
              {team.eligible
                ? <span className="badge badge-green">Eligible</span>
                : <span className="badge badge-red">Excluded</span>}
              <span className="muted"> {team.presentCount}/{team.rosterSize} present, {team.required} required.</span>
              {!team.eligible && <p className="muted">{team.reason}</p>}
              {team.mySubmissions.map((submission) => (
                <p className="muted" key={submission.version}>
                  Submitted v{submission.version}: Design {submission.design},
                  Execution {submission.execution}, Impact {submission.impact} -{' '}
                  {fmtDateTime(submission.savedAt)}
                </p>
              ))}
              {team.eligible && !competition.resultsPublished && (
                <div className="inline-form">
                  {['design', 'execution', 'impact'].map((criterion) => (
                    <label key={criterion}>
                      {criterion[0].toUpperCase() + criterion.slice(1)}
                      <input
                        type="number" min="0" max="100" step="1"
                        value={scores[team.entryId]?.[criterion] ?? ''}
                        onChange={(event) => setScores({
                          ...scores,
                          [team.entryId]: {
                            ...scores[team.entryId], [criterion]: event.target.value,
                          },
                        })}
                      />
                    </label>
                  ))}
                  <button className="button-secondary" onClick={() => save(competition, team, false)}>
                    Save Draft
                  </button>
                  <button onClick={() => save(competition, team, true)}>
                    Submit Scores
                  </button>
                </div>
              )}
            </div>
          ))}
        </div></div>
      ))}
    </section>
  );
}

const TIME_OPTIONS = [];
for (let min = 540; min <= 1080; min += 30) {
  TIME_OPTIONS.push({
    value: min,
    label: String(Math.floor(min / 60)).padStart(2, '0') + ':' +
      String(min % 60).padStart(2, '0'),
  });
}

export function OrganizerFinalView({ refreshPublic }) {
  const [ownEvents, setOwnEvents] = useState([]);
  const [code, setCode] = useState('');
  const [allocation, setAllocation] = useState(null);
  const [form, setForm] = useState({ venueCode: '', festivalDay: 1, startMin: 540, endMin: 600 });
  const [judgeIds, setJudgeIds] = useState([]);
  const [sheet, setSheet] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [conflicts, setConflicts] = useState([]);

  async function loadAll(nextCode) {
    if (!nextCode) return;
    try {
      const [allocationData, sheetData] = await Promise.all([
        api('/api/organizer/events/' + nextCode + '/allocation'),
        api('/api/organizer/events/' + nextCode + '/attendance'),
      ]);
      setAllocation(allocationData);
      setSheet(sheetData.sheet);
      setJudgeIds(allocationData.judges.map((judge) => judge.id));
      if (allocationData.schedule) {
        setForm({
          venueCode: allocationData.schedule.venueCode,
          festivalDay: allocationData.schedule.festivalDay,
          startMin: allocationData.schedule.startMin,
          endMin: allocationData.schedule.endMin,
        });
      } else if (allocationData.venues.length) {
        setForm((current) => ({ ...current, venueCode: allocationData.venues[0].code }));
      }
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => {
    api('/api/organizer/events').then((data) => {
      setOwnEvents(data.events);
      const first = data.events.find((event) => event.published) || data.events[0];
      if (first) {
        setCode(first.code);
        loadAll(first.code);
      }
    }).catch((err) => setError(err.message));
  }, []);

  async function act(path, body, success) {
    try {
      const data = await api(path, {
        method: 'POST',
        body: JSON.stringify({ ...body, clientRequestId: requestId() }),
      });
      setNotice(success);
      setError('');
      setConflicts([]);
      await loadAll(code);
      if (refreshPublic) await refreshPublic();
      return data;
    } catch (err) {
      setError(err.message);
      setConflicts(err.data && err.data.conflicts ? err.data.conflicts : []);
      if (err.data && err.data.current) await loadAll(code);
      return null;
    }
  }

  const selected = ownEvents.find((event) => event.code === code);
  return (
    <section>
      <h1>Schedule, Attendance & Results</h1>
      {error && <p className="message">{error}</p>}
      {notice && <p className="message">{notice}</p>}
      {conflicts.length > 0 && (
        <div className="card"><div className="card-body">
          <h3>Affected records</h3>
          <ul>{conflicts.map((conflict, index) => (
            <li key={index}>{conflict.detail}</li>
          ))}</ul>
          <p className="muted">The original program is unchanged.</p>
        </div></div>
      )}
      <div className="filters">
        <label>
          Your event
          <select value={code} onChange={(event) => { setCode(event.target.value); loadAll(event.target.value); }}>
            {ownEvents.map((event) => (
              <option key={event.code} value={event.code}>
                {event.code} - {event.title} ({event.format})
              </option>
            ))}
          </select>
        </label>
      </div>
      {allocation && (
        <>
          <div className="card"><div className="card-body">
            <h3>Venue & session</h3>
            <p>Current: <ScheduleLine schedule={allocation.schedule} />
              {allocation.schedule ? ' (version ' + allocation.schedule.version + ')' : ''}</p>
            <div className="inline-form">
              <label>Venue
                <select value={form.venueCode} onChange={(event) =>
                  setForm({ ...form, venueCode: event.target.value })}>
                  {allocation.venues.map((venue) => (
                    <option key={venue.code} value={venue.code}>
                      {venue.name} ({venue.code}, {venue.seats} seats)
                    </option>
                  ))}
                </select>
              </label>
              <label>Day
                <select value={form.festivalDay} onChange={(event) =>
                  setForm({ ...form, festivalDay: Number(event.target.value) })}>
                  {allocation.days.map((day) => (
                    <option key={day.day} value={day.day}>Day {day.day} - {day.date}</option>
                  ))}
                </select>
              </label>
              <label>Start
                <select value={form.startMin} onChange={(event) =>
                  setForm({ ...form, startMin: Number(event.target.value) })}>
                  {TIME_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label>End
                <select value={form.endMin} onChange={(event) =>
                  setForm({ ...form, endMin: Number(event.target.value) })}>
                  {TIME_OPTIONS.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <button onClick={() => act(
                '/api/organizer/events/' + code + '/allocation',
                {
                  ...form,
                  expectedVersion: allocation.schedule ? allocation.schedule.version : 0,
                },
                allocation.schedule ? 'Session moved.' : 'Session allocated.'
              )}>
                {allocation.schedule ? 'Move Session' : 'Allocate Session'}
              </button>
            </div>
            {!allocation.venues.length && (
              <p className="muted">No venues exist yet. Ask the administrator to add venues.</p>
            )}
          </div></div>

          {selected && selected.format === 'Competition' && (
            <div className="card"><div className="card-body">
              <h3>Judges (exactly three)</h3>
              <p className="muted">
                Current: {allocation.judges.length
                  ? allocation.judges.map((judge) => judge.name).join(', ')
                  : 'none assigned'}
              </p>
              <div className="inline-form">
                {[0, 1, 2].map((index) => (
                  <label key={index}>Judge {index + 1}
                    <select value={judgeIds[index] || ''} onChange={(event) => {
                      const next = [...judgeIds];
                      next[index] = event.target.value;
                      setJudgeIds(next);
                    }}>
                      <option value="">Select judge</option>
                      {allocation.judgeCandidates.map((judge) => (
                        <option key={judge.id} value={judge.id}>
                          {judge.name} ({judge.email})
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                <button onClick={() => act(
                  '/api/organizer/events/' + code + '/judges',
                  { judgeIds: judgeIds.filter(Boolean) },
                  'Judges assigned.'
                )}>Assign Judges</button>
              </div>
              <div className="actions">
                <button onClick={() => act(
                  '/api/organizer/events/' + code + '/results/publish', {},
                  'Results published.'
                )}>Publish Results</button>
                <button className="button-secondary" onClick={() => go('/results/' + code)}>
                  View Results
                </button>
              </div>
            </div></div>
          )}

          <div className="card"><div className="card-body">
            <h3>Attendance ({sheet ? sheet.attendanceState : '-'})</h3>
            <div className="actions">
              <button onClick={() => act(
                '/api/organizer/events/' + code + '/attendance/open', {},
                'Attendance opened; venue, session and roster are fixed.'
              )}>Open Attendance</button>
              <button className="button-secondary" onClick={() => act(
                '/api/organizer/events/' + code + '/attendance/finalize', {},
                'Attendance is final.'
              )}>Finalize Attendance</button>
            </div>
            {sheet && sheet.records.map((record) => (
              <div className="claim" key={record.id}>
                <strong>{record.name}</strong>
                {record.isCaptain ? ' (captain)' : ''}
                {record.teamName ? ' - ' + record.teamName : ''}
                {' '}<span className="badge badge-neutral">{record.decision}</span>
                {!record.entrySettled && <span className="muted"> entry not fully settled</span>}
                {sheet.attendanceState === 'open' && (
                  <span className="actions">
                    <button className="button-small" onClick={() => act(
                      '/api/organizer/events/' + code + '/attendance/mark',
                      { recordId: record.id, decision: 'present' }, 'Marked present.'
                    )}>Present</button>
                    <button className="button-small button-secondary" onClick={() => act(
                      '/api/organizer/events/' + code + '/attendance/mark',
                      { recordId: record.id, decision: 'absent' }, 'Marked absent.'
                    )}>Absent</button>
                  </span>
                )}
              </div>
            ))}
            {sheet && !sheet.records.length && (
              <p className="empty">No attendance roster yet. Open attendance after registration closes.</p>
            )}
          </div></div>
        </>
      )}
    </section>
  );
}

export function AdminFinalView({ events, refreshPublic }) {
  const [venues, setVenues] = useState([]);
  const [venueForm, setVenueForm] = useState({ code: '', name: '', seats: '' });
  const [payments, setPayments] = useState([]);
  const [refundDue, setRefundDue] = useState([]);
  const [refundForms, setRefundForms] = useState({});
  const [report, setReport] = useState(null);
  const [reportFilter, setReportFilter] = useState({ organizer: '', event: '' });
  const [historyQuery, setHistoryQuery] = useState('');
  const [history, setHistory] = useState(null);
  const [appeals, setAppeals] = useState([]);
  const [appealForms, setAppealForms] = useState({});
  const [auditRows, setAuditRows] = useState([]);
  const [auditFilter, setAuditFilter] = useState({ event: '', action: '' });
  const [cancelCode, setCancelCode] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  async function load() {
    try {
      const [venueData, paymentData, reportData, appealData, auditData] =
        await Promise.all([
          api('/api/venues'),
          api('/api/admin/payments'),
          api('/api/admin/reports'),
          api('/api/admin/appeals'),
          api('/api/admin/audit'),
        ]);
      setVenues(venueData.venues);
      setPayments(paymentData.payments);
      setRefundDue(paymentData.refundDue);
      setReport(reportData.report);
      setAppeals(appealData.appeals);
      setAuditRows(auditData.audit);
    } catch (err) {
      setError(err.message);
    }
  }

  useEffect(() => { load(); }, []);

  async function act(path, body, success) {
    try {
      const data = await api(path, {
        method: 'POST',
        body: JSON.stringify({ ...body, clientRequestId: requestId() }),
      });
      setNotice(success);
      setError('');
      await load();
      if (refreshPublic) await refreshPublic();
      return data;
    } catch (err) {
      setError(err.message);
      return null;
    }
  }

  async function loadReport() {
    try {
      const params = new URLSearchParams();
      if (reportFilter.organizer) params.set('organizer', reportFilter.organizer);
      if (reportFilter.event) params.set('event', reportFilter.event);
      const data = await api('/api/admin/reports?' + params.toString());
      setReport(data.report);
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadAudit() {
    try {
      const params = new URLSearchParams();
      if (auditFilter.event) params.set('event', auditFilter.event);
      if (auditFilter.action) params.set('action', auditFilter.action);
      const data = await api('/api/admin/audit?' + params.toString());
      setAuditRows(data.audit);
    } catch (err) {
      setError(err.message);
    }
  }

  async function loadHistory() {
    try {
      const query = historyQuery.trim();
      const param = /^[0-9a-f]{24}$/i.test(query)
        ? 'entryId=' + encodeURIComponent(query)
        : 'reference=' + encodeURIComponent(query);
      const data = await api('/api/admin/entry-history?' + param);
      setHistory(data.statement);
      setError('');
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <section>
      <h1>Venues, Payments, Refunds & Audit</h1>
      {error && <p className="message">{error}</p>}
      {notice && <p className="message">{notice}</p>}

      <div className="card"><div className="card-body">
        <h3>Venues</h3>
        {venues.map((venue) => (
          <p key={venue.code}>{venue.code} - {venue.name}: {venue.seats} seats</p>
        ))}
        <div className="inline-form">
          <input placeholder="Code e.g. HALL-A" value={venueForm.code}
            onChange={(event) => setVenueForm({ ...venueForm, code: event.target.value })} />
          <input placeholder="Name" value={venueForm.name}
            onChange={(event) => setVenueForm({ ...venueForm, name: event.target.value })} />
          <input placeholder="Seats" type="number" min="1" value={venueForm.seats}
            onChange={(event) => setVenueForm({ ...venueForm, seats: event.target.value })} />
          <button onClick={() => act('/api/admin/venues',
            { ...venueForm, seats: Number(venueForm.seats) }, 'Venue saved.')}>
            Save Venue
          </button>
        </div>
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Payment submissions</h3>
        {!payments.length && <p className="empty">No payments submitted yet.</p>}
        {payments.map((payment) => (
          <div className="claim" key={payment.id}>
            <strong>{payment.eventCode}</strong> reference {payment.reference} -{' '}
            {money(payment.amount)} - {payment.status}
            {payment.teamName ? ' - team ' + payment.teamName : ''}
            <span className="muted"> entry {payment.entryId}</span>
            {payment.verifiedBeforeCancellation && (
              <span className="badge badge-blue">Verified before cancellation</span>
            )}
            {payment.pendingAtCancellation && (
              <span className="badge badge-amber">Pending at cancellation</span>
            )}
            {payment.rejectionReason && <span className="muted"> ({payment.rejectionReason})</span>}
            {payment.status === 'pending' && (
              <span className="actions">
                <button className="button-small" onClick={() => act(
                  '/api/admin/payments/' + payment.id + '/verify', {}, 'Payment verified.'
                )}>Verify</button>
                <button className="button-small button-danger" onClick={() => {
                  const reason = window.prompt('Reason for rejection');
                  if (reason) act('/api/admin/payments/' + payment.id + '/reject',
                    { reason }, 'Payment rejected.');
                }}>Reject</button>
              </span>
            )}
          </div>
        ))}
        <h3>Refunds still due</h3>
        {!refundDue.length && <p className="empty">No refunds outstanding.</p>}
        {refundDue.map((row) => (
          <div className="claim" key={row.entryId}>
            <strong>{row.eventCode}</strong> {row.teamName || row.captain} - due{' '}
            {money(row.refundStillDue)} of {money(row.refundEntitlement)}
            <div className="inline-form">
              <input placeholder="Transaction ID"
                value={refundForms[row.entryId]?.transactionId || ''}
                onChange={(event) => setRefundForms({
                  ...refundForms,
                  [row.entryId]: { ...refundForms[row.entryId], transactionId: event.target.value },
                })} />
              <input placeholder="Amount" type="number" min="1"
                value={refundForms[row.entryId]?.amount || ''}
                onChange={(event) => setRefundForms({
                  ...refundForms,
                  [row.entryId]: { ...refundForms[row.entryId], amount: event.target.value },
                })} />
              <button onClick={() => act(
                '/api/admin/entries/' + row.entryId + '/refunds',
                {
                  transactionId: refundForms[row.entryId]?.transactionId || '',
                  amount: Number(refundForms[row.entryId]?.amount || 0),
                },
                'Refund installment paid.'
              )}>Pay Installment</button>
            </div>
          </div>
        ))}
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Entry history by entry ID or payment reference</h3>
        <div className="inline-form">
          <input placeholder="Entry ID or reference" value={historyQuery}
            onChange={(event) => setHistoryQuery(event.target.value)} />
          <button onClick={loadHistory}>Retrieve</button>
        </div>
        {history && (
          <div>
            <p>{history.eventCode} - {history.eventTitle} - {history.status}</p>
            <p className="muted">
              Fee {money(history.invoice.originalFee)}, discount {money(history.invoice.discount)},
              charge {money(history.invoice.charge)}, verified {money(history.invoice.verifiedAmount)},
              balance {money(history.invoice.balance)}, refund due {money(history.invoice.refundStillDue)}.
            </p>
            {history.payments.map((payment) => (
              <p className="muted" key={payment.id}>
                {payment.reference}: {money(payment.amount)} {payment.status}
                {payment.verifiedBeforeCancellation ? ' (verified before cancellation)' : ''}
                {payment.pendingAtCancellation ? ' (pending at cancellation)' : ''}
              </p>
            ))}
          </div>
        )}
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Financial report</h3>
        <div className="inline-form">
          <select value={reportFilter.organizer} onChange={(event) =>
            setReportFilter({ ...reportFilter, organizer: event.target.value })}>
            <option value="">All organizers</option>
            {report && report.filters.organizers.map((organizer) => (
              <option key={organizer.id} value={organizer.id}>{organizer.name}</option>
            ))}
          </select>
          <select value={reportFilter.event} onChange={(event) =>
            setReportFilter({ ...reportFilter, event: event.target.value })}>
            <option value="">All events</option>
            {report && report.filters.events.map((event) => (
              <option key={event.code} value={event.code}>{event.code} - {event.title}</option>
            ))}
          </select>
          <button onClick={loadReport}>Filter Report</button>
        </div>
        {report && (
          <ul className="statement">
            <li>Entries: {report.entryCount} ({Object.entries(report.countsByStatus)
              .map(([status, count]) => status + ' ' + count).join(', ')})</li>
            <li>Verified receipts: {money(report.verifiedReceipts)}</li>
            <li>Refunds paid: {money(report.refundsPaid)}</li>
            <li>Refunds outstanding: {money(report.refundsOutstanding)}</li>
            <li>Net cash retained: {money(report.netCashRetained)}</li>
          </ul>
        )}
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Appeals</h3>
        {!appeals.length && <p className="empty">No appeals.</p>}
        {appeals.map((appeal) => (
          <div className="claim" key={appeal.id}>
            <strong>{appeal.eventCode}</strong> team {appeal.teamName} challenges{' '}
            {appeal.criterion} - {appeal.status}
            <p className="muted">
              Grounds: {appeal.grounds} (based on ranking version {appeal.baseVersion},
              current version {appeal.currentVersion})
            </p>
            {appeal.rulingReason && <p className="muted">Ruling: {appeal.rulingReason}</p>}
            {appeal.status === 'pending' && (
              <div className="inline-form">
                <input placeholder="Ruling reasons"
                  value={appealForms[appeal.id]?.reason || ''}
                  onChange={(event) => setAppealForms({
                    ...appealForms,
                    [appeal.id]: { ...appealForms[appeal.id], reason: event.target.value },
                  })} />
                <input placeholder="Certified score (accept only)" type="number" min="0" max="100"
                  value={appealForms[appeal.id]?.certifiedScore || ''}
                  onChange={(event) => setAppealForms({
                    ...appealForms,
                    [appeal.id]: { ...appealForms[appeal.id], certifiedScore: event.target.value },
                  })} />
                <button onClick={() => act('/api/admin/appeals/' + appeal.id + '/rule', {
                  accept: true,
                  reason: appealForms[appeal.id]?.reason || '',
                  certifiedScore: Number(appealForms[appeal.id]?.certifiedScore),
                  reviewedVersion: appeal.currentVersion,
                }, 'Appeal accepted; new ranking published.')}>Accept</button>
                <button className="button-danger" onClick={() => act(
                  '/api/admin/appeals/' + appeal.id + '/rule', {
                    accept: false,
                    reason: appealForms[appeal.id]?.reason || '',
                    reviewedVersion: appeal.currentVersion,
                  }, 'Appeal rejected; ranking intact.')}>Reject</button>
              </div>
            )}
          </div>
        ))}
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Cancel a published event</h3>
        <p className="muted">
          Cancellation is possible until attendance opens. It releases the venue,
          judges and active entries, makes verified payments fully refundable and
          cannot be undone.
        </p>
        <div className="inline-form">
          <select value={cancelCode} onChange={(event) => setCancelCode(event.target.value)}>
            <option value="">Select event</option>
            {(events || []).filter((event) => !event.cancelled).map((event) => (
              <option key={event.code} value={event.code}>{event.code} - {event.title}</option>
            ))}
          </select>
          <input placeholder="Reason" value={cancelReason}
            onChange={(event) => setCancelReason(event.target.value)} />
          <button className="button-danger" onClick={() => {
            if (cancelCode && window.confirm('Cancel ' + cancelCode + '? This cannot be undone.')) {
              act('/api/admin/events/' + cancelCode + '/cancel',
                { reason: cancelReason }, 'Event canceled.');
            }
          }}>Cancel Event</button>
        </div>
      </div></div>

      <div className="card"><div className="card-body">
        <h3>Audit trace</h3>
        <div className="inline-form">
          <input placeholder="Event code" value={auditFilter.event}
            onChange={(event) => setAuditFilter({ ...auditFilter, event: event.target.value })} />
          <input placeholder="Action e.g. payment-verified" value={auditFilter.action}
            onChange={(event) => setAuditFilter({ ...auditFilter, action: event.target.value })} />
          <button onClick={loadAudit}>Filter Audit</button>
        </div>
        {auditRows.map((row) => (
          <div className="claim" key={row.id}>
            <strong>{row.action}</strong> {row.eventCode} by {row.actor} -{' '}
            {fmtDateTime(row.festivalTime)}
            <p className="muted">
              Before: {JSON.stringify(row.before)} After: {JSON.stringify(row.after)}
            </p>
          </div>
        ))}
        {!auditRows.length && <p className="empty">No audit records match.</p>}
      </div></div>
    </section>
  );
}
