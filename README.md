# Dorak (دورك): live barber queues

Web-Based Design course project, **Milestone 2: backend and advanced feature.**
Customers pick a barber, see the live wait, join the queue from their phone and follow their place in line. Shop owners manage each barber's queue from a dashboard. Customers leave verified reviews after a visit.

Milestone 1 was the React frontend on mock data. Milestone 2 replaces the mock with an **Express API and a PostgreSQL database**, real password hashing and sessions, and moves the fair-queue rules to the server as an automated, audited workflow (the Phase 4 feature).

**Team:**

| Name | Student ID | Milestone 2 responsibilities |
| --- | --- | --- |
| Ezz Mehrez | 900221023 | Customer side of the API (browse barbers, join, "I'm on my way", leave, reviews) and connecting the customer pages to it; the fair-queue rules engine and audit log (the Phase 4 feature); live wait time and priority fee on the server; Neon database and Vercel hosting; GitHub |
| Ahmed Kamal | 900222715 | Database design (tables, constraints, migrations and demo data); accounts and security (bcrypt passwords, session cookie, roles, SMS code checks, rate limits); shop owner dashboard API and connecting the dashboard to it; integration tests; README and API reference |

Milestone 1 responsibilities are in the Milestone 1 submission. Most of the Milestone 2 code was written with the help of Claude (AI) from our design and decisions; the report describes how AI was used and what each of us checked and changed.

We worked on the project together on Ezz's laptop, so the code was uploaded to GitHub from Ezz's account and those commits are under his name. Ahmed uploaded this README from his own account so that both of us appear on the repository. The table above shows how the work itself was divided.

**Live site:** https://dorak-barber.vercel.app (Vercel + Neon, free; see [Deployment](#deployment)).

> **What is real and what is not.** Accounts, passwords (bcrypt), sessions, queues, rules and reviews are real and stored in PostgreSQL. Shops, barbers and demo accounts are sample data loaded by `npm run db:seed`. **No SMS gateway is connected:** with `SMS_MODE=demo` the server returns the 6-digit sign-up code and the page shows it in a box labeled "Demo server". **No payments are taken:** the priority fee is calculated and shown only.

> **This is the `cloudflare` branch.** Hosting and database moved from Vercel + PostgreSQL to Cloudflare + SQLite: read [docs/cloudflare.md](docs/cloudflare.md) first. The sections on installing, the database and deployment below describe the old version on `main`.

## What changed after the course (December 2026)

The course version is in the history. The site is now being tried as a real product:

