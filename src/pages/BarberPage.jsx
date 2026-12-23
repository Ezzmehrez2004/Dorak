import { Link, useParams, useSearchParams } from "react-router-dom";
import { get } from "../api/api.js";
import Hours, { resting, useHours } from "../components/Hours.jsx";
import Line from "../components/Line.jsx";
import Photos from "../components/Photos.jsx";
import ReviewList from "../components/ReviewList.jsx";
import StarRating from "../components/StarRating.jsx";
import { EmptyState, ErrorState, LoadingState, Note } from "../components/States.jsx";
import Wait from "../components/Wait.jsx";
import { POLL_MS } from "../config.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useApi } from "../hooks/useApi.js";
import { useHome } from "../hooks/useHome.js";
import { useLang } from "../i18n/LangContext.jsx";

export function BarberProblem({ error, reload }) {
  const { t } = useLang();
  const home = useHome();
  return (
    <div className="container dk-page">
      {error.status === 404 || error.status === 400 ? (
        <EmptyState title={t("notFoundBarber")}>
          <Link to={home} className="btn btn-primary">{t("findBarber")}</Link>
        </EmptyState>
      ) : (
        <ErrorState error={error} onRetry={reload} />
      )}
    </div>
  );
}

// Route "/barbers/:barberId": the line first, then services and reviews.
export default function BarberPage() {
  const { barberId } = useParams();
  const [params] = useSearchParams();
  const here = params.get("here") === "1"; // came from the shop's QR code
  const { user } = useAuth();
  const { t, mins, pick, date, list } = useLang();
  const h = useHours();
  const { data: barber, loading, error, reload, updatedAt } = useApi(() => get("/api/barber", { id: barberId }), [barberId], { pollMs: POLL_MS });

  if (loading && !barber) return <div className="container dk-page"><LoadingState /></div>;
  if (error && !barber) return <BarberProblem error={error} reload={reload} />;

  const { shop } = barber;
  const waiting = barber.queueLength - (barber.chairBusy ? 1 : 0);
  return (
    <div className="container dk-page dk-barber">
      <header>
        <h1 className="dk-h1">{pick(barber, "name")}</h1>
        <p className="dk-lead">
          {list(pick(shop, "name"), pick(shop, "address"), pick(shop, "area"))}
          <br />
          <Hours shop={shop} full />
        </p>
        <p className="dk-facts">
          <StarRating value={barber.rating} count={barber.rating === null ? undefined : barber.reviewCount} />
          <span>{pick(barber, "specialty")}</span>
          <span>{t("yearsCutting", { n: barber.years })}</span>
        </p>
      </header>

      <section className="dk-stage" aria-labelledby="line-h">
        <h2 id="line-h" className="visually-hidden">{t("lineNow")}</h2>
        <Line busy={barber.chairBusy} waiting={waiting} max={7} className="dk-line--big" />
        <div className="dk-stage__foot">
          <div>
            {!shop.open ? (
              <span className="dk-wait dk-wait--lg">{t("closedNow")}</span>
            ) : resting(barber) ? (
              <span className="dk-wait dk-wait--lg">{t("breakShort")}</span>
            ) : (
              <Wait minutes={barber.waitMinutes} size="lg" />
            )}
            {shop.open && barber.onBreak && !resting(barber) && <p className="dk-stage__sub">{h.breakText(barber.onBreak)}</p>}
            {!shop.open && <p className="dk-stage__sub">{h.opens(shop)}</p>}
            <p className="dk-stage__sub">{barber.queueLength ? t("inLine", { n: barber.queueLength }) : t("nobody")}</p>
          </div>
          {user?.role !== "owner" && (shop.open || (here && shop.door)) && (
            <Link to={`/barbers/${barber.id}/join${here ? "?here=1" : ""}`} className="btn btn-primary btn-lg dk-join">
              {t("joinLine")}
            </Link>
          )}
        </div>
        {barber.stale && <Note kind="warn">{t("staleWarning")}</Note>}
        {error && <Note kind="warn">{t("refreshError")}</Note>}
        {updatedAt && <p className="dk-stage__time">{t("updated", { time: date(updatedAt, { hour: "numeric", minute: "2-digit" }) })}</p>}
      </section>

      <Photos ids={barber.photos} name={pick(barber, "name")} />

      <section aria-labelledby="services-h">
        <h2 id="services-h" className="dk-h2">{t("services")}</h2>
        <ul className="dk-list">
          {barber.services.map((s) => (
            <li key={s.id} className="dk-split">
              <span>
                <strong>{pick(s, "name")}</strong> <span className="dk-muted">{mins(s.duration)}</span>
              </span>
              <strong>{t("egp", { n: s.price })}</strong>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="reviews-h">
        <h2 id="reviews-h" className="dk-h2">{t("reviews")}</h2>
        <ReviewList reviews={barber.reviews} />
      </section>
    </div>
  );
}
