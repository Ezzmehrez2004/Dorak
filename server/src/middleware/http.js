import crypto from "node:crypto";
import { ApiError } from "../errors.js";
import { log } from "../logger.js";

/*
 * Gives every request an id (also sent back as X-Request-Id) and logs one
 * line when it finishes: method, path, status, time and user id.
 * Bodies, query strings, cookies and headers are never logged, so
 * passwords, codes and tokens can't end up in the logs.
 */
export function requestLogger(req, res, next) {
  req.id = crypto.randomUUID();
  res.setHeader("X-Request-Id", req.id);
  const started = process.hrtime.bigint();
  res.on("finish", () => {
    const ms = Number(process.hrtime.bigint() - started) / 1e6;
    const level = res.statusCode >= 500 ? "error" : res.statusCode >= 400 ? "warn" : "info";
    log[level]("request", {
      reqId: req.id,
      method: req.method,
      path: req.originalUrl.split("?")[0],
      status: res.statusCode,
      ms: Math.round(ms),
      userId: req.user?.id ?? null,
    });
  });
  next();
}

/*
 * State-changing requests must send JSON. A cross-site HTML form can't
 * send application/json without a CORS preflight, and the CORS allowlist
 * refuses unknown origins, so this blocks CSRF on cookie-authenticated routes.
 */
export function requireJson(req, res, next) {
  if (["POST", "PUT", "PATCH"].includes(req.method) && !req.is("application/json")) {
    return next(new ApiError(415, "Send the request body as JSON (Content-Type: application/json)."));
  }
  next();
}

export function notFound(req, res, next) {
  next(new ApiError(404, `Unknown endpoint ${req.method} ${req.path}`));
}

// Postgres error codes we turn into clear 4xx answers.
const PG_CONFLICTS = {
  one_active_ticket_per_user: "You already have an active ticket. Leave that queue first.",
  one_in_chair_per_barber: "Finish the customer in the chair before seating the next one.",
  reviews_queue_entry_id_key: "This visit already has a review.",
  one_account_per_phone: "An account with this number already exists.",
  users_phone_key: "An account with this number already exists.",
};

/*
 * Central error handler. Known errors get their status and message.
 * Anything unexpected is logged in full on the server, but the client
 * only gets a generic message and the request id, never a stack trace.
 */
// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  if (err.type === "entity.parse.failed") err = new ApiError(400, "The request body is not valid JSON.");
  if (err.type === "entity.too.large") err = new ApiError(413, "The request body is too large.");
  if (err.code === "23505" && PG_CONFLICTS[err.constraint]) err = new ApiError(409, PG_CONFLICTS[err.constraint]);

  if (err instanceof ApiError) {
    const body = { error: { message: err.message, requestId: req.id } };
    if (err.fields) body.error.fields = err.fields;
    return res.status(err.status).json(body);
  }

  log.error("Unhandled error", { reqId: req.id, path: req.originalUrl.split("?")[0], error: err.message, stack: err.stack });
  res.status(500).json({ error: { message: "Something went wrong on the server. Try again.", requestId: req.id } });
}
