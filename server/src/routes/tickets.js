/*
 * Customer tickets: join a queue, see a ticket, confirm "on my way", leave.
 * Customers can only see and change their own tickets (checked by user id
 * in the SQL, so another customer's ticket answers 404, not 403, and
 * ticket numbers can't be used to probe who is in which queue).
 */
import { Router } from "express";
import rateLimit from "express-rate-limit";
import { config } from "../config.js";
import { FEATURES, RULES } from "../../../shared/rules.js";
import { shopState } from "../../../shared/hours.js";
import { priorityFee, waitForNewcomer, waitingPriorityCount } from "../../../shared/queue.js";
import { normalizePhone, validateGuest, validateJoin } from "../../../shared/validation.js";
import { pool, withTransaction } from "../db.js";
import { ApiError, assertValid, requireId } from "../errors.js";
import { requireRole, startSession } from "../middleware/auth.js";
import { barberQueue } from "../services/queueData.js";
import { applyConfirmationRules, lockBarber, recordEvent, strikeStatus, sweep } from "../services/rules.js";
import { notifyLine } from "../services/push.js";
import { ticketView } from "../services/views.js";

const router = Router();
const customer = requireRole("customer");

const dateFormat = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Cairo" });

async function ownTicket(db, user, ticketId, lock = false) {
  const id = requireId(ticketId, "Ticket number");
  const { rows } = await db.query(
    `SELECT id, barber_id, status FROM queue_entries WHERE id = $1 AND user_id = $2 ${lock ? "FOR UPDATE" : ""}`,
    [id, user.id],
  );
  if (!rows[0]) throw new ApiError(404, `No ticket #${id} on your account.`);
  return rows[0];
}

// GET /api/ticket?id=
router.get("/ticket", customer, async (req, res, next) => {
  try {
    const ticket = await ownTicket(pool, req.user, req.query.id);
    const now = Date.now();
    await sweep([ticket.barber_id], now);
    res.json(await ticketView(pool, ticket.id, now));
  } catch (err) {
    next(err);
  }
});

// Guests only. Generous, because everyone in a shop may share its Wi-Fi.
const guestLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: config.isTest ? 1000 : 60,
  skip: (req) => !!req.user,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, "Too many attempts. Wait a few minutes and try again.")),
});

const customerOrGuest = (req, res, next) => (req.user ? customer(req, res, next) : next());

// A guest is a customer row without a password, known only to this device's cookie.
async function createGuest(client, body) {
  const phone = normalizePhone(body.phone);
  // Serialize joins with the same number, so two taps can't both get in.
  await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [phone]);
  const active = await client.query("SELECT 1 FROM queue_entries WHERE phone = $1 AND status IN ('waiting', 'in_chair')", [phone]);
  if (active.rowCount) {
    throw new ApiError(409, "This number already has a place in a queue.", { phone: "This number already has a place in a queue." });
  }
  const { rows } = await client.query(
    `INSERT INTO users (role, name, phone, verified) VALUES ('customer', $1, $2, FALSE) RETURNING id, role, name, phone, verified`,
    [String(body.name).trim(), phone],
  );
  return rows[0];
}

