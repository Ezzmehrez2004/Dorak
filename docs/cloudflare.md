# Dorak on Cloudflare

This branch replaces Vercel + Neon. The pages are the same; the API and its database run together in one Cloudflare Durable Object (`worker/index.js`).

## Try it on a computer

Node 22.5 or newer.

```
npm install
npm run cf:dev        # http://localhost:8787, with demo data
npm test              # the server tests (run npm run server:install once first)
```

## Put a test copy online

`npx wrangler login`, then `npm run deploy:test`. This makes a separate site called `dorak-test`, with its own database and the three made-up shops, and prints its address and a private password for the demo accounts (kept in `backups/test-password.txt`). The password is used only when the site is first opened; run the same command again to update the code. To remove the test site and its data: `npx wrangler delete --name dorak-test`.

To try the whole site in Chrome, as a barber and as customers: `npm install --no-save playwright-core`, then `node scripts/check-site.mjs https://<the test site>`.

## Put it online the first time

1. Make a free account at cloudflare.com.
2. `npx wrangler login`, then `npm run deploy`. It prints the site's address. There is nothing else to set up: the tables and the key that signs logins are made on the first visit.
3. To bring the old site's data over, set a long random token, copy, then remove the token:

```
npx wrangler secret put ADMIN_TOKEN
npm install --no-save pg
ADMIN_TOKEN=... DATABASE_URL=<Neon address> node scripts/backup.mjs move https://<new site> --yes
npx wrangler secret delete ADMIN_TOKEN
```

The new site starts empty: without step 3 it has no shops. Everyone logs in once more, because the address changed. QR codes must be printed again unless both sites use the same domain.

## Backups

Cloudflare keeps its own history of the database (point-in-time recovery). For a copy of your own: `ADMIN_TOKEN=... node scripts/backup.mjs save https://<site>`. The file holds names and numbers: keep it private.

## Free plan limits, per day

100,000 requests; 5 million rows read; 100,000 rows written. Measured with a year of history (30,000 visits, 7 barbers): the barber's screen reads about 110 rows, at most every 20 seconds unless something changes; the list about 25 rows for each barber; one walk-in writes 20 rows. When a limit is reached the site stops until 00:00 UTC, so move to the $5 plan before that.

## Rules for changing things

- New tables or columns: add a step at the end of `STEPS` in `server/db/schema.js`; never edit one that has been live.
- Inside `withTransaction`, use `client`, never `pool`: `pool` waits for the transaction to finish.
- SQL is SQLite's. Dates are milliseconds, lists are JSON, yes/no is 1/0 (`server/src/db.js` converts).
