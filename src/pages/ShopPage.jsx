import { Link, useParams } from "react-router-dom";
import { get } from "../api/api.js";
import BarberRow from "../components/BarberRow.jsx";
import Hours, { bySoonest, useHours } from "../components/Hours.jsx";
import { EmptyState, Note, ErrorState, LoadingState } from "../components/States.jsx";
import { POLL_MS } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

/*
 * One shop and only its barbers, for two kinds of people:
 * "/s/:shopId" is where the QR code on the shop's wall leads (`here`). They
 * are standing in the shop, so joining is marked "at the shop" and skips the
 * "are you coming?" question.
 * "/shop/:shopId" is the link the owner shares. They are still at home.
 */
export default function ShopPage({ here = false }) {
  const { shopId } = useParams();
  const { t, pick, list } = useLang();
  const h = useHours();
  const { data, loading, error, reload } = useApi(() => get("/api/barbers", { shopId }), [shopId], { pollMs: POLL_MS });

  if (loading && !data) return <div className="container dk-page"><LoadingState /></div>;
  if (error && !data && error.status !== 400) return <div className="container dk-page"><ErrorState error={error} onRetry={reload} /></div>;
  if (!data?.length) {
    return (
      <div className="container dk-page">
        <EmptyState title={t("notFoundShop")}>
          <Link to="/" className="btn btn-primary">{t("findBarber")}</Link>
        </EmptyState>
      </div>
    );
  }
  const barbers = [...data].sort(bySoonest);
  const { shop } = barbers[0];
  const taking = shop.open || (here && shop.door);
  const clearWinner = taking && barbers.length > 1 && bySoonest(barbers[0], barbers[1]) < 0;

  return (
    <div className="container dk-page dk-narrow">
      <h1 className="dk-h1">{here ? t("shopWelcome", { shop: pick(shop, "name") }) : pick(shop, "name")}</h1>
      {taking ? <p className="dk-lead">{t(here ? "shopLead" : "shopHomeLead")}</p> : <Note kind="warn">{t("closedNow")}. {h.opens(shop)}</Note>}
      <p>
        {!here && <>{list(pick(shop, "address"), pick(shop, "area"))}<br /></>}
        <Hours shop={shop} full />
      </p>
      <ul className="dk-rows">
        {barbers.map((b, i) => (
          <BarberRow key={b.id} barber={b} to={here ? `/barbers/${b.id}/join?here=1` : `/barbers/${b.id}`} showShop={false} here={here} tag={i === 0 && clearWinner ? t("shopShortest") : null} />
        ))}
      </ul>
    </div>
  );
}
