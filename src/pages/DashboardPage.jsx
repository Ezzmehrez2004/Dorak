import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { get, post } from "../api/api.js";
import ActivityLog from "../components/ActivityLog.jsx";
import Contact, { stageOf, wasTold } from "../components/Contact.jsx";
import FormField from "../components/FormField.jsx";
import { useHours } from "../components/Hours.jsx";
import InstallCard from "../components/InstallCard.jsx";
import Line from "../components/Line.jsx";
import { ErrorState, LoadingState, Note } from "../components/States.jsx";
import { OWNER_POLL_MS } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

const KEY = "dorak-barber";
const ARRIVING_MINUTES = 10;
const UNDO_SECONDS = 10;
const remembered = () => {
  try {
    return Number(localStorage.getItem(KEY)) || null;
  } catch {
    return null;
  }
};

/*
 * Route "/dashboard": the barber's screen. One barber at a time, and two
 * buttons that matter: Next, and New customer. Then whoever to message. Everything else is quieter.
 */
export default function DashboardPage() {
  const { t, mins, pick, msg, num, list } = useLang();
  const h = useHours();
  const [showLog, setShowLog] = useState(false);
  const queue = useApi(() => get("/api/queue", { activity: showLog ? 1 : 0 }), [showLog], { pollMs: OWNER_POLL_MS });
  const [barberId, setBarberId] = useState(remembered);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [pausing, setPausing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [told, setTold] = useState({});
  const [undo, setUndo] = useState(null); // the last tap that can be taken back: { barberId, at, text }
  useEffect(() => {
    if (!undo) return undefined;
    const timer = setTimeout(() => setUndo(null), UNDO_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [undo]);

  if (queue.loading && !queue.data) return <div className="container dk-page"><LoadingState /></div>;
  if (queue.error && !queue.data) return <div className="container dk-page"><ErrorState error={queue.error} onRetry={queue.reload} /></div>;

  const { shop, barbers, activity } = queue.data;
  const barber = barbers.find((b) => b.id === barberId) || barbers[0];
  const chair = barber.queue.find((e) => e.status === "in_chair") || null;
  const waiting = barber.queue.filter((e) => e.status === "waiting");
  const nameOf = (e) => e.customerName || t("walkInCustomer");

  const choose = (id) => {
    setBarberId(id);
    setNotice(null);
    setUndo(null);
    setAdding(false);
    setPausing(false);
    try {
      localStorage.setItem(KEY, String(id));
    } catch {
      /* private mode */
    }
  };

  const act = async (path, body, done) => {
    setBusy(true);
    setNotice(null);
    setUndo(null);
    try {
      const result = await post(path, body);
      // A tap that can be taken back says so in the bar at the top instead.
      if (result.at) setUndo({ barberId: barber.id, at: result.at, text: done(result) });
      else setNotice({ kind: "good", text: done(result) });
      return true;
    } catch (err) {
      setNotice({ kind: "bad", text: msg(err.message) });
      return false;
    } finally {
      queue.reload();
      setBusy(false);
    }
  };
  const next = (outcome) =>
    act("/api/queue/next", { barberId: barber.id, currentId: chair?.id ?? null, outcome }, (r) => {
      const seated = waiting.find((e) => e.id === r.seatedId);
      return seated ? t("seated", { name: nameOf(seated) }) : t("finished");
    });
  const walkIn = (extra = {}) =>
    act("/api/queue/walk-in", { barberId: barber.id, ...extra }, (r) => (r.status === "in_chair" ? t("seated", { name: extra.name || t("walkInCustomer") }) : t("added")));

  const takeBack = () => act("/api/queue/undo", { barberId: undo.barberId, at: undo.at }, () => t("undone"));

  // Show the mark at once; the server's copy arrives with the next refresh.
  const onContact = (e, kind) => setTold((m) => ({ ...m, [`${e.id}:${kind}`]: true }));
  const isTold = (e) => wasTold(e) || told[`${e.id}:${stageOf(e)}`];
  const postpone = (e) =>
    act("/api/queue/postpone", { entryId: e.id }, () => {
      // They'll need telling again when their turn really comes.
      setTold((m) => Object.fromEntries(Object.entries(m).filter(([key]) => !key.startsWith(`${e.id}:`))));
      return t("postponed", { name: nameOf(e) });
    });
  // Who to message now: first in line, unless they're already in the shop.
  const upNext = waiting[0]?.phone && waiting[0].source === "web" ? waiting[0] : null;

  // Minutes of real work: the server leaves breaks out.
  const sat = chair ? Math.floor(chair.workedMs / 60000) : 0;
  const { onBreak } = barber;
  const late = onBreak?.until && Date.now() > onBreak.until;
  const pause = async (minutes) => (await act("/api/queue/break", { barberId: barber.id, minutes }, () => t("breakStarted"))) && setPausing(false);

  return (
    <div className="container dk-page dk-owner">
      <div className="dk-undo" role="status">
        {undo && (
          <div key={undo.at} className="dk-undo__bar" style={{ "--undo-time": `${UNDO_SECONDS}s` }}>
            <span>{undo.text}</span>
            <button type="button" disabled={busy} onClick={takeBack}>{t("undo")}</button>
          </div>
        )}
      </div>
      <div className="dk-split">
        <h1 className="dk-h2 mb-0">{pick(shop, "name")}</h1>
        <span className="dk-muted">{t("ownerServed", { n: barber.servedToday })}</span>
      </div>

      {barbers.length > 1 && (
        <div className="dk-switch" role="group" aria-label={t("barber")}>
          {barbers.map((b) => (
            <button key={b.id} type="button" aria-pressed={b.id === barber.id} onClick={() => choose(b.id)}>
              {pick(b, "name")} <span>{num(b.queueLength)}</span>
            </button>
          ))}
        </div>
      )}

      {queue.error && <Note kind="warn">{t("refreshError")}</Note>}

      <section className={`dk-now${onBreak ? " dk-now--break" : ""}`}>
        <Line busy={!!chair} waiting={waiting.length} max={7} className="dk-line--big" />
        <div className="dk-now__who">
          {onBreak && <p className="dk-now__pause">{late ? t("breakOver") : h.breakText(onBreak)}</p>}
          <p className="dk-now__label">{chair ? t("ownerNow") : t("ownerEmpty")}</p>
          {chair ? (
            <>
              <p className="dk-now__name"><bdi>{nameOf(chair)}</bdi></p>
              <p className="dk-now__meta">
                {pick(chair, "serviceName")} <span>{sat < 1 ? t("ownerJustNow") : t("ownerSince", { time: mins(sat) })}</span>
                {onBreak && <span className="dk-now__stopped">{t("clockStopped")}</span>}
              </p>
            </>
          ) : onBreak ? null : (
            <p className="dk-now__meta">{waiting.length ? t("ownerEmptyHint") : t("ownerEmptyNobody")}</p>
          )}
          {chair?.overdue && <p className="dk-now__late">{t("ownerOverdue")}</p>}
          {/* Only while they might still be on their way, so a stray tap can't interrupt a haircut. */}
          {chair && !onBreak && sat < ARRIVING_MINUTES && (
            <div className="dk-now__tools">
              <Contact entry={chair} shop={shop} onContact={onContact} />
              {waiting.length > 0 && (
                <button type="button" disabled={busy} aria-label={t("postponeFor", { name: nameOf(chair) })} onClick={() => postpone(chair)}>{t("postpone")}</button>
              )}
              <button type="button" disabled={busy} onClick={() => window.confirm(t("notHereSure", { name: nameOf(chair) })) && next("no_show")}>{t("notHere")}</button>
            </div>
          )}
        </div>
      </section>

      <div className="dk-acts">
        {onBreak ? (
          <button type="button" className="dk-act dk-act--next" disabled={busy} onClick={() => act("/api/queue/resume", { barberId: barber.id }, () => t("resumed"))}>
            <strong>{t("resume")}</strong>
            <span>{t(chair ? "resumeHintChair" : "resumeHint")}</span>
          </button>
        ) : (
        <button type="button" className="dk-act dk-act--next" disabled={busy || (!chair && !waiting.length)} onClick={() => next("served")}>
          <strong>{waiting.length ? t("next") : t("finish")}</strong>
          <span>{waiting.length ? t("nextIs", { name: nameOf(waiting[0]) }) : t("nextNobody")}</span>
        </button>
        )}
        <button type="button" className="dk-act dk-act--add" disabled={busy} onClick={() => walkIn()}>
          <strong>+ {t("addWalkIn")}</strong>
          <span>{t("addWalkInHint")}</span>
        </button>
      </div>

      {upNext && (
        <section className={`dk-tell${isTold(upNext) ? " dk-tell--done" : ""}`}>
          <p>{isTold(upNext) ? `✓ ${t("told", { name: nameOf(upNext) })}` : t(stageOf(upNext) === "turn" ? "tellTurn" : "tellNear", { name: nameOf(upNext) })}</p>
          <Contact entry={upNext} shop={shop} big={!isTold(upNext)} onContact={onContact} />
        </section>
      )}

      <div aria-live="polite">{notice && <Note kind={notice.kind}>{notice.text}</Note>}</div>

      <div className="dk-split">
        <button type="button" className="btn btn-link" aria-expanded={adding} onClick={() => setAdding((a) => !a)}>{t("addDetails")}</button>
        {!onBreak && <button type="button" className="dk-later" aria-expanded={pausing} onClick={() => setPausing((p) => !p)}>{t("takeBreak")}</button>}
      </div>
      {pausing && !onBreak && (
        <div className="dk-panel">
          <p className="dk-h3">{t("breakHowLong")}</p>
          <div className="dk-mins">
            {[10, 20, 30].map((m) => <button key={m} type="button" className="btn btn-outline-primary btn-lg" disabled={busy} onClick={() => pause(m)}>{mins(m)}</button>)}
            <button type="button" className="btn btn-outline-primary btn-lg" disabled={busy} onClick={() => pause(null)}>{t("breakUnknown")}</button>
          </div>
          <p className="dk-muted mb-0">{t("breakHint")}</p>
        </div>
      )}
      {adding && <AddForm key={barber.id} services={barber.services} busy={busy} onAdd={async (extra) => (await walkIn(extra)) && setAdding(false)} />}

      <section>
        <h2 className="dk-h2">{t("waitingList")} {waiting.length > 0 && <span className="dk-muted">{num(waiting.length)}</span>}</h2>
        {waiting.length ? (
          <ol className="dk-list dk-waiting">
            {waiting.map((e, i) => (
              <li key={e.id}>
                <span className="dk-waiting__n">{num(i + 1)}</span>
                <div className="dk-waiting__who">
                  <strong><bdi>{nameOf(e)}</bdi></strong>
                  <span className="dk-muted">{list(pick(e, "serviceName"), e.waitMinutes > 0 && t("afterTime", { time: mins(e.waitMinutes) }))}</span>
                  <span className="dk-tags">
                    {e.type === "priority" && <span className="dk-tag dk-tag--pay">{t("tagPriority")}</span>}
                    {e.source === "qr" && <span className="dk-tag">{t("tagHere")}</span>}
                    {e.source === "web" && e.confirm?.state === "confirmed" && <span className="dk-tag dk-tag--on">{t("tagComing")}</span>}
                    {isTold(e) && e.confirm?.state !== "confirmed" && <span className="dk-tag">{t("tagTold")}</span>}
                  </span>
                </div>
                <div className="dk-waiting__tools">
                  <Contact entry={e} shop={shop} onContact={onContact} />
                  {i === 0 && waiting.slice(1).some((o) => o.type === e.type) && (
                    <button type="button" className="dk-later" disabled={busy} aria-label={t("postponeFor", { name: nameOf(e) })} onClick={() => postpone(e)}>{t("postpone")}</button>
                  )}
                  <button
                    type="button"
                    className="dk-x"
                    aria-label={`${t("notHere")}: ${nameOf(e)}`}
                    title={t("notHere")}
                    disabled={busy}
                    onClick={() => window.confirm(t("notHereSure", { name: nameOf(e) })) && act("/api/queue/update", { entryId: e.id, status: "no_show" }, () => t("removed", { name: nameOf(e) }))}
                  >
                    ×
                  </button>
                </div>
              </li>
            ))}
          </ol>
        ) : (
          <p className="dk-muted">{t("ownerNoWaiting")} <Link to="/dashboard/qr">{t("qrTitle")}</Link></p>
        )}
      </section>

      <InstallCard />

      <details className="dk-more" onToggle={(e) => setShowLog(e.currentTarget.open)}>
        <summary>{t("activity")}</summary>
        <ActivityLog events={activity} showNames />
      </details>
    </div>
  );
}

function AddForm({ services, busy, onAdd }) {
  const { t, pick } = useLang();
  const [name, setName] = useState("");
  const [serviceId, setServiceId] = useState(String(services[0]?.id ?? ""));
  return (
    <form className="dk-panel" onSubmit={(e) => { e.preventDefault(); onAdd({ name: name.trim() || undefined, serviceId: Number(serviceId) }); }}>
      <fieldset className="mb-3">
        <legend className="form-label">{t("service")}</legend>
        <div className="dk-picks">
          {services.map((s) => (
            <div key={s.id}>
              <input className="btn-check" type="radio" name="add-service" id={`add-${s.id}`} value={s.id} checked={serviceId === String(s.id)} onChange={(e) => setServiceId(e.target.value)} />
              <label className="dk-pick" htmlFor={`add-${s.id}`}><strong>{pick(s, "name")}</strong></label>
            </div>
          ))}
        </div>
      </fieldset>
      <FormField id="add-name" label={t("nameOptional")}>
        <input type="text" dir="auto" maxLength={40} className="form-control" value={name} onChange={(e) => setName(e.target.value)} />
      </FormField>
      <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>{t("addToLine")}</button>
    </form>
  );
}
