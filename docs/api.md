# Dorak API reference (Milestone 2)

Base URL: `/api` (proxied in development by Vite; on a deployed site, the API host). All bodies are JSON. `POST` requests must send `Content-Type: application/json`, or they get **415**.

**Authentication.** `POST /api/auth/login` and `POST /api/auth/verify` set an `httpOnly` cookie named `dorak_session` (a signed JWT holding only the user id, valid for `SESSION_HOURS`). Browsers send it automatically (`credentials: "include"`). There are two roles: `customer` and `owner`. Each owner belongs to one shop.

**Errors.** Every error has the same shape:

```json
{ "error": { "message": "Some fields need attention.", "fields": { "phone": "Enter your mobile number." }, "requestId": "3f0c…" } }
```

`fields` appears only for validation errors. `requestId` matches the `X-Request-Id` response header and the server log line, so a reported problem can be traced. A 500 never includes a stack trace.

| Status | Meaning |
| --- | --- |
| 400 | Invalid input (`fields` lists each problem) or malformed JSON |
| 401 | Not logged in, or wrong phone/password |
| 403 | Logged in, but the wrong account type, or a rule forbids it (walk-in paused, review before visit) |
| 404 | Not found, **or not yours** (another customer's ticket, another shop's ticket) |
| 409 | Conflicts with the current state (already in a queue, priority full, chair busy, already reviewed) |
| 410 | Verification code expired |
| 413 | Body over 10 KB |
| 415 | Body not JSON |
| 429 | Rate limit, or too many wrong codes |

Timestamps in responses are milliseconds since 1970 (UTC).

---

## Accounts

### `POST /api/auth/register`
Step 1 of customer sign-up. Rate limited (20 per hour per IP).

Body: `{ "name": "Laila Samir", "phone": "01122334455", "password": "secret123", "confirmPassword": "secret123", "acceptRules": true }`

**201**
```json
{ "pendingId": 1, "phoneMasked": "011 •••• 4455", "expiresAt": 1764183600000, "resendAvailableAt": 1764183030000, "serverNow": 1764183000000, "demoCode": "482913" }
```
`demoCode` is returned **only** when the server runs with `SMS_MODE=demo` (no SMS gateway is connected). Errors: 400 (fields), 409 (number already has an account), 503 (`SMS_MODE=disabled`).

### `POST /api/auth/resend-code`
Body: `{ "pendingId": 1 }`. **200** same shape as register. 429 if asked within 30 seconds of the last code. 404 if the sign-up is gone.

### `POST /api/auth/verify`
Body: `{ "pendingId": 1, "code": "482913" }`. **201** the new user (see `/api/me` `user`), and the session cookie is set.
Errors: 400 wrong code (`fields.code` says how many tries are left), 410 expired, 429 after 5 wrong codes.

### `POST /api/auth/login`
Body: `{ "phone": "01000000001", "password": "demo1234" }`. **200** user. 401 with the same message whether the number or the password is wrong. Rate limited (10 per 15 minutes per IP).

### `POST /api/auth/logout`
**200** `{ "ok": true }` and clears the cookie.

### `GET /api/me` (logged in)
Owner: `{ "user": { "id": 3, "role": "owner", "name": "Magdy Fawzy", "phone": "01000000011", "shop": { "id": 1, "name": "Salon El Ostaz", "area": "Nasr City" } } }`

Customer: `{ "user": {…, "shop": null}, "strikes": { "strikes": 0, "limit": 2, "windowDays": 30, "blocked": false, "blockedUntil": null }, "activeTickets": [Ticket], "pastTickets": [Ticket] }`

---

## Browsing (no login needed)

### `GET /api/shops`
`[{ "id": 1, "name": "Salon El Ostaz", "area": "Nasr City", "address": "…", "hours": "12 pm to 12 am" }]`

