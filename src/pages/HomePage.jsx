import { useMemo, useState } from "react";
import { get } from "../api/api.js";
import BarberRow from "../components/BarberRow.jsx";
import InstallCard from "../components/InstallCard.jsx";
import { Chair } from "../components/Line.jsx";
import { EmptyState, ErrorState, LoadingState, Note } from "../components/States.jsx";
import { POLL_MS } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

const SORTS = {
  wait: (a, b) => a.waitMinutes - b.waitMinutes || (b.rating ?? 0) - (a.rating ?? 0),
  rating: (a, b) => (b.rating ?? 0) - (a.rating ?? 0) || a.waitMinutes - b.waitMinutes,
};

// Route "/": every barber's live wait, open to anyone.
export default function HomePage() {
  const { t, num, mins, pick } = useLang();
  const { data: barbers, loading, error, reload } = useApi(() => get("/api/barbers"), [], { pollMs: POLL_MS });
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

  const free = barbers?.filter((b) => b.waitMinutes <= 0).length ?? 0;
  const shortest = barbers?.length ? Math.min(...barbers.map((b) => b.waitMinutes)) : null;

  return (
    <>
      <section className="dk-hero">
        <div className="container dk-hero__in">
          <div>
            <h1>{t("homeTitle")}</h1>
            <p className="dk-hero__lead">{t("homeLead")}</p>
            {barbers && (
              <p className="dk-hero__live">
                {free === 1 && t("langName") === "عربي" ? (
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
          <Chair busy={!!barbers && !free} className="dk-hero__chair" />
        </div>
      </section>

      <div className="container dk-page">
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

        {loading && !barbers && <LoadingState />}
        {error && !barbers && <ErrorState error={error} onRetry={reload} />}
        {error && barbers && <Note kind="warn">{t("refreshError")}</Note>}
        {barbers &&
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
        {barbers && <InstallCard />}
      </div>
    </>
  );
}
