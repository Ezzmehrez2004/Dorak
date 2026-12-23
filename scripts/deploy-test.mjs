/*
 * Puts a test copy online as a separate site, "dorak-test", with the demo
 * shops. The demo passwords in the README are public, so the test copy gets
 * a private one, made here once and kept in backups/ (never committed).
 * Run it with: npm run deploy:test
 */
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const FILE = "backups/test-password.txt";
fs.mkdirSync("backups", { recursive: true });
if (!fs.existsSync(FILE)) fs.writeFileSync(FILE, `Dorak${crypto.randomInt(1e8, 1e9)}`, { mode: 0o600 });
const password = fs.readFileSync(FILE, "utf8").trim();

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dorak-"));
const secrets = path.join(dir, "secrets.json");
fs.writeFileSync(secrets, JSON.stringify({ DEMO_PASSWORD: password }), { mode: 0o600 });
const { status } = spawnSync(
  process.execPath,
  ["node_modules/wrangler/bin/wrangler.js", "deploy", "--name", "dorak-test", "--var", "DEMO_DATA:true", "--secrets-file", secrets, ...process.argv.slice(2)],
  { stdio: "inherit" },
);
fs.rmSync(dir, { recursive: true });
if (status !== 0) process.exit(status ?? 1);
console.log(`\nShop owners on the test site: 01000000011, 01000000012, 01000000013\nPassword for all of them: ${password}`);
