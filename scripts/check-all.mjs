/*
 * The full check, for the live site too: everything a customer and a barber
 * do, in a real browser, leaving things as they were.
 *
 *   npm install --no-save playwright-core
 *   node scripts/check-all.mjs https://... logins.json [--settings]
 *
 * logins.json: { "01000000011": "password", ... } for the shops' owners. Keep
 * it out of the repository.
 *
 * It only uses a barber with nobody in line and not on a break. What stays
 * behind: one finished turn and one left turn in that barber's numbers, and
 * one made-up customer account (kept in backups/ and used again next time).
 * --settings also changes hours, address, price, photos and barbers, and puts
 * them back. That needs a shop without a PIN and gives it one (2468), which
 * can't be undone: only for the test site.
 */
import fs from "node:fs";
import { chromium } from "playwright-core";

const [siteArg, loginsFile] = process.argv.slice(2);
const site = siteArg?.replace(/\/$/, "");
const logins = JSON.parse(fs.readFileSync(loginsFile, "utf8"));
const settings = process.argv.includes("--settings");
if (settings && !/^https?:\/\/(localhost|dorak-test\.)/.test(site)) throw new Error("--settings is only for the test site.");

const browser = await chromium.launch(process.env.CHECK_BROWSER ? { executablePath: process.env.CHECK_BROWSER } : { channel: "chrome" });
const proxy = process.env.CHECK_PROXY ? { server: process.env.CHECK_PROXY } : undefined; // for machines that reach the internet through one
let failed = 0;
const problems = [];
async function person() {
  const context = await browser.newContext({ proxy, viewport: { width: 390, height: 800 } });
  context.setDefaultTimeout(15000);
  const page = await context.newPage();
  page.on("dialog", (d) => d.accept());
  page.on("pageerror", (e) => problems.push(e.message));
  page.on("response", (r) => r.status() >= 500 && problems.push(`${r.status()} ${new URL(r.url()).pathname}`));
  return page;
}
async function check(what, work) {
  const started = Date.now();
  try {
    const note = await work();
    console.log(`${note?.skip ? "skip " : "ok   "} ${what}${note?.skip ? `: ${note.skip}` : ` (${((Date.now() - started) / 1000).toFixed(1)}s)`}`);
    return true;
  } catch (err) {
    failed++;
    console.log(`FAIL  ${what}: ${err.message.split("\n").slice(0, 3).join(" ")}`);
    return false;
  }
}
const must = (ok, why) => {
  if (!ok) throw new Error(why);
};
const at = (page, path) => page.waitForURL((url) => (path instanceof RegExp ? path.test(url.pathname) : url.pathname === path));
const submit = (page) => page.click("main form button[type=submit]");
async function login(page, phone, password) {
  await page.fill("#login-phone", phone);
  await page.fill("#login-password", password);
  await submit(page);
}
const api = async (page, path, body) => {
  const res = body ? await page.request.post(site + path, { data: body }) : await page.request.get(site + path);
  must(res.ok(), `${path} answered ${res.status()}`);
  return res.json();
};
const sees = (page, text) => page.waitForFunction((s) => document.querySelector("main").innerText.includes(s), text);

const guest = await person();
const customer = await person();
const barber = await person();

