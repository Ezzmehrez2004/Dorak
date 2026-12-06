/*
 * Shop dashboard: owner accounts only, and only their own shop. The shop
 * comes from the logged-in account, never from the request, so an owner
 * can't open or change another shop's queue by editing an id.
 */
import { Router } from "express";
import { pool, withTransaction } from "../db.js";
import { ApiError, requireId } from "../errors.js";
import { requireRole } from "../middleware/auth.js";
import { lockBarber, recordEvent, sweep } from "../services/rules.js";
import { barberSummaries, confirmState, eventView, publicQueueEntry } from "../services/views.js";
import { maskName } from "../../../shared/queue.js";

const router = Router();
const owner = requireRole("owner");

// GET /api/queue: every barber's live queue in the owner's shop, plus recent activity.
router.get("/queue", owner, async (req, res, next) => {
  try {
    const shopId = req.user.shop_id;
    const now = Date.now();
    const shop = await pool.query("SELECT id, name, area, address, hours FROM shops WHERE id = $1", [shopId]);
    if (!shop.rows[0]) throw new ApiError(404, `No shop with id ${shopId}.`);

    const ids = await pool.query("SELECT id FROM barbers WHERE shop_id = $1", [shopId]);
    await sweep(ids.rows.map((r) => r.id), now);

    const [list, served, activity] = await Promise.all([
      barberSummaries(pool, { shopId }, now),
      pool.query(
        `SELECT e.barber_id, COUNT(*) AS n FROM queue_entries e JOIN barbers b ON b.id = e.barber_id
          WHERE b.shop_id = $1 AND e.status = 'served' AND e.finished_at >= date_trunc('day', now() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'
          GROUP BY e.barber_id`,
        [shopId],
      ),
      pool.query(
        `SELECT ev.*, e.customer_name, b.name AS barber_name
           FROM queue_events ev
           JOIN queue_entries e ON e.id = ev.entry_id
           JOIN barbers b ON b.id = ev.barber_id
          WHERE b.shop_id = $1
          ORDER BY ev.id DESC LIMIT 30`,
        [shopId],
      ),
    ]);
    const servedBy = new Map(served.rows.map((r) => [r.barber_id, r.n]));

    res.json({
      shop: shop.rows[0],
      barbers: list.map(({ summary, queue }) => ({
        ...summary,
        queue: queue.map((e) => ({
          ...publicQueueEntry(e),
          customerName: e.customerName,
          phoneEnding: e.phone.slice(-3),
          confirm: confirmState(e, now),
        })),
        servedToday: servedBy.get(summary.id) || 0,
      })),
      activity: activity.rows.map(eventView),
    });
  } catch (err) {
    next(err);
  }
});

// Allowed dashboard moves: waiting -> in chair or no-show; in chair -> served.
const TRANSITIONS = {
  waiting: { in_chair: "seated", no_show: "no_show" },
  in_chair: { served: "served" },
};

// POST /api/queue/update  { entryId, status }
router.post("/queue/update", owner, async (req, res, next) => {
  try {
    const id = requireId(req.body.entryId, "Ticket number");
    const now = Date.now();
    const notFound = new ApiError(404, `No ticket #${id} in your shop.`);

    const found = await pool.query(
      `SELECT e.barber_id FROM queue_entries e JOIN barbers b ON b.id = e.barber_id WHERE e.id = $1 AND b.shop_id = $2`,
      [id, req.user.shop_id],
    );
    if (!found.rows[0]) throw notFound;

    const result = await withTransaction(async (client) => {
      const barberId = found.rows[0].barber_id;
      await lockBarber(client, barberId);
      const { rows } = await client.query("SELECT * FROM queue_entries WHERE id = $1 FOR UPDATE", [id]);
      const entry = rows[0];
      if (!entry) throw notFound;

      const action = TRANSITIONS[entry.status]?.[req.body.status];
      if (!action) {
        if (!["in_chair", "served", "no_show"].includes(req.body.status)) {
          throw new ApiError(400, 'Status must be "in_chair", "served" or "no_show".');
        }
        throw new ApiError(409, `Ticket #${id} is ${entry.status.replace("_", " ")}, so it can't be marked ${req.body.status.replace("_", " ")}.`);
      }

      if (req.body.status === "in_chair") {
        const busy = await client.query("SELECT 1 FROM queue_entries WHERE barber_id = $1 AND status = 'in_chair'", [barberId]);
        if (busy.rowCount) throw new ApiError(409, "Finish the customer in the chair before seating the next one.");
        await client.query("UPDATE queue_entries SET status = 'in_chair', started_at = $2 WHERE id = $1", [id, new Date(now)]);
      } else {
        await client.query("UPDATE queue_entries SET status = $2, finished_at = $3 WHERE id = $1", [id, req.body.status, new Date(now)]);
      }
      await recordEvent(client, { entryId: id, barberId, actor: "owner", actorUserId: req.user.id, action, at: now });
      return { id, status: req.body.status, customerName: maskName(entry.customer_name) };
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
