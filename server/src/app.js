/*
 * Builds the Express app. Kept separate from index.js (which listens on a
 * port) so the integration tests can run the real app in-process.
 */
import path from "node:path";
import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import { config } from "./config.js";
import { pool } from "./db.js";
import { ApiError } from "./errors.js";
import { loadUser } from "./middleware/auth.js";
import { limitRequests } from "./middleware/limit.js";
import { errorHandler, notFound, requestLogger, requireJson } from "./middleware/http.js";
import adminRoutes from "./routes/admin.js";
import authRoutes, { manifestRoute, meRoute } from "./routes/auth.js";
import browseRoutes from "./routes/browse.js";
import dashboardRoutes from "./routes/dashboard.js";
import demoRoutes from "./routes/demo.js";
import manageRoutes from "./routes/manage.js";
import previewRoutes from "./routes/preview.js";
import pushRoutes from "./routes/push.js";
import reviewRoutes from "./routes/reviews.js";
import ticketRoutes from "./routes/tickets.js";

export function createApp() {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", config.trustProxy); // real client IP behind the host's proxy, for rate limits

  app.use(requestLogger);
  app.use(helmet());
  // Only the listed frontend origins may call the API with the session cookie.
  app.use(
    cors({
      origin: (origin, done) => done(null, !origin || config.corsOrigins.includes(origin)),
      credentials: true,
      methods: ["GET", "POST", "DELETE"],
      allowedHeaders: ["Content-Type", "Accept"],
      maxAge: 600,
    }),
  );
  app.use("/api/manage/photo", express.json({ limit: "900kb" })); // a shrunk photo; everything else is tiny
  app.use("/api/admin/import", (req, res, next) => (config.adminToken ? express.json({ limit: "20mb" })(req, res, next) : next()));
  app.use(express.json({ limit: "10kb" }));
  app.use(cookieParser());
  app.use(requireJson);
  app.use("/api", limitRequests(1000, 60 * 1000)); // one address can be a whole shop, or many phones on one mobile network

  // Health check for the hosting platform: also checks the database.
  app.get("/api/health", async (req, res, next) => {
    try {
      await pool.query("SELECT 1");
      res.json({ ok: true });
    } catch (err) {
      next(err);
    }
  });

  app.use(previewRoutes);
  app.use(loadUser);
  app.use("/api/auth", authRoutes);
  app.get("/api/me", ...meRoute);
  app.get("/api/manifest", manifestRoute);
  app.use("/api", browseRoutes);
  app.use("/api/push", pushRoutes);
  app.use("/api/reviews", reviewRoutes);
  app.use("/api", ticketRoutes);
  app.use("/api", dashboardRoutes);
  app.use("/api/manage", manageRoutes);
  app.use("/api/demo", demoRoutes);
  app.use("/api/admin", adminRoutes);

  // Optional: serve the built React site (dist/) from this same server, so
  // one free web service hosts everything. Set STATIC_DIR to enable it.
  if (config.staticDir) {
    const dir = path.resolve(config.staticDir);
    app.use(express.static(dir, { index: false, maxAge: "1h" }));
    // Any other GET outside /api is a React route: send the app.
    app.get(/^\/(?!api(\/|$)).*/, (req, res) => res.sendFile(path.join(dir, "index.html")));
  }

  app.use(notFound);
  app.use(errorHandler);
  return app;
}