/* ---------- pages ---------- */
const shops = await api(guest, "/api/shops");
const everyone = await api(guest, "/api/barbers");
for (const path of ["/", "/about", "/owners", "/signup", "/login", ...shops.flatMap((s) => [`/s/${s.id}`, `/shop/${s.id}`]), ...everyone.map((b) => `/barbers/${b.id}`)]) {
  await check(`page ${path} opens and fits a phone`, async () => {
    await guest.goto(site + path);
    await guest.waitForSelector("main h1");
    await guest.waitForLoadState("networkidle").catch(() => {});
    must(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "wider than the screen");
    const broken = await guest.evaluate(() => [...document.images].filter((i) => i.complete && !i.naturalWidth).length);
    must(!broken, `${broken} photos don't load`);
  });
}
await check("a wrong link says so", async () => {
  await guest.goto(`${site}/barbers/999999`);
  await guest.waitForSelector(".dk-empty");
});
await check("English and back to Arabic", async () => {
  await guest.goto(site);
  await guest.locator(".dk-top button", { hasText: "English" }).click();
  await guest.waitForFunction(() => document.documentElement.dir === "ltr");
  await guest.locator(".dk-top button", { hasText: "عربي" }).click();
  await guest.waitForFunction(() => document.documentElement.dir === "rtl");
});
await check("tapping both languages quickly ends on the last one", async () => {
  for (const [last, dir] of [["عربي", "rtl"], ["English", "ltr"], ["عربي", "rtl"]]) {
    for (const name of [last === "عربي" ? "English" : "عربي", last]) await guest.locator(".dk-top button", { hasText: name }).click();
    await guest.locator(".dk-top button[aria-pressed=true]", { hasText: last }).waitFor();
    await guest.waitForTimeout(1500);
    must(await guest.evaluate((d) => document.documentElement.dir === d && document.querySelectorAll("link[href*=bootstrap]").length === 1, dir), `not all in ${last}`);
  }
});
await check("search and area narrow the list", async () => {
  await guest.locator("main input").first().fill(everyone[0].nameAr);
  await sees(guest, everyone[0].nameAr);
  must(!(await guest.locator("main").innerText()).includes(everyone.at(-1).nameAr), "the list didn't narrow");
});
for (const s of shops) {
  await check(`WhatsApp preview names ${s.name}`, async () => {
    const html = await (await fetch(`${site}/shop/${s.id}`, { headers: { "User-Agent": "WhatsApp/2.24" } })).text();
    must(html.includes("og:title") && html.includes(s.nameAr), "no shop name in it");
  });
}

/* ---------- logging in ---------- */
let place = null; // { phone, shop, barber, index }: a free barber to test with
let open = null; // a shop without a PIN, for --settings
for (const [phone, password] of Object.entries(logins)) {
  await check(`owner ${phone} logs in, sees all four pages, logs out in one click`, async () => {
    await barber.goto(`${site}/login`);
    await login(barber, phone, password);
    await at(barber, "/dashboard");
    await barber.waitForSelector(".dk-acts");
    const queue = await api(barber, "/api/queue");
    const index = queue.barbers.findIndex((b) => !b.queue.length && !b.onBreak);
    if (!place && index >= 0) place = { phone, shop: queue.shop, barber: queue.barbers[index], index };
    const state = await api(barber, "/api/manage/state");
    if (!state.hasPin) open ??= { phone };
    await barber.goto(`${site}/dashboard/qr`);
    await barber.waitForSelector(".dk-link__url");
    for (const path of ["/dashboard/manage", "/dashboard/stats"]) {
      await barber.goto(site + path);
      await barber.waitForSelector(state.hasPin && !state.unlocked ? "#pin" : state.hasPin ? "main h1" : "#new-pin");
    }
    await barber.click(".dk-top__auth");
    await at(barber, "/login");
  });
}
await check("12 more logins in a row aren't refused", async () => {
  const [[phone, password]] = Object.entries(logins);
  for (let i = 0; i < 12; i++) await api(barber, "/api/auth/login", { phone, password });
  await api(barber, "/api/auth/logout", {});
});
await check("a wrong password is refused, with a reason", async () => {
  await barber.goto(`${site}/login`);
  await login(barber, Object.keys(logins)[0], "not-the-password1");
  await barber.waitForSelector(".dk-panel .dk-note");
});

