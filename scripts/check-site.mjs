/*
 * Goes through the TEST site in a real browser, as a barber and as customers,
 * and says what works. It books and finishes turns with Ramy Lotfy, so never
 * run it on a site with real shops.
 *
 *   npm install --no-save playwright-core
 *   node scripts/check-site.mjs https://dorak-test.example.workers.dev     (uses Chrome)
 *
 * The password is read from backups/test-password.txt, or CHECK_PASSWORD.
 */
import fs from "node:fs";
import { chromium } from "playwright-core";

const site = process.argv[2]?.replace(/\/$/, "");
if (!/^https?:\/\/(localhost|dorak-test\.)/.test(site ?? "")) {
  console.error("Give the test site's address: this books turns, so it only runs on dorak-test or localhost.");
  process.exit(1);
}
const password = process.env.CHECK_PASSWORD ?? fs.readFileSync("backups/test-password.txt", "utf8").trim();
const OWNER = "01000000012";
const RAMY = 4;
const browser = await chromium.launch(process.env.CHECK_BROWSER ? { executablePath: process.env.CHECK_BROWSER } : { channel: "chrome" });
let failed = 0;

const problems = [];
async function person() {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 } });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => r.status() >= 500 && problems.push(`${r.status()} ${r.url()}`));
  return page;
}
async function check(what, work) {
  const started = Date.now();
  try {
    await work();
    console.log(`ok    ${what} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${what}: ${err.message.split("\n").slice(0, 2).join(" ")}`);
  }
}
const at = (page, path) => page.waitForURL((url) => (path instanceof RegExp ? path.test(url.pathname) : url.pathname === path));
async function login(page) {
  await page.fill("#login-phone", OWNER);
  await page.fill("#login-password", password);
  await page.click("main form button[type=submit]");
}
async function join(page, name, phone) {
  await page.goto(`${site}/barbers/${RAMY}/join?here=1`);
  await page.fill("#join-name", name);
  await page.fill("#join-phone", phone);
  await page.click("main form button[type=submit]");
  await at(page, /^\/my-turn\/\d+$/);
}

const barber = await person();
const samy = await person();
const omar = await person();
const phone = () => `0115${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;

for (const path of ["/", "/about", "/owners", "/s/2", "/shop/2", `/barbers/${RAMY}`, "/signup"]) {
  await check(`page ${path} opens`, async () => {
    await samy.goto(site + path);
    await samy.waitForSelector("main h1");
  });
}
await check("12 logins and logouts in a row, one click each", async () => {
  await barber.goto(`${site}/login`);
  for (let i = 0; i < 12; i++) {
    await login(barber);
    await at(barber, "/dashboard");
    await barber.click(".dk-top__auth");
    await at(barber, "/login");
  }
});
await check("after logging in, back to the page they wanted", async () => {
  await barber.goto(`${site}/dashboard/qr`);
  await at(barber, "/login");
  await login(barber);
  await at(barber, "/dashboard/qr");
});
await check("the barber's screen opens on Ramy, and his line is emptied", async () => {
  await barber.goto(`${site}/dashboard`);
  await barber.locator(".dk-switch button").nth(1).click();
  const next = barber.locator(".dk-act--next");
  for (let i = 0; i < 30 && (await next.isEnabled()); i++) {
    await next.click();
    await barber.waitForTimeout(700);
  }
  if (await next.isEnabled()) throw new Error("the line didn't empty");
});
await check("undo takes back a customer added by mistake", async () => {
  await barber.click(".dk-act--add");
  await barber.click(".dk-undo__bar button");
  await barber.waitForFunction(() => !document.querySelector(".dk-now__name") && !document.querySelector(".dk-waiting li"));
});
await check("WhatsApp's robot gets the shop's name for the link preview", async () => {
  const html = await (await fetch(`${site}/shop/2`, { headers: { "User-Agent": "WhatsApp/2.24" } })).text();
  if (!/og:title" content="احجز دورك في /.test(html)) throw new Error("no shop name in the preview");
});
await check("two customers book", async () => {
  await join(samy, "Samy Check", phone());
  await join(omar, "Omar Check", phone());
});
await check("the barber sees both without refreshing", async () => {
  await barber.waitForSelector("text=Samy Check");
  await barber.waitForSelector("text=Omar Check");
});
await check("Next seats the first, and the customer's phone shows it", async () => {
  await barber.click(".dk-act--next");
  await barber.locator(".dk-now__name", { hasText: "Samy Check" }).waitFor();
  await samy.reload();
  await samy.waitForSelector(".dk-ticket .dk-chair .dk-person--you");
});
await check("undo puts the last Next back", async () => {
  await barber.click(".dk-act--next");
  await barber.locator(".dk-now__name", { hasText: "Omar Check" }).waitFor();
  await barber.click(".dk-undo__bar button");
  await barber.locator(".dk-now__name", { hasText: "Samy Check" }).waitFor();
});
await check("a customer leaves the line", async () => {
  await omar.click("button.dk-danger");
  await omar.waitForSelector(".dk-ticket--past");
});
await check("Finish, then the customer can review", async () => {
  await barber.waitForFunction(() => !document.body.innerText.includes("Omar Check"), null, { timeout: 15000 });
  await barber.click(".dk-act--next");
  await samy.reload();
  await samy.waitForSelector(".dk-rate");
});
await check("a customer's browser can log in as the barber straight away", async () => {
  await omar.goto(site);
  await omar.click(".dk-top__auth");
  await at(omar, "/login");
  await login(omar);
  await at(omar, "/dashboard");
});
await check("logging out in one tab closes the others", async () => {
  const other = await barber.context().newPage();
  await other.goto(`${site}/dashboard`);
  await other.click(".dk-top__auth");
  await at(other, "/login");
  await barber.bringToFront();
  await at(barber, "/login");
});
await check("no errors on any page", async () => {
  if (problems.length) throw new Error(problems.slice(0, 3).join("; "));
});
await browser.close();
console.log(failed ? `\n${failed} failed` : "\nEverything works");
process.exit(failed ? 1 : 0);
