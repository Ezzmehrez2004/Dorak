import { useEffect, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { get } from "../api/api.js";
import { useHours } from "../components/Hours.jsx";
import { EmptyState, ErrorState, LoadingState, Note } from "../components/States.jsx";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

const WEEK = [6, 0, 1, 2, 3, 4, 5];
const ENOUGH = 10; // below this, "busiest hour" is just whoever happened to come

// Route "/dashboard/stats": the numbers, for the shop and for each barber.
export default function StatsPage() {
  const { t, num, mins, pick } = useLang();
  const { wasLocked } = useOutletContext();
  const [days, setDays] = useState(30);
  const [who, setWho] = useState(0);
  const { data, loading, error, reload } = useApi(() => get("/api/manage/stats", { days }), [days]);
  useEffect(() => { wasLocked(error); }, [error, wasLocked]);

  const barber = who ? data?.barbers.find((b) => b.id === who) : null;
  const s = barber ?? data?.shop;
  const percent = (n) => new Intl.NumberFormat(t("langName") === "عربي" ? "ar-EG" : "en-GB", { style: "percent" }).format(s.joined ? n / s.joined : 0);

  return (
    <>
      <h1 className="dk-h1">{t("navStats")}</h1>
      <div className="dk-switch" role="group" aria-label={t("period")}>
        {[7, 30, 90].map((d) => <button key={d} type="button" aria-pressed={days === d} onClick={() => setDays(d)}>{t("lastDays", { n: d })}</button>)}
      </div>
      {data?.barbers.length > 1 && (
        <div className="dk-switch" role="group" aria-label={t("barber")}>
          <button type="button" aria-pressed={!barber} onClick={() => setWho(0)}>{t("wholeShop")}</button>
          {data.barbers.map((b) => <button key={b.id} type="button" aria-pressed={who === b.id} onClick={() => setWho(b.id)}>{pick(b, "name")}</button>)}
        </div>
      )}
      {loading && !data && <LoadingState />}
      {error && !data && error.status !== 423 && <ErrorState error={error} onRetry={reload} />}
      {s && s.joined === 0 && <EmptyState title={t("statsNone")} message={t("statsNoneHint")} />}
      {s && s.joined > 0 && (
        <div aria-busy={loading}>
          <p className="dk-total">
            <strong>{num(s.served)}</strong> {t("statServed")}
            {!barber && s.previousServed > 0 && <span className="dk-muted">{t("statBefore", { n: s.previousServed })}</span>}
          </p>
          <dl className="dk-nums">
            <div><dt>{t("statNoShow")}</dt><dd>{num(s.noShow)} <small>{percent(s.noShow)}</small></dd></div>
            <div><dt>{t("statLeft")}</dt><dd>{num(s.left)} <small>{percent(s.left)}</small></dd></div>
            <div><dt>{t("statWait")}</dt><dd>{s.waitMinutes === null ? "—" : mins(s.waitMinutes)}</dd></div>
            <div><dt>{t("statCut")}</dt><dd>{s.cutMinutes === null ? "—" : mins(s.cutMinutes)} {s.cutMinutes !== null && <small>{t("statListed", { time: mins(s.listedMinutes) })}</small>}</dd></div>
          </dl>
          {s.cutMinutes !== null && Math.abs(s.cutMinutes - s.listedMinutes) >= 8 && <Note>{t("statCutTip")}</Note>}

          {s.joined < ENOUGH ? <Note>{t("statsFew", { n: ENOUGH })}</Note> : <Busy s={s} opensMin={data.opensMin} />}

          <section>
            <h2 className="dk-h2">{t("statSource")}</h2>
            <Sources by={s.bySource} total={s.served} />
            {!barber && s.known > 0 && <p className="dk-under">{t("statReturning", { n: s.returning, all: s.known })}</p>}
          </section>

          {!barber && data.barbers.length > 1 && (
            <section>
              <h2 className="dk-h2">{t("navBarbers")}</h2>
              <table className="dk-table">
                <thead><tr><th scope="col">{t("barber")}</th><th scope="col">{t("colServed")}</th><th scope="col">{t("colNoShow")}</th><th scope="col">{t("colCut")}</th></tr></thead>
                <tbody>
                  {data.barbers.map((b) => (
                    <tr key={b.id}><th scope="row">{pick(b, "name")}</th><td>{num(b.served)}</td><td>{num(b.noShow)}</td><td>{b.cutMinutes === null ? "—" : mins(b.cutMinutes)}</td></tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
          <p className="dk-muted dk-under">{t("statsTruth")}</p>
        </div>
      )}
    </>
  );
}

function Busy({ s, opensMin }) {
  const { t } = useLang();
  const h = useHours();
  // From opening time round the clock, trimmed to the hours anyone came.
  const first = Math.floor(opensMin / 60);
  let hours = Array.from({ length: 24 }, (_, i) => (first + i) % 24);
  const came = hours.map((x) => s.hours[x] > 0);
  hours = hours.slice(came.indexOf(true), came.lastIndexOf(true) + 1);
  const top = (list, value) => list.reduce((a, b) => (value(b) > value(a) ? b : a));
  const hour = top(hours, (x) => s.hours[x]);
  const day = top(WEEK, (d) => s.days[d]);
  return (
    <>
      <section>
        <h2 className="dk-h2">{t("busiestHour", { time: h.clock(hour * 60) })}</h2>
        <Bars unit={t("colHour")} rows={hours.map((x) => ({ label: h.clock(x * 60), value: s.hours[x] }))} every={hours.length > 9 ? 3 : 2} />
      </section>
      <section>
        <h2 className="dk-h2">{t("busiestDay", { day: h.dayName(day) })}</h2>
        <Bars unit={t("colDay")} rows={WEEK.map((d) => ({ label: h.dayName(d), value: s.days[d] }))} />
      </section>
    </>
  );
}

/*
 * One series of bars. The tallest carries its number; the others show theirs
 * on touch, hover or focus, and all of them are in the table underneath.
 */
function Bars({ rows, unit, every = 1 }) {
  const { t, num } = useLang();
  const [at, setAt] = useState(null);
  const max = Math.max(...rows.map((r) => r.value));
  const peak = rows.findIndex((r) => r.value === max);
  const shown = at ?? peak;
  return (
    <>
      <div className="dk-bars" role="group" aria-label={unit} onPointerLeave={() => setAt(null)}>
        {rows.map((r, i) => (
          <button key={r.label} type="button" className={i === at ? "is-on" : ""} aria-label={`${r.label}: ${t("people", { n: r.value })}`} onPointerEnter={() => setAt(i)} onFocus={() => setAt(i)} onBlur={() => setAt(null)} onClick={() => setAt(i)}>
            <span className="dk-bars__plot">
              {shown === i && <span className="dk-bars__n" style={{ bottom: `${(r.value / max) * 82}%` }}>{num(r.value)}</span>}
              <span className="dk-bars__bar" style={{ height: `${(r.value / max) * 82}%` }} />
            </span>
            <span className="dk-bars__x">{i % every === 0 || i === at ? r.label : "\u00a0"}</span>
          </button>
        ))}
      </div>
      <details className="dk-astable">
        <summary>{t("asTable")}</summary>
        <table className="dk-table">
          <thead><tr><th scope="col">{unit}</th><th scope="col">{t("colPeople")}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={r.label}><th scope="row">{r.label}</th><td>{num(r.value)}</td></tr>)}</tbody>
        </table>
      </details>
    </>
  );
}

function Sources({ by, total }) {
  const { t, num } = useLang();
  return (
    <ul className="dk-sources">
      {[["web", "srcWeb"], ["qr", "srcQr"], ["barber", "srcShop"]].map(([key, label]) => (
        <li key={key}>
          <span>{t(label)}</span>
          <span className="dk-sources__bar" aria-hidden="true"><i style={{ inlineSize: `${total ? (by[key] / total) * 100 : 0}%` }} /></span>
          <strong>{num(by[key])}</strong>
        </li>
      ))}
    </ul>
  );
}
