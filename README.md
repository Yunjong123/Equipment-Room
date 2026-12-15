# Equipment Room

A full-stack equipment lending system for a small club. Members browse and reserve cameras, audio, and lighting gear; staff hand items over, confirm returns, track condition reports, and manage the inventory.

## Features

**Members**
- Catalog with search, category filter, and date-availability filter
- Equipment details with photos and already-booked dates
- Reservations of up to 7 days, within the next 90 days
- "My reservations" list and detail, cancellation before pickup
- Condition reports with photos for items the member has borrowed

**Staff**
- Staff desk dashboard: pickups today, items checked out, overdue loans, missed pickups, items in maintenance, open reports, usage per item
- Check out, return, and no-show actions; choosing "needs maintenance" on return creates a condition report automatically
- Add and edit equipment, upload catalog photos, resolve condition reports

## Tech stack

| Area | Tools |
|---|---|
| Front end | React 19, React Router, TanStack Query, Vite |
| Back end | Node.js, Express 5, TypeScript |
| Database | PostgreSQL (PGlite locally, so no database server is needed) |
| Validation | Zod (shared by server and client) |
| Images | sharp |
| Tests | Node test runner, Supertest, Playwright |

## Running locally

**Requirement:** Node.js 22.12 or later

```bash
npm install
npm run dev
```

Open **http://127.0.0.1:5173** (use `127.0.0.1`, not `localhost`; the server only accepts writes from its configured origin).

On first start the app creates a `.data` folder, runs the database migration, and loads demo data. No `.env` file is required; copy `.env.example` to `.env` to change settings.

### Demo accounts

All demo accounts use the password `DemoRoom2026!`.

| Email | Name | Role |
|---|---|---|
| jordan@example.com | Jordan Lee | Member |
| taylor@example.com | Taylor Morgan | Member |
| casey@example.com | Casey Brooks | Staff |

To try member and staff at the same time, sign in from a normal window and a private window. New member accounts can also be created on the sign-in page (password of 12+ characters).

To reset the data, stop the server, delete the `.data` folder, and run `npm run dev` again.

## Testing

```bash
npm run check
```

Runs type checking, unit tests, database tests, session tests, API tests, and the production build in order.

```bash
npx playwright install chromium   # first time only
npm run test:e2e
```

Browser tests that drive the real UI. They start their own servers, so stop `npm run dev` first. They use a separate data folder (`.data/e2e`).

| Suite | Tests | What it checks |
|---|---|---|
| Unit (`npm test`) | 80 | Date math, reservation and loan rules, password hashing, API client |
| Database (`test:db`) | 3 | Double bookings and double loans are rejected by the database itself |
| Session (`test:auth`) | 8 | Late network responses cannot overwrite a newer sign-in state |
| API (`test:api`) | 36 | Permissions, CSRF, concurrent reservations, photo validation |
| End-to-end (`test:e2e`) | 6 | Full reserve → checkout → return flow, access control, concurrent edits |

All 133 tests pass.

## How the project meets the course objectives

### 1. Architecture, SOLID, design patterns, separation of concerns
- **Layered structure.** `shared/domain.ts` holds pure business rules (no HTTP or database code), `server/services/` applies them inside transactions, `server/app.ts` handles HTTP only, and `web/` is the UI. The same rules and Zod schemas in `shared/` are used by both server and client.
- **Dependency inversion / adapter.** `server/db.ts` exposes one `Database` interface with two implementations (PGlite for local work, `pg` for a PostgreSQL server). The rest of the code does not know which one is running.
- **Single responsibility.** One service per area (bookings, equipment, issues, photos), and the UI talks to the server only through `web/src/api.ts`.
- **Incremental refactoring.** The project was built in seven steps (see below), each adding a layer on top of a stable schema.

### 2. Testing, debugging, error handling, evidence-based quality
- 133 automated tests across five levels, including tests for race conditions and stale data.
- Errors carry codes (for example `VERSION_CONFLICT`, `CSRF_INVALID`) so the UI can respond correctly; forms keep the user's input when a save fails.
- `npm run check` is a single quality gate (types, tests, build). The build reports bundle size; see "Known limitations".

### 3. Data, APIs, external services, async operations, dependencies
- REST API over PostgreSQL with migrations and transactions.
- Works with an external PostgreSQL service by setting `DATABASE_URL` (tested with Neon).
- Async safety: idempotent reservation requests (a retried request never creates a second booking), request cancellation, and protection against responses arriving after the user has switched accounts.
- Dependencies pinned in `package-lock.json`.

### 4. Professional practices: version control, documentation, security, privacy, accessibility
- **Version control:** step-by-step commit history on GitHub.
- **Security:** database-backed sessions, scrypt password hashing, CSRF tokens, origin checks, login rate limiting, Helmet headers. Sign-up cannot grant the staff role, and every permission is checked on the server.
- **Data integrity:** `(equipment, day)` primary key blocks double bookings even under concurrent requests; version numbers block overwriting someone else's edit (optimistic locking).
- **Privacy:** uploaded photos are decoded, resized, and re-encoded as WebP, which strips location and other metadata. Condition-report photos are visible only to the reporter and staff. The catalog shows booked dates without revealing who booked them.
- **Accessibility:** labeled form fields, skip link, visible focus outlines, `role="alert"`/`role="status"` messages, and a layout tested at a narrow mobile width.

## Design notes

- **Session expiry:** if a session expires while a form is open, a sign-in dialog appears and the draft is kept.
- **Concurrent edits:** the equipment editor remembers the version it was opened with. If another staff member saves first, the server returns 409, the form keeps its content, and "Reload latest" loads the new version.
- **Club time zone:** dates are calculated in the club's time zone, not UTC, so "today" is correct near midnight.

## Project structure

```
db/migrations/   Database schema
server/          Express API (auth, bookings, equipment, issues, photos)
shared/          Rules, types, and validation shared by server and client
web/             React front end
scripts/         Build, migration, seed, account creation, cleanup
tests/           unit, db, auth, api, and e2e tests
```

## Development steps

| Step | Work |
|---|---|
| 1 | Back-end API, database schema, authentication, reservation rules |
| 2 | Condition report API, photo upload, cleanup script |
| 3 | Server entry point, demo data, account creation tool, production build |
| 4 | React front end: sign-in, catalog, equipment details |
| 5 | Member screens: reservations, my reservations, condition reports |
| 6 | Staff screens: staff desk, add/edit equipment |
| 7 | Visual design refresh |

## Known limitations

- **Not deployed:** this submission runs locally. The app supports an external PostgreSQL database, but photos are saved to the server's disk, so a serverless host would need external file storage.
- **No CI pipeline:** tests run locally with `npm run check`; a GitHub Actions workflow would be the next step.
- **Large front-end bundle:** the build warns that the main script is over 500 kB; splitting code by page would reduce it.
- **Hard-coded default location:** the default pickup location in the equipment form should be a setting.