### `GET /api/barbers?shopId=`
Every barber (or one shop's) with live queue numbers:
```json
[{ "id": 1, "shopId": 1, "name": "Hassan Fouad", "specialty": "Skin fades", "years": 12,
   "shop": { "id": 1, "name": "Salon El Ostaz", "area": "Nasr City", "address": "…", "hours": "…" },
   "rating": 4.5, "reviewCount": 2, "queueLength": 5, "waitMinutes": 133, "priorityWaitMinutes": 53,
   "priorityFee": 60, "priorityWaiting": 1, "priorityLimit": 2, "priorityFull": false, "fromPrice": 100 }]
```

### `GET /api/barber?id=1`
The same fields plus `services` (`id, barberId, name, duration, price`), `reviews` (newest 50) and `queue`. Other customers in `queue` appear only as first name and initial (`"Karim N."`), with no phone number.

---

## Tickets (customer accounts)

**Ticket** object:
```json
{ "id": 24, "customerName": "Laila Samir", "type": "walk_in", "status": "waiting", "priorityFee": 0,
  "serviceName": "Haircut", "duration": 25, "joinedAt": 1764183000000,
  "position": 1, "peopleAhead": 0, "waitMinutes": 0, "remainingMinutes": null,
  "confirm": { "state": "asked", "deadline": 1764183600000, "minutesLeft": 10 },
  "movedBack": 0, "barber": { "id": 4, "name": "Ramy Lotfy" },
  "shop": { "id": 2, "name": "Gentlemen's Corner", "area": "Maadi", "address": "…" },
  "hasReview": false, "reviewId": null,
  "history": [{ "id": 31, "entryId": 24, "action": "joined", "actor": "customer", "text": "Joined as walk-in", "at": 1764183000000 }] }
```
`status`: `waiting`, `in_chair`, `served`, `no_show`, `cancelled`. `confirm.state`: `not_yet`, `asked`, `confirmed` (null when not waiting).

### `GET /api/ticket?id=24`
**200** Ticket. 404 if the ticket is not on your account.

### `POST /api/queue/join`
Body: `{ "barberId": 4, "serviceId": 10, "type": "walk_in" | "priority", "acceptFee": true }`

**201** Ticket. The priority fee is calculated by the server; any fee sent by the browser is ignored.
Errors: 400 (fields: `serviceId`, `type`, `acceptFee`), 403 walk-in paused after 2 no-shows, 404 barber, 409 already holding a ticket, 409 priority full (2 waiting).

### `POST /api/queue/confirm`
"I'm on my way". Body: `{ "ticketId": 24 }`. **200** Ticket. 409 if the ticket is no longer waiting (including when the deadline already passed: the rules run first).

### `POST /api/queue/leave`
Body: `{ "ticketId": 24 }`. **200** Ticket with `status: "cancelled"`. Never adds a strike. 409 if not waiting.

---

## Shop dashboard (owner accounts, own shop only)

The shop always comes from the logged-in account, never from the request.

### `GET /api/queue`
```json
{ "shop": { "id": 2, … },
  "barbers": [{ …barber fields, "servedToday": 1,
                "queue": [{ "id": 24, "displayName": "Laila S.", "customerName": "Laila Samir", "phoneEnding": "455",
                            "serviceName": "Haircut", "type": "walk_in", "status": "waiting", "position": 1, "waitMinutes": 0,
                            "confirm": { "state": "confirmed" } }] }],
  "activity": [{ "id": 31, "entryId": 24, "action": "confirmed", "actor": "customer", "text": "Confirmed they are on the way",
                 "at": 1764183060000, "customerName": "Laila Samir", "barberName": "Ramy Lotfy" }] }
```
`activity` is the newest 30 audit events in the shop.

### `POST /api/queue/update`
Body: `{ "entryId": 24, "status": "in_chair" | "served" | "no_show" }`

Allowed moves: `waiting → in_chair`, `waiting → no_show`, `in_chair → served`. **200** `{ "id": 24, "status": "in_chair", "customerName": "Laila S." }`.
Errors: 400 unknown status, 404 not in your shop, 409 move not allowed, 409 someone is already in the chair.

---

## Reviews (customer accounts)

### `POST /api/reviews`
Body: `{ "ticketId": 10, "rating": 4, "comment": "Sharp work" }`. **201** `{ "id", "queueEntryId", "barberId", "customerName": "Demo C.", "rating", "comment", "createdAt" }`.
Errors: 400 (rating 1 to 5, comment up to 300 characters), 403 visit not served yet, 404 not your ticket, 409 already reviewed.

### `DELETE /api/reviews/:id`
**204**. 404 if the review isn't on one of your visits.

---

## Health

### `GET /api/health`
**200** `{ "ok": true }` when the server can reach the database. Used by the hosting platform.

---

## Demo site only

### `POST /api/demo/reset`
Deletes **all** data (including sign-ups) and reloads the demo data, so queues look live again before a presentation. The route exists only when the server has `DEMO_RESET_TOKEN` set (32+ characters); otherwise it answers 404 like any unknown path.

Headers: `Content-Type: application/json`, `X-Demo-Reset-Token: <token>`. Body: `{}`.

**200** `{ "ok": true, "message": "Demo data reloaded. …" }`. **403** wrong or missing token (compared in constant time). **429** more than 5 tries in 15 minutes.
