/*
 * Scheduled function: runs the fair-queue rules every 5 minutes, so a
 * missed "on my way" deadline is handled even when nobody has the app
 * open. The rules also run before every queue read, so this is a backstop,
 * not the main trigger. Cron times are UTC; "every 5 minutes" needs no
 * time-zone conversion.
 */
import { getConnectionString } from "@netlify/database";

process.env.NODE_ENV ||= "production";
process.env.DATABASE_URL ||= getConnectionString();

const { sweep } = await import("../../server/src/services/rules.js");

export default async () => {
  const changes = await sweep();
  console.log(`Fair-queue rules: ${changes} ticket change(s)`);
};

export const config = { schedule: "*/5 * * * *" };