/* ---------- a customer's account ---------- */
fs.mkdirSync("backups", { recursive: true });
const FILE = `backups/check-customer-${new URL(site).host.replace(/\W/g, "-")}.json`;
const known = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : null;
const me = known ?? { phone: "01000000090", password: `Check${Math.floor(Math.random() * 1e8)}a1` };
if (!known) {
  await check("a customer makes an account with the code", async () => {
    await customer.goto(`${site}/signup`);
    for (const [field, value] of Object.entries({ name: "Dorak Check", phone: me.phone, password: me.password, confirmPassword: me.password })) await customer.fill(`#signup-${field}`, value);
    await customer.check("#signup-acceptRules");
    await submit(customer);
    const code = await customer.locator(".dk-code").innerText();
    await customer.fill("#verify-code", code === "111111" ? "222222" : "111111");
    await submit(customer);
    await customer.waitForSelector(".invalid-feedback");
    await customer.fill("#verify-code", code);
    await submit(customer);
    await at(customer, "/");
    fs.writeFileSync(FILE, JSON.stringify(me), { mode: 0o600 });
    await customer.click(".dk-top__auth");
    await at(customer, "/login");
  });
}
await check("the customer logs in and opens their account", async () => {
  await customer.goto(`${site}/login`);
  await login(customer, me.phone, me.password);
  await at(customer, "/");
  await customer.goto(`${site}/account`);
  await sees(customer, "Dorak Check");
});

/* ---------- a visit, start to end ---------- */
const rest = async () => {
  const q = (await api(barber, "/api/queue")).barbers.find((b) => b.id === place.barber.id);
  return q.queue;
};
if (!place) {
  failed++;
  console.log("FAIL  no barber is free (nobody in line, not on a break), so booking wasn't tested");
} else {
  const id = place.barber.id;
  console.log(`      booking with ${place.barber.name}, ${place.shop.name}`);
  const chair = (name) => barber.locator(".dk-now__name", { hasText: name }).waitFor();
  const steps = [
    ["the barber's screen opens on him", async () => {
      await barber.goto(`${site}/login`);
      await login(barber, place.phone, logins[place.phone]);
      await at(barber, "/dashboard");
      await barber.waitForSelector(".dk-acts");
      if (await barber.locator(".dk-switch button").count()) await barber.locator(".dk-switch button").nth(place.index).click();
    }],
    ["undo takes back a customer added by mistake", async () => {
      await barber.click(".dk-act--add");
      await barber.click(".dk-undo__bar button");
      await barber.waitForFunction(() => !document.querySelector(".dk-now__name"));
      must(!(await rest()).length, "someone is still in line");
    }],
    ["break stops the clock, and he comes back", async () => {
      await barber.locator(".dk-split .dk-later").click();
      await barber.locator(".dk-mins button").first().click();
      await barber.waitForSelector(".dk-now--break");
      await guest.goto(`${site}/barbers/${id}`);
      await sees(guest, "استراحة");
      await barber.click(".dk-act--next");
      await barber.waitForFunction(() => !document.querySelector(".dk-now--break"));
    }],
    ["the customer books from home, and can't book twice", async () => {
      await customer.goto(`${site}/barbers/${id}/join`);
      await submit(customer);
      await at(customer, /^\/my-turn\/\d+$/);
      await customer.goto(`${site}/barbers/${id}/join`);
      await submit(customer);
      await customer.waitForSelector(".dk-note a[href='/my-turn']");
      await customer.goto(`${site}/my-turn`);
      await at(customer, /^\/my-turn\/\d+$/);
    }],
    ["a guest books from the shop's code, without an account", async () => {
      await guest.goto(`${site}/barbers/${id}/join?here=1`);
      await submit(guest);
      await guest.waitForSelector(".invalid-feedback");
      await guest.fill("#join-name", "Guest Check");
      await guest.fill("#join-phone", "01000000091");
      await submit(guest);
      await at(guest, /^\/my-turn\/\d+$/);
    }],
    ["the barber sees both without refreshing, with WhatsApp and call buttons", async () => {
      await sees(barber, "Dorak Check");
      await sees(barber, "Guest Check");
      must((await barber.locator("a[href^='https://wa.me/201000000090']").count()) > 0, "no WhatsApp link");
      must((await barber.locator("a[href='tel:01000000090'], a[href='tel:+201000000090']").count()) > 0, "no call link");
    }],
    ["push back moves the first one down a place", async () => {
      await barber.locator(".dk-waiting .dk-later").first().click();
      await barber.waitForFunction(() => document.querySelector(".dk-waiting li")?.innerText.includes("Guest Check"));
      await barber.locator(".dk-waiting .dk-later").first().click();
      await barber.waitForFunction(() => document.querySelector(".dk-waiting li")?.innerText.includes("Dorak Check"));
    }],
    ["the customer says he's coming", async () => {
      await customer.reload();
      await customer.click(".dk-ask__yes");
      await customer.waitForFunction(() => !document.querySelector(".dk-ask"));
    }],
    ["Next seats him, undo takes it back, Next again", async () => {
      await barber.click(".dk-act--next");
      await chair("Dorak Check");
      await barber.click(".dk-undo__bar button");
      await barber.waitForFunction(() => !document.querySelector(".dk-now__name"));
      await barber.click(".dk-act--next");
      await chair("Dorak Check");
      await customer.reload();
      await customer.waitForSelector(".dk-ticket .dk-chair .dk-person--you");
    }],
    ["the guest leaves the line", async () => {
      await guest.click("button.dk-danger");
      await guest.waitForSelector(".dk-ticket--past");
      await barber.waitForFunction(() => !document.querySelector("main").innerText.includes("Guest Check"));
    }],
    ["Finish empties the chair", async () => {
      await barber.click(".dk-act--next");
      await barber.waitForFunction(() => !document.querySelector(".dk-now__name"));
    }],
    ["the customer posts a review, it shows, and he deletes it", async () => {
      await customer.reload();
      await customer.locator(".dk-rate label").nth(4).click();
      await customer.fill("#review-comment", "Dorak check review");
      await submit(customer);
      await customer.waitForSelector(".dk-note button.dk-danger");
      const other = await customer.context().newPage();
      await other.goto(`${site}/barbers/${id}`);
      await sees(other, "Dorak check review");
      await other.close();
      await customer.click(".dk-note button.dk-danger");
      await customer.waitForSelector(".dk-rate");
      const page = await (await customer.request.get(`${site}/api/barber?id=${id}`)).text();
      must(!page.includes("Dorak check review"), "the review is still there");
    }],
    ["the visit is in his account, and he can book the same again", async () => {
      await customer.goto(`${site}/account`);
      await customer.waitForSelector("main ul.dk-list li");
      await customer.goto(`${site}/my-turn`);
      await customer.locator("main button, main a", { hasText: "احجز دورك" }).first().waitFor();
    }],
    ["what happened today is listed", async () => {
      await barber.locator("details.dk-more summary").click();
      await sees(barber, "Dorak Check");
    }],
  ];
  for (const [what, work] of steps) if (!(await check(what, work))) break; // later steps build on earlier ones
  // Whatever happened above, nobody made up stays in line.
  await check("nobody made up is left in his line", async () => {
    for (const e of await rest()) {
      if (!["Dorak Check", "Guest Check"].includes(e.customerName)) continue;
      await api(barber, "/api/queue/update", { entryId: e.id, status: e.status === "in_chair" ? "served" : "no_show" });
      console.log(`      removed ${e.customerName}`);
    }
    must(!(await rest()).some((e) => ["Dorak Check", "Guest Check"].includes(e.customerName)), "someone is still there");
    const { barbers } = await api(barber, "/api/queue");
    if (barbers.find((b) => b.id === id).onBreak) await api(barber, "/api/queue/resume", { barberId: id });
  });
}
await check("the customer logs out in one click", async () => {
  await customer.click(".dk-top__auth");
  await at(customer, "/login");
});

