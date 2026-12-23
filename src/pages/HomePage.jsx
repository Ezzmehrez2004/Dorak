import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { get } from "../api/api.js";
import BarberRow from "../components/BarberRow.jsx";
import { bySoonest, canSit } from "../components/Hours.jsx";
import InstallCard from "../components/InstallCard.jsx";
import { Chair } from "../components/Line.jsx";
import { EmptyState, ErrorState, LoadingState, Note } from "../components/States.jsx";
import UsualCard from "../components/UsualCard.jsx";
import { POLL_MS } from "../config.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

const SORTS = {
  wait: (a, b) => bySoonest(a, b) || (b.rating ?? 0) - (a.rating ?? 0),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || bySoonest(a, b),
};

// Route "/": every barber's live wait, open to anyone.
export default function HomePage() {
  const { t, num, mins, pick } = useLang();
  const { data: barbers, loading, error, reload } = useApi(() => get("/api/barbers"), [], { pollMs: POLL_MS });
  const { user } = useAuth();
  const me = useApi(() => get("/api/me"), [user?.id], { skip: user?.role !== "customer" });
  const [search, setSearch] = useState("");
  const [area, setArea] = useState("");
  const [sort, setSort] = useState("wait");

  const areas = useMemo(() => [...new Map((barbers || []).map((b) => [b.shop.area, b.shop])).values()], [barbers]);
  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (barbers || [])
      .filter((b) => !area || b.shop.area === area)
      .filter((b) => !q || [b.name, b.nameAr, b.specialty, b.specialtyAr, b.shop.name, b.shop.nameAr, b.shop.area, b.shop.areaAr].some((f) => f?.toLowerCase().includes(q)))
      .sort(SORTS[sort]);
  }, [barbers, search, area, sort]);

  const free = barbers?.filter(canSit).length ?? 0;
  const waits = (barbers ?? []).filter((b) => b.shop.open && b.waitMinutes > 0).map((b) => b.waitMinutes);
  const shortest = waits.length ? Math.min(...waits) : null;
  const none = barbers?.length === 0; // no shop is on Dorak yet
  const allClosed = !!barbers?.length && barbers.every((b) => !b.shop.open);

  return (
    <>
      <section className="dk-hero">
        <div className="container dk-hero__in">
          <div>
            <h1>{t("homeTitle")}</h1>
            <p className="dk-hero__lead">{t("homeLead")} <Link to="/about">{t("aboutHow")}</Link></p>
            {barbers && (
              <p className="dk-hero__live">
                {allClosed ? (
                  t("allClosed")
                ) : free === 1 && t("langName") === "عربي" ? (
                  <strong>{t("chairsFreeOne")}</strong>
                ) : free ? (
                  <>
                    <strong>{num(free)}</strong> {t(free === 1 ? "chairsFreeOne" : "chairsFree")}
                  </>
                ) : (
                  shortest !== null && (
                    <>
                      <strong>{mins(shortest)}</strong> {t("shortestNow")}
                    </>
                  )
                )}
              </p>
            )}
          </div>
          {/* The chair is empty when somebody can sit in one right now. */}
          {!none && <Chair busy={!!barbers && !free} className="dk-hero__chair" />}
        </div>
      </section>

      <div className="container dk-page">
        <UsualCard me={me.data} />
        {!none && (
          <form className="dk-find" role="search" onSubmit={(e) => e.preventDefault()}>
            <div className="dk-find__q">
              <label htmlFor="search" className="form-label">{t("searchLabel")}</label>
              <input id="search" type="search" className="form-control" placeholder={t("searchHint")} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div>
              <label htmlFor="area" className="form-label">{t("area")}</label>
              <select id="area" className="form-select" value={area} onChange={(e) => setArea(e.target.value)}>
                <option value="">{t("allAreas")}</option>
                {areas.map((s) => (
                  <option key={s.area} value={s.area}>{pick(s, "area")}</option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="sort" className="form-label">{t("sort")}</label>
              <select id="sort" className="form-select" value={sort} onChange={(e) => setSort(e.target.value)}>
                <option value="wait">{t("sortWait")}</option>
                <option value="rating">{t("sortRating")}</option>
              </select>
            </div>
          </form>
        )}

        {loading && !barbers && <LoadingState />}
        {error && !barbers && <ErrorState error={error} onRetry={reload} />}
        {error && barbers && <Note kind="warn">{t("refreshError")}</Note>}
        {none && (
          <EmptyState title={t("shopsSoon")} message={t("shopsSoonHint")}>
            <Link to="/about" className="btn btn-primary">{t("aboutHow")}</Link>
          </EmptyState>
        )}
        {barbers && !none &&
          (visible.length ? (
            <ul className="dk-rows">
              {visible.map((b) => (
                <BarberRow key={b.id} barber={b} to={`/barbers/${b.id}`} />
              ))}
            </ul>
          ) : (
            <EmptyState title={t("noMatch")} message={t("noMatchHint")}>
              <button type="button" className="btn btn-outline-primary" onClick={() => { setSearch(""); setArea(""); }}>
                {t("clearSearch")}
              </button>
            </EmptyState>
          ))}
        {barbers && !none && <InstallCard />}
        <p className="dk-under"><Link to="/owners">{t("aboutOwnerLink")}</Link></p>
      </div>
    </>
  );
}
