// Verified reviews: only the customer of a served visit can post one, and only they can delete it.
import { Router } from "express";
import { maskName } from "../../../shared/queue.js";
import { validateReview } from "../../../shared/validation.js";
import { pool } from "../db.js";
import { ApiError, assertValid, requireId } from "../errors.js";
import { requireRole } from "../middleware/auth.js";
import { reviewView } from "./browse.js";
import { ownTicket } from "./tickets.js";

const router = Router();
router.use(requireRole("customer"));

// POST /api/reviews  { ticketId, rating, comment }
router.post("/", async (req, res, next) => {
  try {
    const ticket = await ownTicket(pool, req.user, req.body.ticketId);
    if (ticket.status !== "served") throw new ApiError(403, "Reviews open after the barber marks your visit as served.");
    assertValid(validateReview(req.body));
    // The unique index on queue_entry_id turns a second review into a 409.
    const { rows } = await pool.query(
      `INSERT INTO reviews (queue_entry_id, barber_id, customer_name, rating, comment)
       VALUES ($1, $2, $3, $4, $5) RETURNING *`,
      [ticket.id, ticket.barber_id, maskName(req.user.name), Number(req.body.rating), String(req.body.comment ?? "").trim()],
    );
    res.status(201).json(reviewView(rows[0]));
  } catch (err) {
    next(err);
  }
});

// DELETE /api/reviews/:id : remove your own review.
router.delete("/:id", async (req, res, next) => {
  try {
    const id = requireId(req.params.id, "Review id");
    const { rowCount } = await pool.query(
      `DELETE FROM reviews r USING queue_entries e
        WHERE r.id = $1 AND e.id = r.queue_entry_id AND e.user_id = $2`,
      [id, req.user.id],
    );
    if (!rowCount) throw new ApiError(404, `No review #${id} on your account.`);
    res.status(204).end();
  } catch (err) {
    next(err);
  }
});

export default router;