- **Arabic first**, English as a switch at the top of every page and on the login page (`src/i18n/`).
- **No login to look around or join.** Guests give a name and number; their turn is kept on that phone only, so typing someone's number never opens their account. Accounts are optional.
- **The barber's screen** (`/dashboard`): "Next" finishes one customer and seats the next, "New customer" adds a walk-in with one tap.
- **Shop QR code** (`/dashboard/qr`): a poster to print. It opens `/s/:shopId`, where people in the shop take a turn. Under it is `/shop/:shopId`, the link to share with people at home; WhatsApp and the others show the shop's name in its preview (`server/src/routes/preview.js`).
- **Undo:** for 10 seconds after Next, New customer or Not here, the barber can take it back (`POST /api/queue/undo`).
- Waits are marked as unreliable when the barber hasn't updated the line, and lines left open overnight are cleared.
- Who is in line is no longer shown to other customers.
- **The barber messages customers himself.** Next to each customer are WhatsApp and call buttons. WhatsApp opens with the message written for their place in line, in the language they joined in; he taps Send. Dorak marks who he messaged (it can't see whether he pressed Send). Free, no API.
- **Push back (أجّله)** moves a late customer down one place. Nobody is moved or removed automatically any more.
- **Opening hours** (`shared/hours.js`, Cairo time, may run past midnight) show next to each address. Closed shops can't be joined from home; people at the door can join up to 2 hours before opening and after closing.
- **Breaks:** the barber stops the clock, even mid-haircut. The break is added to everyone's wait and left out of the haircut's length.
- **The owner's area** (`/dashboard/manage`, `/dashboard/stats`) is locked with a PIN, since the shop's phone stays with the barbers. Hours, address, barbers, services, prices, photos, password; and numbers for the shop and each barber. Setting the PIN takes the shop password; five wrong tries lock it for 15 minutes; it closes itself when left.
- **Photos:** up to 6 for each barber, posted by the owner, shrunk in the browser (which also removes the location) and kept in the database.
- **The usual (زي كل مرة):** a returning customer can rejoin the same barber and service in one tap, on the same phone or account.
- **The made-up shops are listed** on the live site for now, for trying things out. `HIDE_SAMPLE_SHOPS=true` takes them off the public list; their logins, `/s/:shopId` and barbers' pages still open.
- **What Dorak is:** `/about` for customers and `/owners` for shop owners, each with a made-up line to try. The contact button (WhatsApp or Instagram) and price are set in `src/config.js`.
- **Installable:** the site can be added to a phone's home screen and opens like an app.
- **Archived, not deleted** (`FEATURES` in `shared/rules.js`, set to `true` to bring back; their tests still run): `priority` (pay to go ahead), `push` (free browser notifications, `server/src/services/push.js` and `public/sw.js`), `autoMoveBack` (no answer in time moves you back).

Some descriptions below are from the course version.

## Account types

The site opens on the list of barbers. Where you land after logging in depends on the account type:
- **Customer accounts** see the booking side only: Find a barber, My turn, Account.
- **Shop owner accounts** see only the dashboard for their own shop.

Anyone can sign up as a customer (mobile number + 6-digit SMS code). Owner accounts are created by Dorak when a shop joins, so they exist only in the seed data.

Fair-queue rules, enforced by the server:
- **On my way:** when you're 2nd in line, you must confirm within 10 minutes, or you move to the back of the line. Missing twice counts as a no-show.
- **Strikes:** 2 no-shows in 30 days pause walk-in joining for 7 days. Priority joining still works.
- **Priority cap:** at most 2 priority customers waiting per barber, so walk-ins aren't pushed back endlessly.
- **Leave free:** leaving the queue early never counts as a no-show.

## Demo accounts

**These passwords work on a developer's own computer only** (after `npm run db:seed`). The live site has private ones, because owners can now change their shop and post photos there. The two customer demo accounts are switched off on the live site.

| Mobile number | Password | Account type | Use it to show |
| --- | --- | --- | --- |
| `01000000011` | `SalonElOstaz123` | Shop owner | Dashboard for Salon El Ostaz, Nasr City (Hassan Fouad, Sherif Adel) |
| `01000000012` | `GentlemensCorner123` | Shop owner | Dashboard for Gentlemen's Corner, Maadi (Mido Saber, Ramy Lotfy) |
| `01000000013` | `KasrElShaar123` | Shop owner | Dashboard for Kasr El Shaar, Heliopolis (Am Sayed, Karim Hosny, Youssef Nader) |
| `01000000001` | `demo1234` | Customer | A regular customer with a finished visit to review (ticket #10) |
| `01000000002` | `demo1234` | Customer | A customer with 2 no-shows: walk-in joining is paused |

## How to test each scenario

Open the live site at https://dorak-barber.vercel.app and use the accounts above.

| Scenario | Where to look |
| --- | --- |
| Leave a verified review | Log in as customer `01000000001`, open **My turn**, select the finished visit and post a rating. It appears on **Youssef Nader**'s profile |
| Strikes: walk-in paused | Log in as customer `01000000002`. On any join form, walk-in is disabled; **Account** shows walk-in joining as paused |
| "Are you on your way?" rule | Create a new customer account, then join **Ramy Lotfy** (Gentlemen's Corner), whose queue is empty. You are asked to confirm right away |
| Priority full (2 of 2) | Open **Mido Saber** (Gentlemen's Corner): only walk-in can be chosen. Owner `01000000012` sees both priority customers on the dashboard |
| Empty queue / no wait | Open **Ramy Lotfy** or **Youssef Nader** (Kasr El Shaar) |
| Owner dashboard | Log in as any shop owner. Seat a customer, mark served or no-show, and see the **Recent activity** log |
| Owner sees only their own shop | Owner `01000000011` (Salon El Ostaz) sees only Hassan Fouad and Sherif Adel |
| Customers can't open the dashboard | Logged in as a customer, open `/dashboard`: you are sent back to the customer pages |

## Architecture

```
Browser (React + Vite)  --fetch, JSON, httpOnly cookie-->  Express API (server/)  --pg, parameterized SQL-->  PostgreSQL
        src/                                                     server/src/                                  netlify/database/migrations/
                          shared/  (validation, queue math, rule numbers: used by both sides)
```

- The pages call the same endpoints the Milestone 1 mock defined, so no page had to change its data calls. `src/api/api.js` now uses `fetch()`.
- `shared/` holds the validation rules and queue math. The form gives instant feedback with the same function the server uses to enforce it.
- In development, Vite forwards `/api` to the server (`vite.config.js`), so the cookie stays same-origin.

## Requirements

- Node.js 20 or newer (`node -v`)
- PostgreSQL 14 or newer, running locally or hosted (Netlify Database, Neon and Supabase all work)

## Install and run

```bash
# 1. Install
npm install
npm run server:install

# 2. Create two databases (one for the app, one for tests)
createdb dorak
createdb dorak_test

# 3. Configure the server
cp server/.env.example server/.env
#    edit server/.env: set DATABASE_URL, TEST_DATABASE_URL, and JWT_SECRET (openssl rand -hex 32)

# 4. Create the tables and load the demo data
npm run db:seed

# 5. Start the API (terminal 1) and the website (terminal 2)
npm run server:dev
npm run dev
```

Open http://localhost:5173. `npm run db:seed` drops Dorak's tables and re-applies the migrations in `netlify/database/migrations/` (tables, then demo data), so run it again any time to reset the demo.

| Command (from the project root) | What it does |
| --- | --- |
| `npm run dev` | Start the website (Vite) on port 5173 |
| `npm run server:dev` | Start the API on port 4000, restarting on file changes |
| `npm run db:seed` | Development: wipe and recreate the tables and demo data (from the migrations) |
| `npm run db:migrate --prefix server` | Apply only migrations not applied yet; never deletes (runs on every hosted start) |
| `npm run db:export-seed --prefix server` | Regenerate the demo-data migration after editing `server/db/seed.js` |
| `npm test` | Run the API integration tests (uses `TEST_DATABASE_URL`) |
| `npm run build` | Build the website into `dist/` |

### Environment variables (`server/.env`)

All settings live in environment variables; `server/.env.example` lists them with comments. Never commit `server/.env` (it is in `.gitignore`). The server refuses to start without `DATABASE_URL` and a `JWT_SECRET` of at least 32 characters.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection string |
| `TEST_DATABASE_URL` | Separate database for `npm test` (wiped by the tests) |
| `DATABASE_SSL` | `true` for hosted databases that need SSL |
| `JWT_SECRET` | Signs the session cookie |
| `SESSION_HOURS` | Session length (default one year) |
| `CORS_ORIGINS` | Frontend origins allowed to call the API with cookies, comma-separated |
| `COOKIE_SAMESITE` | `lax` (frontend proxies `/api`) or `none` (frontend on another site, HTTPS only) |
| `SMS_MODE` | `demo` shows the sign-up code on screen; `disabled` refuses sign-ups |
| `RULES_INTERVAL_MS` | How often the fair-queue rules run in the background (local server only) |
| `STATIC_DIR` | Folder of the built website to serve from the API server (`../dist` for a single-server host such as Render; not used on Vercel) |
| `DEMO_RESET_TOKEN` | Demo sites only: enables `POST /api/demo/reset` (see Deployment). Leave empty anywhere with real users |
| `PORT`, `NODE_ENV`, `LOG_LEVEL` | Usual server settings |

The frontend reads one optional variable, `VITE_API_URL`, used only when the website is hosted somewhere that can't route `/api` to the API.

## API

Full reference with request and response examples: **[docs/api.md](docs/api.md)**.

| Method and path | Who | Purpose |
| --- | --- | --- |
| `POST /api/auth/register` | Anyone | Sign-up step 1: details, sends code |
| `POST /api/auth/resend-code` | Anyone | New code (after 30 s) |
| `POST /api/auth/verify` | Anyone | Sign-up step 2: check code, create account, log in |
| `POST /api/auth/login`, `/logout` | Anyone | Session cookie |
| `GET /api/me` | Logged in | Account, strikes, tickets |
| `GET /api/shops`, `/api/barbers`, `/api/barber?id=` | Anyone | Browse with live waits |
| `POST /api/queue/join` | Customer | **Create** a ticket |
| `GET /api/ticket?id=` | Customer (own) | **Read** a live ticket with its history |
| `POST /api/queue/confirm`, `/leave` | Customer (own) | **Update**: on my way, leave |
| `GET /api/queue` | Owner (own shop) | Dashboard queues and recent activity |
| `POST /api/queue/update` | Owner (own shop) | **Update**: seat, served, no-show |
| `POST /api/reviews` | Customer (own served visit) | **Create** a review |
| `DELETE /api/reviews/:id` | Customer (own) | **Delete** a review |
| `GET /api/health` | Anyone | Database check for the host |
| `POST /api/demo/reset` | Holder of `DEMO_RESET_TOKEN` | Demo site only: reload the demo data |

## Database

PostgreSQL, eight tables, defined in [`netlify/database/migrations/20261204120000_create_tables.sql`](netlify/database/migrations/20261204120000_create_tables.sql). The demo data is the second migration, generated from `server/db/seed.js`. Netlify applies both on deploy; `npm run db:seed` applies the same files locally.

| Table | Holds | Key rules enforced by the database |
| --- | --- | --- |
| `shops` | Barbershops | |
| `users` | Customer and owner accounts | Unique phone, Egyptian mobile format, owners must have a shop and customers must not |
| `phone_verifications` | Sign-ups waiting for their code | Code stored as HMAC, one pending sign-up per number |
| `barbers` | Barbers, each in one shop | Foreign key to shop |
| `services` | Each barber's services, duration and price | Positive duration and price, unique name per barber |
| `queue_entries` | Tickets from joining to served / no-show / cancelled | Status and type lists; **one active ticket per customer** and **one customer in the chair per barber** (partial unique indexes); timestamps required for each status |
| `reviews` | Verified reviews | Rating 1 to 5, **one review per visit** |
| `queue_events` | Audit trail: every ticket change, by whom and why | Insert-only; actor is customer, owner or system |

Relationships: shop 1–n barbers 1–n services; barber 1–n queue entries n–1 user; queue entry 1–0..1 review; queue entry 1–n queue events.

## Security

- **Passwords** hashed with bcrypt (12 rounds). Login compares against a dummy hash when the number is unknown, so the response time doesn't reveal which numbers have accounts. Same error message for wrong number or password.
- **Sessions:** signed JWT (HS256, id only) in an `httpOnly` cookie, `Secure` in production, `SameSite` configurable. The user is reloaded from the database on every request.
- **Authorization** on the server for every protected route: role checks (customer / owner), and ownership checks inside the SQL (`WHERE user_id = $2`, `WHERE shop_id = $2`). Someone else's ticket answers 404, so ids can't be probed. An owner's shop comes from their account, never from the request.
- **Validation** on the server with the same rules as the forms (`shared/validation.js`). Ids are checked to be positive integers. The priority fee is always calculated by the server.
- **SQL injection:** every query uses `$1` placeholders; no input is ever concatenated into SQL.
- **CSRF:** `POST` bodies must be JSON (415 otherwise), and CORS allows only `CORS_ORIGINS`, so another site can't submit to the API with the user's cookie.
- **Brute force:** rate limits on login and code checks (per IP), on sign-up, and a general limit on the whole API. Codes lock after 5 wrong tries and expire after 10 minutes.
- **Headers:** Helmet (CSP, nosniff, HSTS, frame protection); `X-Powered-By` removed; JSON bodies capped at 10 KB.
- **Errors and logs:** a central error handler returns `{ error: { message, fields, requestId } }` with the right status and never a stack trace. The server logs one JSON line per request (method, path, status, time, user id, request id). Bodies, query strings, cookies, passwords and codes are never logged.
- **Secrets** only in environment variables; `server/.env.example` has placeholders.

## Advanced feature (Phase 4): fair-queue workflow automation

Category: **workflow automation**. Several business rules run automatically on the server, handle exceptions, and keep an audit trail.

| Rule | What happens | Where |
| --- | --- | --- |
| On my way | 2nd in line is asked to confirm within 10 min | `server/src/services/rules.js` |
| Move back | No answer: back of their group, one more chance | same |
| Automatic no-show | Second miss: ticket becomes a no-show | same |
| Strikes | 2 no-shows in 30 days pause walk-in for 7 days | `strikeStatus()` |
| Priority cap | At most 2 priority customers waiting per barber | `POST /api/queue/join` |
| Audit trail | Every change stored in `queue_events` with actor and reason; shown as "Ticket history" to the customer and "Recent activity" to the owner | `recordEvent()`, `ActivityLog` |

How it stays correct:
- **Runs on the server.** In Milestone 1 these rules lived in the browser and could be bypassed. Now the browser only displays them.
- **No race conditions.** Every change to a barber's queue holds that barber's row lock (`SELECT … FOR UPDATE`) inside a transaction, and the database has unique indexes as a final guard. A test fires 10 simultaneous priority joins at one barber and checks that exactly 2 succeed.
- **No missed deadlines.** The rules run before every queue read, so a page is never stale even on serverless hosting with no background timer. The local server also runs them every 20 s.
- **Exceptions handled:** confirming after the deadline already passed is refused (the rules run first, inside the same lock); leaving early is never a strike; an owner's manual no-show counts the same as an automatic one.

Evidence: `server/test/rules.test.js` and the concurrency tests in `server/test/queue.test.js`.

## Tests

`npm test` runs 110 integration tests against a real PostgreSQL database (`node:test` + `supertest`). Each test starts from a fresh copy of the demo data. They also run on GitHub Actions on every push (`.github/workflows/test.yml`).

| File | Covers |
| --- | --- |
| `auth.test.js` | Sign-up with code, hashed storage, wrong/expired codes, login, cookie flags, logout, forged cookie |
| `queue.test.js` | Browsing, joining, validation, priority cap, strikes, ownership (404 for others' tickets), concurrent joins |
| `rules.test.js` | On-my-way, move back, automatic no-show, strikes from automatic no-shows, audit trail |
| `dashboard.test.js` | Owner sees own shop only, can't touch other shops, allowed status moves, full visit to review to delete |
| `security.test.js` | Headers, JSON-only POST, malformed and oversized bodies, SQL injection attempts, CORS allowlist |
| `owner.test.js` | Opening hours, breaks, the PIN, shop settings, photos, numbers, the usual |
| `deploy.test.js` | Demo reset (token required), demo-data migration matches `seed.js`, the Netlify Function wrapper |

## Acceptance demo (live demonstration)

1. **Successful workflow:** sign up (code from the demo box), open Ramy Lotfy, join as walk-in, select **Track my turn**: you're asked "Are you on your way?" and the Ticket history shows "Automatic rule". Select **I'm on my way**. Log out, log in as `01000000012`: Ramy's queue shows you "On the way" and Recent activity lists each step. Select **Seat now**, then **Mark served**. Log back in as the customer and post a review; it appears on Ramy's profile. Delete it from the same page.
2. **Rejected invalid request:** submit the join form without a service, or sign up with a taken number: the server's message appears next to the field. Join a second queue while holding a ticket: 409 message. Open Mido Saber: priority is full.
3. **Unauthorized access attempt:** logged in as a customer, open `/dashboard`: redirected. Calling the API directly is refused too:
   ```bash
   curl -i http://localhost:4000/api/queue                     # 401: not logged in
   curl -i -X POST http://localhost:4000/api/queue/update \
        -H "Content-Type: application/json" -d '{"entryId":1,"status":"served"}'   # 401
   ```
   With a customer cookie, `/api/queue` answers 403; another customer's `/api/ticket?id=` answers 404.
4. **Strikes:** log in as `01000000002`: walk-in is disabled, Account shows it paused.
5. **Server down:** stop the API and reload any page: the error state appears with **Try again**.

## Screenshots

The home page ("Find a barber") on the live site at three screen sizes. The layout changes at each size: one column with a menu button on the phone, two columns on the tablet, three columns with the full navbar on the laptop.

| Phone | Tablet (portrait) |
| --- | --- |
| <img src="docs/screenshots/home-phone.jpg" alt="Home page on a phone: one column, menu button" width="260"> | <img src="docs/screenshots/home-tablet.jpg" alt="Home page on a tablet: two columns, menu button" width="360"> |

**Laptop**

<img src="docs/screenshots/home-laptop.png" alt="Home page on a laptop: three columns, full navbar" width="720">

## Accessibility

- Semantic landmarks: `header`, `nav`, `main`, `footer`, `section`, and headings in order.
- A "Skip to main content" link appears on the first Tab.
- Every input has a visible `<label>`. Errors are linked with `aria-describedby` and marked with `aria-invalid`.
- Error summaries use `role="alert"`; status updates use `aria-live`.
- Visible focus outline (brass color) on every interactive element.
- Fully keyboard operable, including the star rating (arrow keys) and the mobile menu.
- Color is never the only signal: wait badges and ticket states also use text.
- Animations are disabled when the user's system requests reduced motion.

## Components

| Component | Responsibility | Used in |
| --- | --- | --- |
| `NavBar` | Main navigation; links depend on the account type (customer or owner), plus Log out; collapses on small screens | `App` |
| `RequireAuth`, `PublicOnly` | Route guards: send logged-out visitors to `/login` and wrong account types to their own home; keep logged-in users off the login page | `App` routes |
| `VerifyCodeForm` | Enter the SMS code, with resend countdown, attempt limit and "Change number" | `SignupPage` |
| `TicketList` | A customer's tickets with status, linking to each live ticket | `MyTurnPage`, `AccountPage` |
| `ActivityLog` | Audit trail of queue changes, with automatic-rule changes labeled | `MyTurnPage`, `DashboardPage` |
| `BarberCard` | One barber in search results, links to the profile | `HomePage` |
| `WaitBadge` | Live wait and people in line, colored short / medium / long | `BarberCard`, `BarberPage`, `DashboardPage` |
| `StarRating` | Read-only star rating with screen-reader text | `BarberCard`, `BarberPage` |
| `QueueList` | Ordered queue; read-only on profiles, with action buttons on the dashboard | `BarberPage`, `DashboardPage` |
| `TicketCard` | The customer's ticket: number, position, wait, confirmation, barber and shop | `JoinQueuePage`, `MyTurnPage` |
| `ReviewList` | Verified reviews, with an empty state | `BarberPage` |
| `ReviewForm` | Star rating and comment form, with validation | `MyTurnPage` |
| `FormField` | Label, control, hint and error message wired for accessibility | `LoginPage`, `SignupPage`, `VerifyCodeForm`, `JoinQueuePage`, `ReviewForm` |
| `LoadingState`, `ErrorState`, `EmptyState` | Consistent loading, error and empty states | All pages |

Supporting modules:

| File | Purpose |
| --- | --- |
| `src/api/api.js` | `get()` / `post()` / `del()` helpers that call the Express API with `fetch()` and turn error responses into `ApiError` |
| `src/context/AuthContext.jsx` | Logged-in user for the whole app: `login`, `register`, `verifyCode`, `resendCode`, `logout` |
| `src/hooks/useApi.js` | Loads data, tracks loading and error, optional live polling |
| `src/hooks/useForm.js` | Controlled-form state, validation timing and focus on the first error |
| `shared/queue.js` | Queue order, wait estimate and priority fee. Used by both the React app and the server |
| `shared/validation.js` | Validation rules used by the forms (instant feedback) and the server (enforcement) |
| `shared/rules.js` | Fair-queue rule numbers (confirm window, strikes, priority cap) and SMS code settings |
| `src/config.js` | Polling interval and the API address (`VITE_API_URL`) |

## Accessibility

- Semantic landmarks: `header`, `nav`, `main`, `footer`, `section`, and headings in order.
- A "Skip to main content" link appears on the first Tab.
- Every input has a visible `<label>`. Errors are linked with `aria-describedby` and marked with `aria-invalid`.
- Error summaries use `role="alert"`; status updates use `aria-live`.
- Visible focus outline (brass color) on every interactive element.
- Fully keyboard operable, including the star rating (arrow keys) and the mobile menu.
- Color is never the only signal: wait badges, ticket states and activity actors also use text.
- Animations are disabled when the user's system requests reduced motion.

## Deployment

### Hosted demo: Vercel (free) + Neon (free)

The site runs on **Vercel's free Hobby plan** and the database is a **free Neon PostgreSQL**. Neither needs a credit card, neither sleeps, and Neon's free database doesn't expire.

- `vercel.json` builds the React site into `dist/` and sends every `/api/*` request to `api/index.js`.
- `api/index.js` runs the same Express app (`server/src/app.js`) as one Vercel Function. The website and the API share one domain, so the session cookie is first-party.
- On each cold start, `api/index.js` runs `server/db/migrate.js`. The first time, that creates the tables and loads the demo data; after that it only applies new migrations and never deletes data.

Steps:

1. **Database:** sign in at https://neon.tech with GitHub and create a project. Copy the **connection string** and remove `&channel_binding=require` from the end, so it ends with `?sslmode=require`.
2. **Website + API:** sign in at https://vercel.com with GitHub (Hobby plan). Choose **Add New → Project**, import this repository, and keep the detected settings.
3. Under **Environment Variables**, add:
   - `DATABASE_URL`: the Neon string.
   - `JWT_SECRET`: 32 or more random characters (`openssl rand -hex 32`).
   - `DEMO_RESET_TOKEN` (optional): 32 or more random characters. It enables the reset below.
4. Select **Deploy**. Pushes to the production branch redeploy automatically.

**Fresh demo data** (also deletes sign-ups made since):

```bash
curl -X POST https://YOUR-PROJECT.vercel.app/api/demo/reset \
     -H "Content-Type: application/json" \
     -H "X-Demo-Reset-Token: <DEMO_RESET_TOKEN>" -d '{}'
```

On Vercel there is no background timer: the fair-queue rules run before every queue read, which is enough because nobody sees a queue without reading it.

### Render (needs a card)

`render.yaml` runs the app as a single Render web service, with Express also serving `dist/` (`STATIC_DIR`). Render asks for card details even for its free plan, so the hosted demo uses Vercel instead.

### Netlify (also supported)

`netlify.toml`, `netlify/functions/api.mjs` and Netlify Database run the same app on Netlify. The migrations in `netlify/database/migrations/` are applied on deploy. It was set up at https://dorak-barber.netlify.app, but the free plan's monthly credits ran out during setup (deploys and database compute both use credits), so the hosted API there is not current. See the report.

### GitHub Pages

Pages can only serve static files, so `.github/workflows/pages.yml` publishes a page that forwards every path to the hosted site.

### Any other host

Run `npm ci && npm ci --prefix server && npm run build`, then `npm start --prefix server` with the variables from `server/.env.example` (plus `STATIC_DIR=../dist` to serve the website too).

## Project structure

```
dorak/
├── index.html, vite.config.js, package.json      website
├── src/                                          React app
│   ├── api/api.js            fetch() client
│   ├── components/, pages/, hooks/, context/, styles/
│   └── utils/                re-exports from shared/
├── shared/                   validation, queue math, rule numbers (website + server)
├── server/
│   ├── .env.example
│   ├── db/seed.js            demo data (source of truth)
│   ├── db/export-seed-sql.js writes seed.js as a SQL migration
│   ├── db/migrate.js         apply new migrations (safe, runs on start)
│   ├── db/setup.js           npm run db:seed: wipe and rebuild (development)
│   ├── src/
│   │   ├── index.js          start server + rules timer
│   │   ├── app.js            middleware and routes
│   │   ├── config.js         environment variables, checked at start
│   │   ├── db.js             pool and transactions
│   │   ├── logger.js         JSON log lines
│   │   ├── middleware/       auth (session, roles), http (logging, JSON-only, errors)
│   │   ├── routes/           auth, browse, tickets, dashboard, reviews, demo
│   │   └── services/         rules.js (workflow engine), views.js, queueData.js
│   └── test/                 integration tests
├── api/index.js              the API as a Vercel Function (hosted demo)
├── vercel.json               Vercel build and /api routing
├── netlify/
│   ├── functions/api.mjs     the API as a Netlify Function
│   └── database/migrations/  tables, then demo data (applied by migrate.js on every host)
├── netlify.toml              build, function and /api routing
├── render.yaml               Render blueprint (alternative host; Render asks for a card)
├── docs/api.md               API reference
├── docs/milestone2-report.md report draft
└── .github/workflows/        Pages deploy, API tests
```
