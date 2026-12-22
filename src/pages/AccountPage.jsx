import { Link } from "react-router-dom";
import { get } from "../api/api.js";
import { useLogout } from "../components/NavBar.jsx";
import { ErrorState, LoadingState, Note } from "../components/States.jsx";
import InstallCard from "../components/InstallCard.jsx";
import { FEATURES } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { LangSwitch, useLang } from "../i18n/LangContext.jsx";

const STATUS = { waiting: "stWaiting", in_chair: "stChair", served: "stServed", no_show: "stNoShow", cancelled: "stLeft" };

// Route "/account": who you are, your record and past visits.
export default function AccountPage() {
  const { t, date, pick, list } = useLang();
  const { run, busy } = useLogout();
  const { data: me, loading, error, reload } = useApi(() => get("/api/me"), []);
  if (loading && !me) return <div className="container dk-page"><LoadingState /></div>;
  if (error && !me) return <div className="container dk-page"><ErrorState error={error} onRetry={reload} /></div>;

  const { user, strikes } = me;
  const visits = [...me.activeTickets, ...me.pastTickets];
  return (
    <div className="container dk-page dk-narrow">
      <h1 className="dk-h1"><bdi>{user.name}</bdi></h1>
      <p className="dk-lead"><bdi dir="ltr">{user.phone}</bdi></p>

      {user.guest && (
        <Note>
          {t("accountGuest")} <Link to="/signup">{t("makeAccount")}</Link>
        </Note>
      )}

      <section>
        <h2 className="dk-h2">{t("standing")}</h2>
        {strikes.blocked ? (
          <Note kind="bad">{t("standingBlocked", { date: date(strikes.blockedUntil, { day: "numeric", month: "long" }) })} {FEATURES.priority && t("blockedPriority")}</Note>
        ) : strikes.strikes ? (
          <Note kind="warn">{t("standingWarn", { n: strikes.strikes, limit: strikes.limit, days: strikes.windowDays })}</Note>
        ) : (
          <p>{t("standingGood")}</p>
        )}
      </section>

      <section>
        <h2 className="dk-h2">{t("pastVisits")}</h2>
        {visits.length ? (
          <ul className="dk-list">
            {visits.map((v) => (
              <li key={v.id} className="dk-split dk-linked">
                <span>
                  <Link to={`/my-turn/${v.id}`} className="stretched-link">{pick(v.barber, "name")}</Link>
                  <span className="dk-muted d-block">{list(pick(v, "serviceName"), date(v.joinedAt, { day: "numeric", month: "long" }))}</span>
                </span>
                <span className={v.status === "no_show" ? "dk-danger" : "dk-muted"}>{t(STATUS[v.status])}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="dk-muted">{t("noVisits")}</p>
        )}
      </section>

      <section>
        <h2 className="dk-h2">{t("language")}</h2>
        <LangSwitch className="dk-lang--big" />
      </section>
      <InstallCard />
      <button type="button" className="btn btn-outline-primary mt-4" onClick={run} disabled={busy}>{t("logout")}</button>
    </div>
  );
}
