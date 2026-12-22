import { useLang } from "../i18n/LangContext.jsx";

// Hours, closing and breaks in words, the same way on every page.
export function useHours() {
  const { t, lang, date } = useLang();
  // Minutes from midnight -> "1 pm" / "1:30 pm"; past midnight wraps round.
  const clock = (min) => date(Date.UTC(2026, 0, 1, 0, min % 1440), { hour: "numeric", ...(min % 60 ? { minute: "2-digit" } : {}), hour12: true, timeZone: "UTC" }).replace(/^0/, "");
  const dayName = (d) => date(Date.UTC(2026, 0, 4 + d), { weekday: "long", timeZone: "UTC" }); // 4 Jan 2026 is a Sunday
  const range = (shop) => (shop.closesMin - shop.opensMin === 1440 ? t("allDay") : t("fromTo", { from: clock(shop.opensMin), to: clock(shop.closesMin) }));
  const daysOff = (shop) => (shop.daysOff.length ? t("offOn", { days: new Intl.ListFormat(lang).format(shop.daysOff.map(dayName)) }) : "");
  const opens = (shop) => {
    if (shop.opensAt === null) return "";
    const time = clock(shop.opensAt);
    if (shop.opensInDays === 0) return t("opensToday", { time });
    if (shop.opensInDays === 1) return t("opensTomorrow", { time });
    return t("opensDay", { time, day: dayName((new Date().getDay() + shop.opensInDays) % 7) });
  };
  const breakText = (b) => (b.until && b.until > Date.now() ? t("breakUntil", { time: date(b.until, { hour: "numeric", minute: "2-digit", hour12: true }) }) : t("breakNow"));
  return { clock, dayName, range, daysOff, opens, breakText };
}

// Nobody can sit down right now, though nobody is waiting either.
export const resting = (barber) => !!barber.onBreak && barber.waitMinutes <= 0;
export const canSit = (barber) => barber.shop.open && !resting(barber) && barber.waitMinutes <= 0;
// Closed shops last, then barbers on an open-ended break, then by wait.
const rank = (b) => (b.shop.open ? (resting(b) ? 1 : 0) : 2);
export const bySoonest = (a, b) => rank(a) - rank(b) || a.waitMinutes - b.waitMinutes;

export default function Hours({ shop, full = false }) {
  const { t } = useLang();
  const h = useHours();
  return (
    <span className="dk-hours">
      <span className={shop.open ? "dk-hours__on" : "dk-hours__off"}>{shop.open ? t("openNow") : t("closedNow")}</span>{" "}
      <span>{h.range(shop)}</span>
      {full && shop.daysOff.length > 0 && <span> {h.daysOff(shop)}</span>}
    </span>
  );
}
