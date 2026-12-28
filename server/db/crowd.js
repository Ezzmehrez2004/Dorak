/*
 * DEMO SITE ONLY: invented customers, so the made-up shops look and move like
 * busy ones. During opening hours most barbers have a line; it moves when a
 * haircut's time is up, and somebody new walks in every few minutes. Two
 * barbers are left out, to show an empty line.
 *
 * It gives way to people: nothing moves by itself for a while after the
 * barber taps something, and real customers are never touched or overtaken.
 * The invented ones have no phone number, so nobody can call or message a
 * stranger by mistake; that and the missing account is how they are told apart.
 */
import { shopState } from "../../shared/hours.js";
import { withTransaction } from "../src/db.js";
import { applyConfirmationRules, lockBarber, recordEvent } from "../src/services/rules.js";

const MIN = 60 * 1000;
// How many wait for each barber, by his number in db/seed.js.
const LINES = { 1: 4, 2: 2, 3: 3, 5: 5, 6: 2 };
const EVERY = 8 * MIN; // between two people walking in
const HANDS_OFF = 10 * MIN; // after the barber's own tap
const FORGOTTEN = 60 * MIN; // nobody looked at the site for this long: start with a new line
const NAMES = [
  "كريم نبيل", "يوسف عادل", "أحمد سمير", "محمود فتحي", "عمر خالد", "مصطفى هاني", "إسلام فوزي", "طارق جمال",
  "حسام أشرف", "زياد طارق", "سيف رمضان", "علي سمير", "أدهم مجدي", "مروان أيمن", "باسم عزت", "وليد سعد",
  "شادي رؤوف", "هشام منصور", "مازن شريف", "خالد عبد الله", "تامر حسني", "نادر فؤاد", "ياسين علاء", "بلال عمرو",
];
const INVENTED = "user_id IS NULL AND phone IS NULL AND source <> 'barber'";

async function finish(client, e, barberId, now, status = "served") {
  await client.query("UPDATE queue_entries SET status = $2, finished_at = $3 WHERE id = $1", [e.id, status, new Date(now)]);
  await recordEvent(client, { entryId: e.id, barberId, actor: "system", action: status === "served" ? "served" : "left", at: now });
}
async function seat(client, e, barberId, now, startedAt = now) {
  await client.query("UPDATE queue_entries SET status = 'in_chair', started_at = $2 WHERE id = $1", [e.id, new Date(startedAt)]);
  await recordEvent(client, { entryId: e.id, barberId, actor: "system", action: "seated", at: startedAt });
}

async function walkIn(client, barberId, at) {
  const { rows: services } = await client.query("SELECT id FROM services WHERE barber_id = $1 AND active ORDER BY id", [barberId]);
  if (!services.length) return null;
  const { rows: used } = await client.query("SELECT customer_name FROM queue_entries WHERE status IN ('waiting', 'in_chair')");
  const free = NAMES.filter((n) => !used.some((u) => u.customer_name === n));
  const any = (list) => list[Math.floor(Math.random() * list.length)];
  const source = Math.random() < 0.5 ? "qr" : "web";
  const { rows } = await client.query(
    `INSERT INTO queue_entries (barber_id, service_id, customer_name, type, joined_at, source, confirmed_at)
     VALUES ($1, $2, $3, 'walk_in', $4, $5, $6) RETURNING id`,
    [barberId, any(services).id, any(free.length ? free : NAMES), new Date(at), source, source === "qr" ? new Date(at) : null],
  );
  await recordEvent(client, { entryId: rows[0].id, barberId, actor: "customer", action: "joined", details: { type: "walk_in", priorityFee: 0, source }, at });
  return rows[0];
}

async function moveLine(client, barberId, size, now) {
  const barber = await lockBarber(client, barberId);
  if (!barber?.active || barber.break_started_at) return;
  const { rows: hours } = await client.query('SELECT opens_min AS "opensMin", closes_min AS "closesMin", days_off AS "daysOff" FROM shops WHERE id = $1', [barber.shop_id]);
  const { open } = shopState(hours[0], now);

  const line = async () =>
    (
      await client.query(
        `SELECT e.id, e.status, e.started_at, e.paused_ms, e.source, e.confirmed_at, e.confirm_requested_at, s.duration, (${INVENTED}) AS invented
           FROM queue_entries e JOIN services s ON s.id = e.service_id
          WHERE e.barber_id = $1 AND e.status IN ('waiting', 'in_chair') ORDER BY (e.status = 'in_chair') DESC, (e.type = 'priority') DESC, e.joined_at`,
        [barberId],
      )
    ).rows;
  const { rows: seen } = await client.query(
    `SELECT (SELECT MAX(joined_at) FROM queue_entries WHERE barber_id = $1 AND ${INVENTED}) AS came,
            (SELECT MAX(created_at) FROM queue_events WHERE barber_id = $1 AND actor = 'owner') AS tapped`,
    [barberId],
  );
  const { came, tapped } = seen[0];
  if (now - (tapped ?? 0) < HANDS_OFF) return;

  let people = await line();
  if (people.every((e) => e.invented) && now - (came ?? 0) > FORGOTTEN) {
    for (const e of people) await finish(client, e, barberId, now, e.status === "in_chair" ? "served" : "cancelled");
    if (!open) return;
    for (let i = size; i >= 0; i--) {
      const e = await walkIn(client, barberId, now - (2 + i * 7) * MIN);
      if (e && i === size) await seat(client, e, barberId, now, now - 6 * MIN);
    }
  } else {
    const [chair] = people;
    if (chair?.status === "in_chair" && chair.invented && now - chair.started_at - chair.paused_ms > chair.duration * MIN) await finish(client, chair, barberId, now);
    people = await line();
    if (people[0]?.status === "waiting" && people[0].invented) await seat(client, people[0], barberId, now);
    const waiting = (await line()).filter((e) => e.status === "waiting");
    if (open && waiting.length < size && now - (came ?? 0) >= EVERY) await walkIn(client, barberId, now);
  }

  await applyConfirmationRules(client, barberId, now);
  // Asked "on your way?" a couple of minutes ago: they say yes.
  for (const e of await line()) {
    if (!e.invented || e.status !== "waiting" || e.confirmed_at || !e.confirm_requested_at || now - e.confirm_requested_at < 2 * MIN) continue;
    await client.query("UPDATE queue_entries SET confirmed_at = $2 WHERE id = $1", [e.id, new Date(now)]);
    await recordEvent(client, { entryId: e.id, barberId, actor: "customer", action: "confirmed", at: now });
  }
}

// Called while people use the site, at most once a minute (see worker/index.js).
export async function keepBusy(now = Date.now()) {
  for (const [id, size] of Object.entries(LINES)) await withTransaction((client) => moveLine(client, Number(id), size, now));
}
