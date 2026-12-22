/*
 * Turn notifications over Web Push: free, no app needed. The server signs
 * each message and hands it to the phone maker's push service.
 *
 * Nothing here may break the queue: a failed message is logged and
 * dropped, and the live page always shows the truth.
 */
import { orderQueue } from "../../../shared/queue.js";
import { FEATURES, RULES } from "../../../shared/rules.js";
import { pool } from "../db.js";
import { log } from "../logger.js";
import { activeEntriesByBarber } from "./queueData.js";

// Loaded only when notifications are on.
const webPush = async () => (await import("web-push")).default;

// Tests replace this to look at what would be sent.
export const transport = { send: async (sub, payload, options) => (await webPush()).sendNotification(sub, payload, options) };

/*
 * The browser gives us the address to post to, so only the real push
 * services are accepted. Otherwise anyone could make this server call any URL.
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^(.+\.)?push\.services\.mozilla\.com$/, /^(.+\.)?push\.apple\.com$/, /^(.+\.)?notify\.windows\.com$/];
export function isPushEndpoint(value) {
  try {
    const url = new URL(String(value));
    return url.protocol === "https:" && !url.port && PUSH_HOSTS.some((re) => re.test(url.hostname));
  } catch {
    return false;
  }
}

// The key pair is made once and kept in the database, so there is nothing to set up.
let keysPromise = null;
export function vapidKeys() {
  keysPromise ||= (async () => {
    await pool.query("INSERT INTO app_settings (key, value) VALUES ('vapid', $1) ON CONFLICT (key) DO NOTHING", [JSON.stringify((await webPush()).generateVAPIDKeys())]);
    const { rows } = await pool.query("SELECT value FROM app_settings WHERE key = 'vapid'");
    return rows[0].value;
  })().catch((err) => {
    keysPromise = null;
    throw err;
  });
  return keysPromise;
}
export const forgetKeys = () => { keysPromise = null; };

const TEXT = {
  ar: {
    welcome: ["تمام، هننبهك", "هنبعتلك هنا لما دورك يقرب."],
    ask: ["دورك قرّب. إنت جاي؟", (b) => `قدامك واحد بس عند ${b}. رد عشان مكانك ميروحش.`],
    near: ["دورك قرّب", (b) => `إنت اللي بعده عند ${b}.`],
    go: ["الكرسي فاضي، ادخل", (b) => `${b} مستنيك.`],
    turn: ["دورك جه", (b) => `${b} مستنيك على الكرسي.`],
    moved: ["رجعت لآخر الدور", () => "مردتش علينا. المرة الجاية الدور هيضيع."],
    lost: ["الدور فاتك", () => "مردتش مرتين. تقدر تحجز تاني."],
    yes: "أيوه، جاي",
    confirmed: "الحلاق عارف إنك جاي.",
  },
  en: {
    welcome: ["All set", "We'll tell you here when your turn is close."],
    ask: ["Almost your turn. Are you coming?", (b) => `One person ahead of you at ${b}. Answer to keep your place.`],
    near: ["Almost your turn", (b) => `You're next with ${b}.`],
    go: ["The chair is free, go in", (b) => `${b} is ready for you.`],
    turn: ["It's your turn", (b) => `${b} is ready for you.`],
    moved: ["You moved to the back", () => "We didn't hear from you. Next time you lose your turn."],
    lost: ["You missed your turn", () => "No answer twice. You can join again."],
    yes: "Yes, I'm coming",
    confirmed: "The barber knows you're coming.",
  },
};

async function deliver(subs, kind, { barber = null, ticketId = null } = {}) {
  if (!subs.length) return;
  const keys = await vapidKeys();
  await Promise.all(
    subs.map(async (s) => {
      const t = TEXT[s.lang] || TEXT.ar;
      const [title, body] = t[kind];
      const name = barber && (s.lang === "ar" ? barber.name_ar || barber.name : barber.name);
      const payload = JSON.stringify({
        title,
        body: typeof body === "function" ? body(name) : body,
        lang: s.lang,
        tag: ticketId ? `turn-${ticketId}` : "dorak", // a newer message replaces the older one
        url: ticketId ? `/my-turn/${ticketId}` : "/my-turn",
        ...(kind === "ask" ? { ticketId, yes: t.yes, confirmed: t.confirmed } : {}),
      });
      try {
        await transport.send({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, {
          vapidDetails: { subject: "https://dorak-barber.vercel.app", publicKey: keys.publicKey, privateKey: keys.privateKey },
          TTL: RULES.confirmWindowMinutes * 60, // too late to be useful after that
          urgency: "high",
          timeout: 4000,
        });
      } catch (err) {
        // 404 and 410: the person turned notifications off or removed the site.
        if (err.statusCode === 404 || err.statusCode === 410) await pool.query("DELETE FROM push_subscriptions WHERE id = $1", [s.id]);
        else log.warn("Notification not delivered", { status: err.statusCode, error: err.message });
      }
    }),
  );
}

// What each ticket should have been told by now. The token names the message once.
function due(ordered, lost) {
  const out = [];
  ordered.forEach((e, ahead) => {
    if (!e.userId) return;
    if (e.status === "in_chair") return out.push({ entry: e, kind: "turn", token: "turn" });
    if (ahead <= RULES.confirmWhenPeopleAhead) {
      const kind = !e.confirmedAt ? "ask" : ahead === 0 ? "go" : "near";
      // Being at the front of an empty chair is news even after "you're next".
      out.push({ entry: e, kind, token: kind === "go" ? `go:${e.movedBack}` : `near:${e.movedBack}` });
    } else if (e.movedBack > 0) out.push({ entry: e, kind: "moved", token: `moved:${e.movedBack}` });
    return undefined;
  });
  lost.forEach((r) => out.push({ entry: { id: r.id, userId: r.user_id }, kind: "lost", token: "lost" }));
  return out;
}

async function dueFor(barberId) {
  const [byBarber, lost] = await Promise.all([
    activeEntriesByBarber(pool, [barberId]),
    pool.query(
      `SELECT id, user_id FROM queue_entries
        WHERE barber_id = $1 AND status = 'no_show' AND moved_back >= $2 AND user_id IS NOT NULL
          AND finished_at > $3`,
      [barberId, RULES.maxMoveBacks, Date.now() - 10 * 60 * 1000],
    ),
  ]);
  return due(orderQueue(byBarber.get(barberId) || []), lost.rows);
}

// Marks a message as sent; false if someone else already did.
async function claim(entryId, token) {
  const { rowCount } = await pool.query(
    "UPDATE queue_entries SET push_sent = json_insert(push_sent, '$[#]', $2) WHERE id = $1 AND $2 NOT IN (SELECT value FROM json_each(push_sent))",
    [entryId, token],
  );
  return rowCount === 1;
}

// Call after any change to a barber's line. Never throws.
export async function notifyLine(barberId) {
  if (!FEATURES.push) return;
  try {
    const messages = await dueFor(barberId);
    if (!messages.length) return;
    const { rows: subs } = await pool.query("SELECT * FROM push_subscriptions WHERE user_id IN (SELECT value FROM json_each($1))", [messages.map((m) => m.entry.userId)]);
    if (!subs.length) return;
    const { rows } = await pool.query("SELECT name, name_ar FROM barbers WHERE id = $1", [barberId]);
    await Promise.all(
      messages.map(async (m) => {
        const mine = subs.filter((s) => s.user_id === m.entry.userId);
        if (mine.length && (await claim(m.entry.id, m.token))) await deliver(mine, m.kind, { barber: rows[0], ticketId: m.entry.id });
      }),
    );
  } catch (err) {
    log.error("Notifying a line failed", { barberId, error: err.message });
  }
}

// Just turned on: say so once, and skip what the open page already shows.
export async function welcome(userId, endpoint) {
  try {
    const { rows: tickets } = await pool.query("SELECT DISTINCT barber_id FROM queue_entries WHERE user_id = $1 AND status IN ('waiting', 'in_chair')", [userId]);
    for (const { barber_id: barberId } of tickets) {
      for (const m of await dueFor(barberId)) if (m.entry.userId === userId) await claim(m.entry.id, m.token);
    }
    const { rows } = await pool.query("SELECT * FROM push_subscriptions WHERE endpoint = $1", [endpoint]);
    await deliver(rows, "welcome");
  } catch (err) {
    log.error("Welcome notification failed", { error: err.message });
  }
}
