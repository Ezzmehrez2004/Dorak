import { useLang } from "../i18n/LangContext.jsx";

function eventText(e, t) {
  switch (e.action) {
    case "joined": return t({ barber: "evJoinedShop", qr: "evJoinedQr" }[e.details.source] || "evJoined");
    case "confirm_requested": return t("evAsked");
    case "confirmed": return t("evConfirmed");
    case "moved_back": return t("evMoved");
    case "auto_no_show": return t("evAutoNoShow");
    case "left": return t(e.details.reason === "day_end" ? "evDayEnd" : "evLeft");
    case "seated": return t("evSeated");
    case "served": return t(e.details.reason === "day_end" ? "evDayEnd" : "evServed");
    case "postponed": return t("evPostponed");
    case "messaged": return t("evMessaged");
    case "called": return t("evCalled");
    case "undone": return t("evUndone");
    default: return t("evNoShow");
  }
}

// What happened to a queue or a ticket, newest first as the server sends it.
export default function ActivityLog({ events, showNames = false }) {
  const { t, date } = useLang();
  if (!events.length) return <p className="dk-muted">{t("activityNone")}</p>;
  return (
    <ol className="dk-log">
      {events.map((e) => (
        <li key={e.id}>
          <time dateTime={new Date(e.at).toISOString()}>{date(e.at, { hour: "numeric", minute: "2-digit" })}</time>
          <span>
            {showNames && <strong><bdi>{e.customerName || t("walkInCustomer")}</bdi></strong>} {eventText(e, t)}
          </span>
        </li>
      ))}
    </ol>
  );
}
