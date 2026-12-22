import { Link, useParams } from "react-router-dom";
import { get } from "../api/api.js";
import BarberRow from "../components/BarberRow.jsx";
import { EmptyState, ErrorState, LoadingState } from "../components/States.jsx";
import { POLL_MS } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

/*
 * Route "/s/:shopId": where the QR code on the shop's wall leads. Everyone
 * here is standing in the shop, so joining from this page is marked "at the
 * shop" and skips the "are you coming?" question.
 */
export default function ShopPage() {
  const { shopId } = useParams();
  const { t, pick } = useLang();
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
  const barbers = [...data].sort((a, b) => a.waitMinutes - b.waitMinutes);
  const clearWinner = barbers.length > 1 && barbers[0].waitMinutes < barbers[1].waitMinutes;

  return (
    <div className="container dk-page dk-narrow">
      <h1 className="dk-h1">{t("shopWelcome", { shop: pick(barbers[0].shop, "name") })}</h1>
      <p className="dk-lead">{t("shopLead")}</p>
      <ul className="dk-rows">
        {barbers.map((b, i) => (
          <BarberRow key={b.id} barber={b} to={`/barbers/${b.id}/join?here=1`} showShop={false} tag={i === 0 && clearWinner ? t("shopShortest") : null} />
        ))}
      </ul>
    </div>
  );
}
