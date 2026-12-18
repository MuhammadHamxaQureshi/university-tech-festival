# University Technology Festival (P23)

MERN application for a three-day university technology festival: public event
discovery, participant accounts, organizer event management, and an admin
festival clock (Pakistan time).

## Entries, teams and waiting list

- Workshops are entered individually; competitions are entered as named
  teams of 2–4 accepted members, invited by the captain by email.
- Each participant may hold at most 4 confirmed entries across the festival.
  Waiting-list entries do not use the allowance.
- Waiting order within an event: division C, then A, then B; earlier
  requests first within a division. Blocked entries (a member at the limit)
  keep their position and are skipped for promotion.
- After a withdrawal, a new entry request, or a clock advance, eligible
  waiting claims across open events are settled lowest-fee first, then by
  ascending event code.
- Participants get dated notices for entry decisions, promotions,
  withdrawals, waiting-list expiry and invitation outcomes, with persistent
  read/unread state.
- Organizers can inspect ordered claims, rosters and blocking members for
  their own events only.

All activity timestamps use the stored festival clock. Database connection
strings are supplied through environment variables and are never committed.

## Live application

https://university-tech-festival.vercel.app

## Test Accounts

| Role | Username / Email | Password |
| --- | --- | --- |
| Admin | ENTER_EMAIL | ENTER_PASSWORD |
| Organizer 1 | ENTER_EMAIL | ENTER_PASSWORD |
| Organizer 2 | ENTER_EMAIL | ENTER_PASSWORD |
| Judge | ENTER_EMAIL | ENTER_PASSWORD |
| Participant | ENTER_EMAIL | ENTER_PASSWORD |

## Development

- Client: `cd client && npm install && npm run build`
- Server tests: `cd server && npm test`
