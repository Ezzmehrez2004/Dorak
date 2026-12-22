/*
 * Opening hours, always in Cairo time. Kept as minutes from midnight so a
 * shop can close after midnight: 1 pm to 1 am is 780 to 1500.
 */
const clock = new Intl.DateTimeFormat("en-GB", { timeZone: "Africa/Cairo", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const DAY = 1440;
// People at the door count a little before opening and after closing.
const DOOR_GRACE = 120;

export function cairoNow(now = Date.now()) {
  const p = Object.fromEntries(clock.formatToParts(new Date(now)).map((x) => [x.type, x.value]));
  return { day: DAYS.indexOf(p.weekday), minute: Number(p.hour) * 60 + Number(p.minute) };
}

/*
 * { open, closesIn, opensAt, opensInDays, door }
 * closesIn: minutes left today. opensAt: minute of day it opens next.
 * door: true when someone standing in the shop may still join.
 */
export function shopState({ opensMin, closesMin, daysOff = [] }, now = Date.now()) {
  const { day, minute } = cairoNow(now);
  const works = (d) => !daysOff.includes((d + 7) % 7);
  let closesIn = null;
  let door = false;
  // Today's hours, yesterday's running past midnight, and tomorrow's about to start.
  for (const [d, at] of [[day, minute], [day - 1, minute + DAY], [day + 1, minute - DAY]]) {
    if (!works(d)) continue;
    if (at >= opensMin && at < closesMin) closesIn = Math.max(closesIn ?? 0, closesMin - at);
    if (at >= opensMin - DOOR_GRACE && at < closesMin + DOOR_GRACE) door = true;
  }
  let opensInDays = null;
  for (let k = 0; k <= 7 && opensInDays === null; k++) if (works(day + k) && (k > 0 || minute < opensMin)) opensInDays = k;
  return { open: closesIn !== null, closesIn, opensAt: opensInDays === null ? null : opensMin, opensInDays, door };
}

export function validateHours({ opensMin, closesMin, daysOff }) {
  const ok = (n) => Number.isInteger(n) && n % 15 === 0;
  if (!ok(opensMin) || opensMin < 0 || opensMin >= DAY) return "Choose an opening time.";
  if (!ok(closesMin) || closesMin <= opensMin || closesMin > opensMin + DAY) return "Choose a closing time.";
  if (!Array.isArray(daysOff) || new Set(daysOff).size !== daysOff.length || daysOff.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) return "Choose the days off from the list.";
  if (daysOff.length === 7) return "The shop has to open at least one day.";
  return null;
}