/* ---------- the owner's area ---------- */
if (settings && !open) console.log("skip  settings: every shop already has a PIN");
else if (settings) {
  const owner = await person();
  let before = null;
  await check("choosing a PIN, a wrong PIN, then the right one", async () => {
    await owner.goto(`${site}/dashboard/manage`);
    await login(owner, open.phone, logins[open.phone]);
    await owner.fill("#pin-password", logins[open.phone]);
    await owner.fill("#new-pin", "2468");
    await submit(owner);
    await owner.waitForSelector("#opens");
    await owner.locator(".dk-under button").last().click();
    await owner.fill("#pin", "1111");
    await submit(owner);
    await owner.waitForSelector(".invalid-feedback");
    await owner.fill("#pin", "2468");
    await submit(owner);
    await owner.waitForSelector("#opens");
    before = await api(owner, "/api/manage/shop");
  });
  if (before) {
    const { shop } = before;
    const first = before.barbers[0];
    const service = first.services[0];
    const saved = (n = 0) => owner.locator("section .dk-note").nth(n).waitFor();
    const now = () => api(owner, "/api/manage/shop");
    await check("hours change", async () => {
      await owner.selectOption("#opens", String(shop.opensMin === 600 ? 630 : 600));
      await owner.locator("section form button[type=submit]").first().click();
      await saved();
      must((await now()).shop.opensMin !== shop.opensMin, "not saved");
    });
    await check("address changes, and customers see it", async () => {
      await owner.fill("#addr-ar", "عنوان للتجربة");
      await owner.locator("section form button[type=submit]").nth(1).click();
      await saved(1);
      await guest.goto(`${site}/shop/${shop.id}`);
      await sees(guest, "عنوان للتجربة");
    });
    const card = owner.locator("details.dk-man").first();
    await check("a price changes, and customers see it", async () => {
      await card.locator("summary").click();
      await card.locator(".dk-fold > button").first().click();
      await card.locator("input[id$=-price]").fill("777");
      await card.locator(".dk-fold form button[type=submit]").click();
      await owner.waitForFunction(() => document.querySelector("details.dk-man").innerText.includes("٧٧٧"));
      await guest.goto(`${site}/barbers/${first.id}`);
      await sees(guest, "٧٧٧");
    });
    await check("a photo goes up, customers see it, and it comes off", async () => {
      if (first.photos.length >= before.maxPhotos) return { skip: "his photos are full" };
      const png = Buffer.from(await owner.evaluate(() => {
        const c = document.createElement("canvas");
        c.width = 1600;
        c.height = 1200;
        const x = c.getContext("2d");
        for (let i = 0; i < 400; i++) {
          x.fillStyle = `hsl(${i * 7} 70% 50%)`;
          x.fillRect((i % 20) * 80, Math.floor(i / 20) * 60, 80, 60);
        }
        return c.toDataURL("image/png").split(",")[1];
      }), "base64");
      await card.locator("input[type=file]").setInputFiles({ name: "check.png", mimeType: "image/png", buffer: png });
      await card.locator(".dk-photos--edit li").nth(first.photos.length).waitFor();
      await guest.goto(`${site}/barbers/${first.id}`);
      await guest.waitForFunction(() => [...document.images].some((i) => i.naturalWidth > 100));
      await card.locator(".dk-photos__x").last().click();
      await owner.waitForFunction((n) => document.querySelectorAll("details.dk-man:first-of-type .dk-photos--edit li").length === n, first.photos.length);
    });
    await check("a new barber joins the list, and is removed", async () => {
      const { id } = await api(owner, "/api/manage/barber", { nameAr: "حلاق تجربة", name: "Check Barber", specialtyAr: "تجربة", years: 3 });
      await guest.goto(`${site}/shop/${shop.id}`);
      await sees(guest, "حلاق تجربة");
      await api(owner, "/api/manage/barber/remove", { id });
      must(!(await now()).barbers.some((b) => b.id === id), "still there");
    });
    await check("the numbers open for 7, 30 and 90 days", async () => {
      await owner.locator(".dk-tabs a").last().click();
      await owner.waitForSelector(".dk-nums");
      for (let i = 0; i < 3; i++) {
        await owner.locator(".dk-switch").first().locator("button").nth(i).click();
        await owner.waitForSelector(".dk-nums");
      }
    });
    await check("everything is put back", async () => {
      await api(owner, "/api/manage/hours", { opensMin: shop.opensMin, closesMin: shop.closesMin, daysOff: shop.daysOff });
      await api(owner, "/api/manage/address", { addressAr: shop.addressAr ?? shop.address, address: shop.address });
      await api(owner, "/api/manage/service", { ...service, nameAr: service.nameAr ?? service.name, barberId: first.id });
      const after = await now();
      must(JSON.stringify(after) === JSON.stringify(before), "something is different from before");
    });
  }
}

await check("no errors on any page", async () => must(!problems.length, problems.slice(0, 5).join("; ")));
await browser.close();
console.log(failed ? `\n${failed} failed` : "\nEverything works");
process.exit(failed ? 1 : 0);
