import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { get, post } from "../api/api.js";
import FormField from "../components/FormField.jsx";
import { resting, useHours } from "../components/Hours.jsx";
import Line from "../components/Line.jsx";
import { EmptyState, LoadingState, Note } from "../components/States.jsx";
import { FEATURES, POLL_MS, RULES } from "../config.js";
import { useAuth } from "../context/AuthContext.jsx";
import { useApi } from "../hooks/useApi.js";
import { useHome } from "../hooks/useHome.js";
import { useLang } from "../i18n/LangContext.jsx";
import { validateGuest, validateJoin } from "../utils/validation.js";
import { BarberProblem } from "./BarberPage.jsx";

const ORDER = ["serviceId", "type", "acceptFee", "name", "phone"];
const idOf = (values) => ({ serviceId: `service-${values.first}`, type: "type-walk_in", acceptFee: "accept-fee", name: "join-name", phone: "join-phone" });

/*
 * Route "/barbers/:barberId/join". Works with or without an account: a guest
 * types a name and number, and their turn is kept on this phone.
 * ?here=1 comes from the shop's QR code.
 */
export default function JoinQueuePage() {
  const { barberId } = useParams();
  const [params] = useSearchParams();
  const atShop = params.get("here") === "1";
  const navigate = useNavigate();
  const home = useHome();
  const { user, loading: checking, refreshUser } = useAuth();
  const { t, lang, mins, pick, date, msg } = useLang();
  const h = useHours();
  const { data: barber, loading, error, reload } = useApi(() => get("/api/barber", { id: barberId }), [barberId], { pollMs: POLL_MS });
  const me = useApi(() => get("/api/me"), [user?.id], { skip: user?.role !== "customer" });

  const [values, setValues] = useState({ serviceId: "", type: "walk_in", acceptFee: false, name: "", phone: "" });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [serverError, setServerError] = useState(null);
  const top = useRef(null);

  const blocked = me.data?.strikes?.blocked ?? false;
  // While priority is archived it counts as unavailable, so only the regular line is offered.
  const priorityFull = !FEATURES.priority || (barber?.priorityFull ?? false);
  // The first service is the usual one: start with it chosen.
  useEffect(() => {
    if (barber?.services.length) setValues((v) => (v.serviceId ? v : { ...v, serviceId: String(barber.services[0].id) }));
  }, [barber]);
  useEffect(() => {
    if (blocked && !priorityFull) setValues((v) => ({ ...v, type: "priority" }));
    else if (priorityFull) setValues((v) => ({ ...v, type: "walk_in", acceptFee: false }));
  }, [blocked, priorityFull]);

  if (checking || (loading && !barber) || (me.loading && !me.data)) return <div className="container dk-page"><LoadingState /></div>;
  if (error && !barber) return <BarberProblem error={error} reload={reload} />;

  const { shop } = barber;
  if (!(atShop ? shop.open || shop.door : shop.open)) {
    return (
      <div className="container dk-page">
        <EmptyState title={t("shopClosed", { shop: pick(shop, "name") })} message={h.opens(shop)}>
          <Link to={home} className="btn btn-primary">{t("findBarber")}</Link>
        </EmptyState>
      </div>
    );
  }

  const guest = !user;
  const problems = { ...validateJoin(values, barber.services.map((s) => s.id)), ...(guest ? validateGuest(values) : {}) };
  const shown = (field) => (tried && problems[field]) || serverError?.fields?.[field] || null;
  const set = (field) => (e) => {
    const value = e.target.type === "checkbox" ? e.target.checked : e.target.value;
    setValues((v) => ({ ...v, [field]: value }));
    setServerError(null);
  };

  const submit = async (event) => {
    event.preventDefault();
    setTried(true);
    setServerError(null);
    const first = ORDER.find((f) => problems[f]);
    if (first) {
      document.getElementById(idOf({ first: barber.services[0]?.id })[first])?.focus();
      return;
    }
    setBusy(true);
    try {
      const ticket = await post("/api/queue/join", {
        barberId: barber.id, serviceId: values.serviceId, type: values.type, acceptFee: values.acceptFee, atShop, lang,
        ...(guest ? { name: values.name, phone: values.phone } : {}),
      });
      if (guest) await refreshUser();
      navigate(`/my-turn/${ticket.id}`, { replace: true });
    } catch (err) {
      setServerError(err);
      setBusy(false);
      top.current?.scrollIntoView({ block: "center" });
    }
  };

  const name = pick(barber, "name");
  const wait = values.type === "priority" ? barber.priorityWaitMinutes : barber.waitMinutes;
  const waiting = barber.queueLength - (barber.chairBusy ? 1 : 0);
  // Preview: you at the end of the line, or behind other priority customers.
  const place = values.type === "priority" ? barber.priorityWaiting + 1 : waiting + 1;

  return (
    <div className="container dk-page dk-narrow">
      <h1 className="dk-h1">{t("joinTitle", { name })}</h1>

      <div className="dk-stage dk-stage--slim">
        <Line busy={barber.chairBusy} waiting={waiting + 1} you={place} className="dk-line--mid" />
        <p className="dk-stage__say">{resting(barber) ? h.breakText(barber.onBreak) : wait <= 0 ? t("waitNone") : t("waitIfJoin", { time: mins(wait) })}</p>
      </div>
      {barber.onBreak && !resting(barber) && <Note kind="warn">{h.breakText(barber.onBreak)}. {t("breakCounted")}</Note>}
      {shop.open && wait > shop.closesIn && <Note kind="warn">{t("afterClosing", { time: h.clock(shop.closesMin) })}</Note>}
      {barber.stale && <Note kind="warn">{t("staleWarning")}</Note>}

      <div ref={top}>
        {serverError && (
          <Note kind="bad">
            {msg(serverError.message)}{" "}
            {serverError.status === 409 && user && !serverError.fields?.type && <Link to="/my-turn">{t("openTicket")}</Link>}
          </Note>
        )}
        {blocked && (
          <Note kind="warn">
            {t("blocked", { n: me.data.strikes.strikes, date: date(me.data.strikes.blockedUntil, { day: "numeric", month: "long" }) })}{" "}
            {FEATURES.priority && (priorityFull ? t("priorityFull") : t("blockedPriority"))}
          </Note>
        )}
      </div>

      <form className="dk-form" onSubmit={submit} noValidate>
        <fieldset>
          <legend className="dk-h3">{t("chooseService")}</legend>
          <div className="dk-picks">
            {barber.services.map((s) => (
              <div key={s.id}>
                <input className="btn-check" type="radio" name="service" id={`service-${s.id}`} value={s.id} checked={values.serviceId === String(s.id)} onChange={set("serviceId")} />
                <label className="dk-pick" htmlFor={`service-${s.id}`}>
                  <strong>{pick(s, "name")}</strong>
                  <span>{t("egp", { n: s.price })}</span>
                </label>
              </div>
            ))}
          </div>
        </fieldset>

        {FEATURES.priority && <fieldset>
          <legend className="dk-h3">{t("howWait")}</legend>
          <div className="dk-picks dk-picks--two">
            <div>
              <input className="btn-check" type="radio" name="type" id="type-walk_in" value="walk_in" checked={values.type === "walk_in"} onChange={set("type")} disabled={blocked} />
              <label className="dk-pick" htmlFor="type-walk_in">
                <strong>{t("walkIn")}</strong>
                <span>{t("walkInHint")}</span>
              </label>
            </div>
            <div>
              <input className="btn-check" type="radio" name="type" id="type-priority" value="priority" checked={values.type === "priority"} onChange={set("type")} disabled={priorityFull} />
              <label className="dk-pick" htmlFor="type-priority">
                <strong>
                  {t("priority")} +{t("egp", { n: barber.priorityFee })}
                </strong>
                <span>{priorityFull ? t("priorityFull") : t("priorityHint", { time: barber.priorityWaitMinutes <= 0 ? t("waitNone") : mins(barber.priorityWaitMinutes) })}</span>
              </label>
            </div>
          </div>
          {shown("type") && <div className="invalid-feedback d-block">{msg(shown("type"))}</div>}
          {values.type === "priority" && (
            <div className="form-check mt-3">
              <input className={`form-check-input${shown("acceptFee") ? " is-invalid" : ""}`} type="checkbox" id="accept-fee" checked={values.acceptFee} onChange={set("acceptFee")} />
              <label className="form-check-label" htmlFor="accept-fee">{t("acceptFee", { n: barber.priorityFee })}</label>
              {shown("acceptFee") && <div className="invalid-feedback d-block">{msg(shown("acceptFee"))}</div>}
            </div>
          )}
        </fieldset>}

        {guest ? (
          <div className="dk-two">
            <FormField id="join-name" label={t("yourName")} hint={t("yourNameHint")} error={shown("name")} className="">
              <input type="text" autoComplete="name" dir="auto" className="form-control" value={values.name} onChange={set("name")} />
            </FormField>
            <FormField id="join-phone" label={t("mobile")} hint={t("phoneSeen")} error={shown("phone")} className="">
              <input type="tel" inputMode="tel" autoComplete="tel" dir="ltr" className="form-control" value={values.phone} onChange={set("phone")} />
            </FormField>
          </div>
        ) : (
          <p className="dk-muted mb-0">{t("joiningAs", { name: user.name })}</p>
        )}

        <p className="dk-muted mb-0">{atShop ? t("joinHereNote") : FEATURES.autoMoveBack ? t("joinRules", { n: RULES.confirmWindowMinutes }) : t("joinRulesText")}</p>

        <div className="dk-submit">
          <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy || user?.role === "owner" || (blocked && priorityFull)}>
            {busy ? t("joining") : t("joinLine")}
          </button>
        </div>
        {guest && (
          <p className="text-center mb-0">
            {t("haveAccount")}{" "}
            <Link to="/login" state={{ from: `/barbers/${barber.id}/join${atShop ? "?here=1" : ""}` }}>{t("login")}</Link>
          </p>
        )}
      </form>
    </div>
  );
}
