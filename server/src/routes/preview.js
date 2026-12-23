/*
 * GET /shop/:id for the robots that draw link previews in WhatsApp, Facebook,
 * Instagram and Telegram. They don't run the site's code, so they get a small
 * page with the shop's name on it. People always get the real page: anyone
 * else is passed on. (vercel.json sends only these robots here.)
 */
import { Router } from "express";
import { pool } from "../db.js";

const router = Router();
export const PREVIEW_BOTS = /WhatsApp|facebookexternalhit|Facebot|Twitterbot|TelegramBot|Slackbot|LinkedInBot|Discordbot/i;
const escape = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

router.get("/shop/:id", async (req, res, next) => {
  if (!PREVIEW_BOTS.test(req.get("user-agent") ?? "")) return next();
  try {
    const id = /^\d{1,9}$/.test(req.params.id) ? Number(req.params.id) : 0;
    const { rows } = await pool.query("SELECT name, name_ar, area, area_ar FROM shops WHERE id = $1", [id]);
    const shop = rows[0];
    const title = shop ? `احجز دورك في ${shop.name_ar || shop.name}` : "دورك | شوف الدور قبل ما تنزل";
    const about = `${shop ? `${shop.area_ar || shop.area}. ` : ""}شوف الدور دلوقتي واحجز مكانك من موبايلك.`;
    const site = `${req.protocol}://${req.get("host")}`;
    const tags = { "og:type": "website", "og:site_name": "دورك", "og:title": title, "og:description": about, "og:image": `${site}/icons/icon-512.png`, ...(shop ? { "og:url": `${site}/shop/${id}` } : {}) };
    res.status(shop ? 200 : 404).set("Vary", "User-Agent").type("html").send(`<!doctype html>
<html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>${escape(title)}</title>
${Object.entries(tags).map(([k, v]) => `<meta property="${k}" content="${escape(v)}">`).join("\n")}
</head><body><h1>${escape(title)}</h1><p>${escape(about)}</p></body></html>`);
  } catch (err) {
    next(err);
  }
  return undefined;
});

export default router;
