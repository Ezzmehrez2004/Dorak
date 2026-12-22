import { useLang } from "../i18n/LangContext.jsx";
import Hours, { useHours } from "./Hours.jsx";
import Line from "./Line.jsx";

// Your turn: how many are ahead, drawn as the line with you in it.
export default function TicketCard({ ticket }) {
  const { t, num, mins, pick, list } = useLang();
  const h = useHours();
  const waiting = ticket.status === "waiting";
  const inChair = ticket.status === "in_chair";
  const place = waiting ? ticket.position - (ticket.chairBusy ? 1 : 0) : null;

  const head = () => {
    if (inChair) return { title: t("youInChair"), sub: t("youInChairHint") };
    if (ticket.status === "served") return { title: t("served"), sub: t("servedHint") };
    if (ticket.status === "cancelled") return { title: t("leftTitle"), sub: t("leftHint") };
    if (ticket.status === "no_show") return { title: t("noShowTitle"), sub: t("noShowHint") };
    if (ticket.peopleAhead === 0 && ticket.onBreak) return { title: t("youAreNext"), sub: h.breakText(ticket.onBreak) };
    if (ticket.peopleAhead === 0) return { title: t("goNow"), sub: null };
    if (place === 1) return { title: t("youAreNext"), sub: t("estimated", { time: mins(ticket.waitMinutes) }) };
    return { big: num(ticket.peopleAhead), title: t("aheadOf"), sub: ticket.waitMinutes <= 0 ? (ticket.onBreak ? null : t("estimatedNow")) : t("estimated", { time: mins(ticket.waitMinutes) }) };
  };
  const { big, title, sub } = head();

  return (
    <section className={`dk-ticket${waiting || inChair ? "" : " dk-ticket--past"}`} aria-label={t("ticketNo", { n: ticket.id })}>
      <div className="dk-ticket__top" aria-live="polite">
        {(waiting || inChair) && <Line busy={ticket.chairBusy} waiting={place || 0} you={place} youInChair={inChair} max={6} className="dk-line--big" />}
        <p className={`dk-ticket__title${big ? " dk-ticket__title--count" : ""}`}>
          {big && <span className="dk-ticket__big">{big}</span>} {title}
        </p>
        {sub && <p className="dk-ticket__sub">{sub}</p>}
        {ticket.onBreak && (inChair || (waiting && ticket.peopleAhead > 0)) && <p className="dk-ticket__sub">{h.breakText(ticket.onBreak)}</p>}
      </div>
      <dl className="dk-ticket__facts">
        <div>
          <dt>{t("barber")}</dt>
          <dd>{pick(ticket.barber, "name")}</dd>
        </div>
        <div>
          <dt>{t("address")}</dt>
          <dd>{list(pick(ticket.shop, "name"), pick(ticket.shop, "address"), pick(ticket.shop, "area"))}</dd>
        </div>
        <div>
          <dt>{t("hoursTitle")}</dt>
          <dd><Hours shop={ticket.shop} /></dd>
        </div>
        <div>
          <dt>{t("service")}</dt>
          <dd>{pick(ticket, "serviceName")}</dd>
        </div>
        {ticket.type === "priority" && (
          <div>
            <dt>{t("fee")}</dt>
            <dd>{t("payAtShop", { n: ticket.priorityFee })}</dd>
          </div>
        )}
      </dl>
    </section>
  );
}
