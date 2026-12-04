const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });

const ACTOR_LABEL = { customer: "Customer", owner: "Shop", system: "Automatic rule" };

/*
 * The audit trail recorded by the server for queue changes: who did what
 * and when. Automatic rule changes are labeled so nobody wonders why a
 * ticket moved. Used on a customer's ticket and on the owner dashboard.
 */
export default function ActivityLog({ events, title, headingId, showNames = false, emptyText = "Nothing yet." }) {
  return (
    <section aria-labelledby={headingId}>
      <h2 id={headingId} className="h6 text-uppercase text-secondary mb-2">
        {title}
      </h2>
      {events.length === 0 ? (
        <p className="small text-secondary mb-0">{emptyText}</p>
      ) : (
        <ol className="list-unstyled small mb-0 dk-activity">
          {events.map((e) => (
            <li key={e.id} className="d-flex gap-2 py-1">
              <time className="text-secondary flex-shrink-0" dateTime={new Date(e.at).toISOString()}>
                {timeFormat.format(new Date(e.at))}
              </time>
              <span>
                <span className={`badge me-1 ${e.actor === "system" ? "text-bg-warning" : "text-bg-light border"}`}>{ACTOR_LABEL[e.actor]}</span>
                {showNames && e.customerName && (
                  <strong>
                    {e.customerName}
                    {e.barberName ? ` (${e.barberName})` : ""}:{" "}
                  </strong>
                )}
                {e.text}
              </span>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