// POST /api/queue/join  { barberId, serviceId, type, acceptFee, atShop, name?, phone? }
// name and phone are only read when nobody is logged in.
router.post("/queue/join", customerOrGuest, guestLimiter, async (req, res, next) => {
  try {
    let user = req.user;
    const barberId = requireId(req.body.barberId, "Barber id");
    const now = Date.now();
    // Scanned the code on the wall: they're already here, so never ask "on your way?"
    const atShop = req.body.atShop === true;
    if (req.body.type === "priority" && !FEATURES.priority) throw new ApiError(400, "Priority isn't available right now.");

    const ticket = await withTransaction(async (client) => {
      // Everything below runs while holding this barber's lock, so the
      // priority cap and queue positions can't be raced.
      const barber = await lockBarber(client, barberId);
      if (!barber?.active) throw new ApiError(404, `No barber with id ${barberId}.`);
      const { rows: hours } = await client.query('SELECT opens_min AS "opensMin", closes_min AS "closesMin", days_off AS "daysOff" FROM shops WHERE id = $1', [barber.shop_id]);
      const state = shopState(hours[0], now);
      if (!(atShop ? state.door : state.open)) throw new ApiError(409, "The shop is closed right now.");

      const services = await client.query("SELECT id FROM services WHERE barber_id = $1 AND active", [barberId]);
      assertValid({ ...(user ? {} : validateGuest(req.body)), ...validateJoin(req.body, services.rows.map((s) => s.id)) });
      user ||= await createGuest(client, req.body);

      const active = await client.query(
        `SELECT e.id, b.name FROM queue_entries e JOIN barbers b ON b.id = e.barber_id
          WHERE e.user_id = $1 AND e.status IN ('waiting', 'in_chair')`,
        [user.id],
      );
      if (active.rows[0]) {
        const { id, name } = active.rows[0];
        throw new ApiError(409, `You already have ticket #${id} in ${name}'s queue. Leave that queue first.`);
      }

      const strikes = await strikeStatus(client, user, now);
      if (strikes.blocked && req.body.type !== "priority") {
        throw new ApiError(
          403,
          `After ${strikes.strikes} no-shows, walk-in joining is paused until ${dateFormat.format(new Date(strikes.blockedUntil))}.${FEATURES.priority ? " You can still join as priority." : ""}`,
          FEATURES.priority ? { type: "Walk-in is paused on your account. Choose priority." } : null,
        );
      }

      await applyConfirmationRules(client, barberId, now);
      const queue = await barberQueue(client, barberId, now);
      if (req.body.type === "priority" && waitingPriorityCount(queue) >= RULES.maxPriorityWaiting) {
        throw new ApiError(
          409,
          `${barber.name} already has ${RULES.maxPriorityWaiting} priority customers waiting. Priority opens again when one of them is seated.`,
          { type: "Priority is full right now. Join as walk-in." },
        );
      }

      // The fee is always worked out here; anything the browser sends is ignored.
      const fee = req.body.type === "priority" ? priorityFee(waitForNewcomer(queue, "walk_in", now)) : 0;
      const { rows } = await client.query(
        `INSERT INTO queue_entries (barber_id, service_id, user_id, customer_name, phone, type, priority_fee, joined_at, source, confirmed_at, lang)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
        [barberId, Number(req.body.serviceId), user.id, user.name, user.phone, req.body.type, fee, new Date(now),
          atShop ? "qr" : "web", atShop ? new Date(now) : null, req.body.lang === "en" ? "en" : "ar"],
      );
      const entryId = rows[0].id;
      await recordEvent(client, {
        entryId,
        barberId,
        actor: "customer",
        actorUserId: user.id,
        action: "joined",
        details: { type: req.body.type, priorityFee: fee, source: atShop ? "qr" : "web" },
        at: now,
      });
      // Ask right away if they're already near the front.
      await applyConfirmationRules(client, barberId, now);
      return ticketView(client, entryId, now);
    });
    if (!req.user) startSession(res, user);
    res.status(201).json(ticket);
  } catch (err) {
    next(err);
  }
});

// Shared by confirm and leave: lock, check the ticket is waiting, change it, log it.
function ticketAction({ action, check, update }) {
  return async (req, res, next) => {
    try {
      const now = Date.now();
      const found = await ownTicket(pool, req.user, req.body.ticketId);
      const result = await withTransaction(async (client) => {
        await lockBarber(client, found.barber_id);
        // Bring the queue up to date first: the deadline may already have passed.
        await applyConfirmationRules(client, found.barber_id, now);
        const ticket = await ownTicket(client, req.user, found.id, true);
        if (ticket.status !== "waiting") throw new ApiError(409, check);
        await client.query(update, [ticket.id, new Date(now)]);
        await recordEvent(client, { entryId: ticket.id, barberId: ticket.barber_id, actor: "customer", actorUserId: req.user.id, action, at: now });
        return ticketView(client, ticket.id, now);
      });
      if (action === "left") await notifyLine(found.barber_id); // everyone behind moved up
      res.json(result);
    } catch (err) {
      next(err);
    }
  };
}

// POST /api/queue/confirm  { ticketId }: "I'm on my way"
router.post(
  "/queue/confirm",
  customer,
  ticketAction({
    action: "confirmed",
    check: "Only waiting tickets can be confirmed.",
    update: "UPDATE queue_entries SET confirmed_at = $2 WHERE id = $1",
  }),
);

// POST /api/queue/leave  { ticketId }: cancel without a strike
router.post(
  "/queue/leave",
  customer,
  ticketAction({
    action: "left",
    check: "Only waiting tickets can be cancelled.",
    update: "UPDATE queue_entries SET status = 'cancelled', finished_at = $2 WHERE id = $1",
  }),
);

export { ownTicket };
export default router;
