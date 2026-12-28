/*
 * Copies the barbers' photos from one Dorak site to the test site, for
 * barbers who have none there yet. Barbers are matched by shop and name.
 *
 *   node scripts/copy-photos.mjs <from> <to> logins.json [pin]
 *
 * logins.json: { "01000000011": "password", ... } for the test site's owners.
 */
import fs from "node:fs";

const [from, to, loginsFile, pin = "2468"] = process.argv.slice(2);
if (!/^https?:\/\/(localhost|dorak-test\.)/.test(to ?? "")) throw new Error("Only copies to the test site.");
const logins = JSON.parse(fs.readFileSync(loginsFile, "utf8"));

const read = async (url, options) => {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`${url} answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res;
};
const source = await (await read(`${from}/api/barbers`)).json();

for (const [phone, password] of Object.entries(logins)) {
  const cookies = new Map();
  const api = async (path, body) => {
    const res = await read(to + path, {
      method: body ? "POST" : "GET",
      headers: { Cookie: [...cookies].map((c) => c.join("=")).join("; "), "Content-Type": "application/json", Origin: to },
      body: body && JSON.stringify(body),
    });
    for (const c of res.headers.getSetCookie()) cookies.set(...c.split(";")[0].split(/=(.*)/s).slice(0, 2));
    return res.json();
  };
  await api("/api/auth/login", { phone, password });
  const state = await api("/api/manage/state");
  const { shop } = await api("/api/queue");
  const wanted = source.filter((b) => b.shop.name === shop.name && b.photos.length);
  if (!wanted.length) {
    console.log(`${shop.name}: no photos to copy`);
    continue;
  }
  if (!state.hasPin) {
    console.log(`${shop.name}: choose an owner PIN there first`);
    process.exitCode = 1;
    continue;
  }
  await api("/api/manage/unlock", { pin });
  const { barbers } = await api("/api/manage/shop");
  for (const b of wanted) {
    const target = barbers.find((x) => x.name === b.name);
    if (!target || target.photos.length) {
      console.log(`${shop.name}, ${b.name}: ${target ? "already has photos" : "not found"}`);
      continue;
    }
    for (const id of b.photos) {
      const data = Buffer.from(await (await read(`${from}/api/photos/${id}`)).arrayBuffer()).toString("base64");
      await api("/api/manage/photo", { barberId: target.id, data });
    }
    console.log(`${shop.name}, ${b.name}: ${b.photos.length} photos copied`);
  }
}
