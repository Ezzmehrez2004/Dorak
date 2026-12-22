/*
 * Copying the whole database out and in, for backups and for moving house.
 * Exists only when ADMIN_TOKEN is set (32+ characters); without it these
 * addresses answer 404 like any unknown one. See scripts/backup.mjs.
 *
 * GET  /api/admin/export?table=&after=   a page of rows, oldest first
 * POST /api/admin/import { begin: true } EMPTIES EVERYTHING, then
 *      { table, rows } for each page, in the order of `tables`
 */
import crypto from "node:crypto";
import { Router } from "express";
import { TABLES, wipe } from "../../db/schema.js";
import { config } from "../config.js";
import { pool, withTransaction } from "../db.js";
import { ApiError } from "../errors.js";
import { log } from "../logger.js";
import { limitTries } from "../middleware/limit.js";

const router = Router();
const digest = (v) => crypto.createHash("sha256").update(String(v ?? "")).digest();

const wrongToken = limitTries("admin", 10, 15);
router.use((req, res, next) => {
  if (!config.adminToken) return next(new ApiError(404, `Unknown endpoint ${req.method} ${req.originalUrl.split("?")[0]}`));
  if (crypto.timingSafeEqual(digest(req.get("X-Admin-Token")), digest(config.adminToken))) return next();
  return wrongToken(req, res, (err) => next(err ?? new ApiError(403, "Wrong or missing admin token.")));
});

const known = (table) => {
  if (!TABLES.includes(table)) throw new ApiError(400, "No such table.");
  return table;
};

router.get("/export", async (req, res, next) => {
  try {
    if (!req.query.table) return res.json({ tables: TABLES });
    const table = known(req.query.table);
    const size = table === "barber_photos" ? 5 : 500;
    const { rows } = await pool.query(`SELECT rowid AS _at, * FROM ${table} WHERE rowid > $1 ORDER BY rowid LIMIT $2`, [Number(req.query.after) || 0, size]);
    const last = rows.length === size ? rows[rows.length - 1]._at : null;
    res.json({
      after: last,
      rows: rows.map(({ _at, ...row }) => Object.fromEntries(Object.entries(row).map(([k, v]) => [k, Buffer.isBuffer(v) ? { base64: v.toString("base64") } : v]))),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/import", async (req, res, next) => {
  try {
    if (req.body.begin === true) {
      await withTransaction(wipe);
      log.warn("Database emptied for an import", { reqId: req.id });
      return res.json({ tables: TABLES });
    }
    const table = known(req.body.table);
    if (!Array.isArray(req.body.rows)) throw new ApiError(400, "Send the rows as a list.");
    await withTransaction(async (client) => {
      const { rows: info } = await client.query("SELECT name FROM pragma_table_info($1)", [table]);
      const columns = new Set(info.map((c) => c.name));
      for (const row of req.body.rows) {
        const entries = Object.entries(row).filter(([k]) => columns.has(k));
        await client.query(
          `INSERT INTO ${table} (${entries.map(([k]) => k).join(", ")}) VALUES (${entries.map((_, i) => `$${i + 1}`).join(", ")})`,
          entries.map(([, v]) => (typeof v?.base64 === "string" ? Buffer.from(v.base64, "base64") : v)),
        );
      }
    });
    res.json({ added: req.body.rows.length });
  } catch (err) {
    next(err);
  }
});

export default router;
