# API Operations

Base URL: `https://university-tech-festival.vercel.app/api`

All operations are JSON over HTTPS. Authenticated operations send
`Authorization: Bearer <token>` from sign-in. The server enforces
permissions and computes every outcome; all activity timestamps use the
stored festival clock (Pakistan time). Mutating final-task operations
accept an `Idempotency-Key` header or `clientRequestId` body field: an
identical retry returns the recorded outcome without repeating effects,
and reuse for a different operation is rejected.

## Authentication and profile
- `POST /auth/register` - register a participant (name, email, password, university, division).
- `POST /auth/sign-in` - sign in, returns token and user.
- `GET /auth/me` - current user.
- `PUT /profile` - update name and university.

## Festival and events
- `GET /health` - server status.
- `GET /festival` - festival title, first date and clock.
- `PUT /admin/festival` - admin configures festival.
- `POST /admin/clock` - admin advances the festival clock (processes closings and settlement).
- `GET /events` - published events with occupancy, vacancies, queue, schedule, cancellation and viewer status.
- `GET /events/:code` - one event with viewer allowance/team.
- `GET /organizer/events`, `POST /organizer/events`, `PUT /organizer/events/:code` - organizer event management.
- `POST /organizer/events/:code/publish` and `/unpublish` - publication changes.
- `GET /admin/users`, `POST /admin/users` - admin lists users and creates organizer/judge accounts.
- `GET /admin/events` - admin lists all events.

## Entries, teams, invitations, notices
- `POST /events/:code/entries` - workshop entry request.
- `GET /my/entries`, `GET /my/allowance` - participant entries (with invoice) and allowance.
- `POST /my/entries/:id/withdraw` - entrant/captain withdrawal (refund entitlement recorded).
- `POST /teams`, `GET /my/teams` - form and list teams.
- `POST /teams/:id/invite`, `/submit`, `/leave`, `/transfer` - team actions.
- `GET /my/invitations`, `POST /invitations/:id/accept|decline|revoke` - invitations.
- `GET /my/notices`, `GET /my/notices/unread-count`, `POST /my/notices/read-all`, `POST /my/notices/:id/read` - notices.
- `GET /organizer/events/:code/claims` - organizer claims inspection.
- `POST /organizer/entries/:id/withdraw` - organizer withdrawal with reason.

## Program, venues and scheduling
- `GET /program?day=&venue=` - public three-day program by day and venue, with remaining places and unscheduled/cancelled state.
- `GET /venues` - venue codes, names and seat counts.
- `POST /admin/venues` - admin creates/updates a venue (reductions must preserve allocations).
- `GET /organizer/events/:code/allocation` - current allocation, venues, days, judges and judge candidates.
- `POST /organizer/events/:code/allocation` - allocate or move a session (venue, day, start/end, expectedVersion; conflicts return affected records).
- `GET /my/schedule` - participant confirmed sessions in time order, waiting entries and unscheduled commitments separately.

## Invoices, payments, refunds and reports
- `GET /my/statements` - participant statements: fee, discount, charge, verified amount, balance, refund entitlement, installments and refund still due.
- `POST /my/entries/:id/payments` - entrant/captain submits simulated payment for the full balance with a unique reference.
- `GET /admin/payments` - admin payment submissions and refunds still due.
- `POST /admin/payments/:id/verify` - admin verifies a pending payment.
- `POST /admin/payments/:id/reject` - admin rejects with a recorded reason.
- `POST /admin/entries/:id/refunds` - admin pays a refund installment with a distinct transaction ID.
- `GET /admin/entry-history?entryId=` or `?reference=` - admin retrieves a statement by entry ID or payment reference.
- `GET /admin/reports?organizer=&event=` - entry counts by status, verified receipts, refunds paid/outstanding and net cash retained.

## Attendance and judges
- `POST /organizer/events/:code/attendance/open` - open attendance after registration closes (fixes venue, session, roster).
- `GET /organizer/events/:code/attendance` - attendance sheet with settlement state.
- `POST /organizer/events/:code/attendance/mark` - present/absent decision (present only for fully settled entries).
- `POST /organizer/events/:code/attendance/finalize` - finalize once every member has a decision.
- `POST /organizer/events/:code/judges` - organizer selects exactly three distinct judges.
- `GET /judge/competitions` - judge's assigned competitions, session details, eligible teams and personal progress.
- `POST /judge/events/:code/evaluations` - save a private draft (`submit:false`) or submit/revise Design, Execution and Impact scores (`submit:true`).

## Results and appeals
- `POST /organizer/events/:code/results/publish` - owner publishes the first immutable ranking.
- `GET /events/:code/results?version=` - public ranking by publication version; members also see criterion averages, rank, score, exclusion reason and appeal state.
- `POST /events/:code/appeals` - recorded captain challenges one criterion with written grounds within 18 festival hours of first publication.
- `GET /admin/appeals` - admin appeal list with base and current ranking versions.
- `POST /admin/appeals/:id/rule` - admin accepts (certified score, publishes a new ranking) or rejects, with reasons.

## Cancellation and audit
- `POST /admin/events/:code/cancel` - admin cancels a published event before attendance opens.
- `GET /admin/audit?event=&action=` - trace allocations, payments, cancellations, rulings and other actions with actor (or System), festival time and before/after values.
