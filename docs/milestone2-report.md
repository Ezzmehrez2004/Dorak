# Dorak, Milestone 2: student contribution and AI limitations report

> **DRAFT.** Sections marked **[TEAM]** must be written by the team in your own words. Everything else describes the code in this repository, so check it against the code before you submit. Remove this note and all [TEAM] markers before you submit.

Team: Ezz Mehrez (900221023), Ahmed Kamal (900222715). Repository: `ezzmehrez2004/Dorak`.

## 1. The feature: fair-queue workflow automation

**Problem.** A walk-in queue only works if people who join actually show up. In Milestone 1 the anti no-show rules ("on my way" confirmation, strikes, priority cap) ran inside the browser on mock data. Anyone could skip them by editing the page, and two customers acting at the same moment could both take the last priority spot.

**Category:** workflow automation. Several business rules run automatically, handle exceptions, and leave an audit trail.

**Rules (all numbers in `shared/rules.js`):**

1. When a waiting customer has at most 1 person ahead, the system asks "Are you on your way?" and records the time.
2. If they don't confirm within 10 minutes, they move to the back of their group (walk-in or priority) and get one more chance.
3. A second miss turns the ticket into a no-show automatically.
4. Two no-shows (automatic or marked by the shop) within 30 days pause walk-in joining for 7 days. Priority joining still works.
5. At most 2 priority customers may wait per barber at once.
6. Leaving the queue yourself is never a strike.
7. Every change is written to `queue_events` with the actor (customer, owner or system) and the reason.

**Algorithm.** `applyConfirmationRules()` in `server/src/services/rules.js` loads a barber's active tickets, orders them with the same `orderQueue()` the website uses (in the chair, then priority, then walk-in, each by arrival time), and walks the first two positions. It asks, moves back or marks a no-show, writing the event in the same transaction. A move-back changes the order, so it starts again from the top (with a loop guard). The function runs:
- before every read of a queue or ticket, so a page is never stale even if the host has paused background timers, and
- every 20 seconds on a background timer, for quiet periods.

**Why this is more than CRUD.** No single request creates these changes. Time passing does, and the outcome depends on the state of the whole queue. Correctness under concurrency matters. Every queue change for a barber takes that barber's row lock (`SELECT … FOR UPDATE`) inside a transaction, so reading the queue and acting on it can't be interleaved with another request. Two partial unique indexes (one active ticket per customer, one person in the chair per barber) are a last line of defence in the database itself.

**Acceptance criteria and how each is checked** (tests in `server/test/`):

| Criterion | Evidence |
| --- | --- |
| Joining an empty queue asks for confirmation immediately | `rules.test.js` "joining an empty queue asks…" |
| 3rd in line is not asked | `rules.test.js` "third in line is not asked yet" |
| Confirming in time keeps your place even after the window | `rules.test.js` "confirming in time keeps the place" |
| First miss moves you behind later joiners; second miss is a no-show and a strike | `rules.test.js` "missing the deadline…" |
| A confirm sent after the deadline is refused | `rules.test.js` "confirming after the deadline…" |
| Two automatic no-shows pause walk-in | `rules.test.js` "two automatic no-shows…" |
| 10 simultaneous priority joins on a free barber: exactly 2 succeed | `queue.test.js` "10 simultaneous priority joins…" |
| One customer joining 3 barbers at once gets exactly 1 ticket | `queue.test.js` "one customer joining two barbers…" |
| Every change appears in the audit trail with the right actor | `rules.test.js` "audit trail" tests |

**Baseline comparison.** Milestone 1 (browser-only rules): a customer could edit local storage to clear strikes, and the priority cap was checked without any lock. In Milestone 2 both are enforced on the server, and the concurrency test shows the cap holds under 10 parallel requests.

## 2. Use of AI tools and how the output was checked

**Tool used:** Claude Code (Anthropic), an AI coding agent working in the repository.

**[TEAM]** Say who used it, when, and for which parts. Say which parts you wrote or rewrote yourselves.

**What the AI produced in the session that started Milestone 2:** a first version of the Express server (`server/`), the PostgreSQL schema and seed, the integration tests, the switch of `src/api/api.js` from the mock to `fetch()`, the `ActivityLog` component, `docs/api.md`, the README update and this report outline.

**Problems found while building it, and what was changed:**
- The Milestone 1 README planned **MySQL**, but the assignment requires **MongoDB or PostgreSQL**. The plan was changed to PostgreSQL.
- An early idea was an SMS "log" mode that writes the verification code to the server log in place of a gateway. It was **rejected** because it breaks the rule against logging secrets. The server now has only `demo` (code shown on screen, clearly labeled) or `disabled`.
- The first way of mounting the customer and owner routers used a hand-written dispatcher that rewrote `req.url`. It was replaced with role checks on each route, which are simpler and harder to get wrong.
- One generated test assumed "served today" starts at 0, but the seed data contains visits from earlier the same day, so the test failed. The test was corrected to check that the count goes up by one. The code was right; the test's assumption was wrong.
- The seed data at first recorded only "joined" events for finished visits, so the audit trail looked incomplete. Seat, serve and no-show events were added.

**How the output was verified:**
- 52 integration tests against a real PostgreSQL 16 database, run 3 times in a row with no failures (to check the concurrency tests aren't flaky). They also run on GitHub Actions.
- A browser run (Playwright) of sign-up with the code, joining, confirming, the owner dashboard showing the activity, posting and deleting a review, and the error state with the API stopped.
- **[TEAM]** Add your own checks: what you read line by line, what you tested by hand, and anything you found and fixed. Give commit links.

**Limits of the AI output the team should know about:**
- It can't confirm that the hosted deployment works. The team has to deploy and test it.
- **[TEAM]** Add anything you disagreed with, or that you found wrong later.

## 3. Individual contributions

**[TEAM]** For each member: what you designed, built, debugged and tested in Milestone 2, with commit links. Don't give a percentage of human versus AI authorship (the brief says not to). Point to the commits and tests instead.

| Member | Contribution | Evidence (commits, files) |
| --- | --- | --- |
| Ezz Mehrez | [TEAM] | [TEAM] |
| Ahmed Kamal | [TEAM] | [TEAM] |

## 4. Limitations and future work

- **No SMS gateway.** Sign-up codes are shown on screen in demo mode. Next step: an Egyptian SMS provider behind the same `register` / `resend-code` endpoints.
- **No payments.** The priority fee is shown but not charged.
- **Sessions can't be revoked early.** The JWT cookie stays valid until it expires (8 hours) even after logout on another device. A server-side session table would fix this.
- **The rules sweep scales with the number of barbers.** It locks barbers one at a time; fine for a few shops, but a large deployment would need a job queue and would check only queues near a deadline.
- **Times are fixed to Cairo** for "served today" and the walk-in pause date.
- **Priority fee formula** (20 EGP + 5 EGP per 15 minutes of wait, capped at 150) is an untested business assumption.
- **Cross-site cookies on GitHub Pages:** browsers that block third-party cookies won't keep the login. Netlify with an `/api` proxy avoids this.
