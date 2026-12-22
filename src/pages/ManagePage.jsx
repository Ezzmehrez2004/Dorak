import { useEffect, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { get, post } from "../api/api.js";
import FormField from "../components/FormField.jsx";
import { useHours } from "../components/Hours.jsx";
import { PinForm } from "../components/OwnerArea.jsx";
import { photoUrl, shrinkPhoto } from "../components/Photos.jsx";
import { ErrorState, LoadingState, Note } from "../components/States.jsx";
import { useApi } from "../hooks/useApi.js";
import { useLang } from "../i18n/LangContext.jsx";

const WEEK = [6, 0, 1, 2, 3, 4, 5]; // the week starts on Saturday

/*
 * Saves one thing and reports back next to it.
 *   const { save, busy, note, error } = useSave(onSaved);
 */
function useSave(onSaved) {
  const { t, msg } = useLang();
  const { wasLocked } = useOutletContext();
  const [state, setState] = useState({ busy: false, note: null, error: null });
  const save = async (path, body, done = t("saved")) => {
    setState({ busy: true, note: null, error: null });
    try {
      await post(`/api/manage/${path}`, body);
      onSaved?.();
      setState({ busy: false, note: { kind: "good", text: done }, error: null });
      return true;
    } catch (err) {
      if (!wasLocked(err)) setState({ busy: false, note: err.fields ? null : { kind: "bad", text: msg(err.message) }, error: err });
      return false;
    }
  };
  const view = <div aria-live="polite">{state.note && <Note kind={state.note.kind}>{state.note.text}</Note>}</div>;
  return { save, busy: state.busy, fields: state.error?.fields ?? {}, note: view };
}

// Route "/dashboard/manage": everything about the shop the owner can change.
export default function ManagePage() {
  const { t, pick } = useLang();
  const { wasLocked } = useOutletContext();
  const { data, loading, error, reload } = useApi(() => get("/api/manage/shop"), []);
  useEffect(() => { wasLocked(error); }, [error, wasLocked]);
  if (loading && !data) return <LoadingState />;
  if (error && !data) return error.status === 423 ? null : <ErrorState error={error} onRetry={reload} />;
  const { shop, barbers, maxPhotos } = data;
  return (
    <>
      <h1 className="dk-h1">{pick(shop, "name")}</h1>
      <section><h2 className="dk-h2">{t("hoursTitle")}</h2><HoursForm shop={shop} onSaved={reload} /></section>
      <section><h2 className="dk-h2">{t("address")}</h2><AddressForm shop={shop} onSaved={reload} /></section>
      <section>
        <h2 className="dk-h2">{t("navBarbers")}</h2>
        {barbers.map((b) => <Barber key={b.id} barber={b} maxPhotos={maxPhotos} onSaved={reload} />)}
        <Fold label={`+ ${t("addBarber")}`}>{(close) => <BarberForm onSaved={() => { close(); reload(); }} />}</Fold>
      </section>
      <section>
        <h2 className="dk-h2">{t("security")}</h2>
        <Fold label={t("changePin")}>{(close) => <PinForm onDone={close} />}</Fold>
        <Fold label={t("changePassword")}>{() => <PasswordForm />}</Fold>
      </section>
    </>
  );
}

// A button that opens a form under it.
function Fold({ label, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="dk-fold">
      <button type="button" className="btn btn-link" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{label}</button>
      {open && <div className="dk-panel">{children(() => setOpen(false))}</div>}
    </div>
  );
}

function HoursForm({ shop, onSaved }) {
  const { t } = useLang();
  const h = useHours();
  const { save, busy, note } = useSave(onSaved);
  const [v, setV] = useState({ opensMin: shop.opensMin, closesMin: shop.closesMin, daysOff: shop.daysOff });
  const opening = Array.from({ length: 48 }, (_, i) => i * 30);
  const closing = Array.from({ length: 47 }, (_, i) => v.opensMin + (i + 2) * 30);
  if (!opening.includes(v.opensMin)) opening.push(v.opensMin);
  if (!closing.includes(v.closesMin)) closing.push(v.closesMin);
  const setOpens = (opensMin) =>
    setV((o) => {
      // Keep the closing time where it is on the clock.
      let closesMin = o.closesMin % 1440;
      while (closesMin <= opensMin) closesMin += 1440;
      return { ...o, opensMin, closesMin };
    });
  const toggle = (d) => setV((o) => ({ ...o, daysOff: o.daysOff.includes(d) ? o.daysOff.filter((x) => x !== d) : [...o.daysOff, d].sort() }));
  return (
    <form onSubmit={(e) => { e.preventDefault(); save("hours", v); }}>
      <div className="dk-two dk-two--keep">
        <FormField id="opens" label={t("opensAt")}>
          <select className="form-select" value={v.opensMin} onChange={(e) => setOpens(Number(e.target.value))}>
            {opening.map((m) => <option key={m} value={m}>{h.clock(m)}</option>)}
          </select>
        </FormField>
        <FormField id="closes" label={t("closesAt")}>
          <select className="form-select" value={v.closesMin} onChange={(e) => setV((o) => ({ ...o, closesMin: Number(e.target.value) }))}>
            {closing.map((m) => <option key={m} value={m}>{h.clock(m)}</option>)}
          </select>
        </FormField>
      </div>
      <fieldset className="mb-3">
        <legend className="form-label">{t("daysOff")}</legend>
        <div className="dk-days">
          {WEEK.map((d) => (
            <button key={d} type="button" aria-pressed={v.daysOff.includes(d)} onClick={() => toggle(d)}>{h.dayName(d)}</button>
          ))}
        </div>
      </fieldset>
      {note}
      <button type="submit" className="btn btn-primary" disabled={busy}>{t("save")}</button>
    </form>
  );
}

function AddressForm({ shop, onSaved }) {
  const { t } = useLang();
  const { save, busy, fields, note } = useSave(onSaved);
  const [v, setV] = useState({ addressAr: shop.addressAr ?? shop.address, address: shop.address });
  return (
    <form onSubmit={(e) => { e.preventDefault(); save("address", v); }}>
      <Pair v={v} setV={setV} fields={fields} id="addr" ar="addressAr" en="address" label={t("address")} max={160} />
      {note}
      <button type="submit" className="btn btn-primary" disabled={busy}>{t("save")}</button>
    </form>
  );
}

// The Arabic text, and the English one for customers who read English.
function Pair({ v, setV, fields, id, ar, en, label, max }) {
  const { t } = useLang();
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));
  return (
    <div className="dk-two">
      <FormField id={`${id}-ar`} label={label} error={fields[ar]}>
        <input type="text" dir="auto" maxLength={max} className="form-control" value={v[ar]} onChange={set(ar)} />
      </FormField>
      <FormField id={`${id}-en`} label={t("inEnglish", { what: label })} error={fields[en]}>
        <input type="text" dir="ltr" maxLength={max} className="form-control" value={v[en]} onChange={set(en)} />
      </FormField>
    </div>
  );
}

function BarberForm({ barber, onSaved }) {
  const { t } = useLang();
  const { save, busy, fields, note } = useSave(onSaved);
  const [v, setV] = useState({
    nameAr: barber?.nameAr ?? barber?.name ?? "", name: barber?.name ?? "",
    specialtyAr: barber?.specialtyAr ?? barber?.specialty ?? "", specialty: barber?.specialty ?? "", years: barber?.years ?? "",
  });
  const id = `b${barber?.id ?? "new"}`;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save("barber", { ...v, id: barber?.id }); }}>
      <Pair v={v} setV={setV} fields={fields} id={`${id}-name`} ar="nameAr" en="name" label={t("barberName")} max={60} />
      <Pair v={v} setV={setV} fields={fields} id={`${id}-spec`} ar="specialtyAr" en="specialty" label={t("goodAt")} max={60} />
      <FormField id={`${id}-years`} label={t("yearsLabel")} error={fields.years}>
        <input type="number" inputMode="numeric" min="0" max="70" className="form-control dk-short" value={v.years} onChange={(e) => setV((o) => ({ ...o, years: e.target.value }))} />
      </FormField>
      {!barber && <p className="dk-muted">{t("addBarberNote")}</p>}
      {note}
      <button type="submit" className="btn btn-primary" disabled={busy}>{barber ? t("save") : t("addBarber")}</button>
    </form>
  );
}

function Barber({ barber, maxPhotos, onSaved }) {
  const { t, pick, mins } = useLang();
  const { save, busy, note } = useSave(onSaved);
  const name = pick(barber, "name");
  return (
    <details className="dk-man">
      <summary>
        {barber.photos[0] ? <img src={photoUrl(barber.photos[0])} alt="" /> : <span className="dk-man__none" aria-hidden="true" />}
        <span><strong>{name}</strong> <span className="dk-muted">{t("manSummary", { s: barber.services.length, p: barber.photos.length })}</span></span>
      </summary>
      <div className="dk-man__in">
        <h3 className="dk-h3">{t("photosTitle")}</h3>
        <PhotoEditor barber={barber} max={maxPhotos} onSaved={onSaved} />

        <h3 className="dk-h3">{t("services")}</h3>
        {barber.services.map((s) => (
          <Fold key={s.id} label={<><strong>{pick(s, "name")}</strong> <span className="dk-muted">{t("egp", { n: s.price })}</span> <span className="dk-muted">{mins(s.duration)}</span></>}>
            {(close) => <ServiceForm barberId={barber.id} service={s} last={barber.services.length === 1} onSaved={() => { close(); onSaved(); }} />}
          </Fold>
        ))}
        <Fold label={`+ ${t("addService")}`}>{(close) => <ServiceForm barberId={barber.id} onSaved={() => { close(); onSaved(); }} />}</Fold>

        <h3 className="dk-h3 mt-4">{t("barberDetails")}</h3>
        <BarberForm barber={barber} onSaved={onSaved} />
        <p className="mt-3 mb-0">
          <button type="button" className="btn btn-link dk-danger" disabled={busy} onClick={() => window.confirm(t("removeBarberSure", { name })) && save("barber/remove", { id: barber.id })}>{t("removeBarber", { name })}</button>
        </p>
        {note}
      </div>
    </details>
  );
}

function ServiceForm({ barberId, service, last, onSaved }) {
  const { t } = useLang();
  const { save, busy, fields, note } = useSave(onSaved);
  const [v, setV] = useState({ nameAr: service?.nameAr ?? service?.name ?? "", name: service?.name ?? "", duration: service?.duration ?? "", price: service?.price ?? "" });
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));
  const id = `s${barberId}-${service?.id ?? "new"}`;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save("service", { ...v, barberId, id: service?.id }); }}>
      <div className="dk-two dk-two--keep">
        <FormField id={`${id}-price`} label={t("priceLabel")} error={fields.price}>
          <input type="number" inputMode="numeric" min="0" className="form-control" value={v.price} onChange={set("price")} />
        </FormField>
        <FormField id={`${id}-mins`} label={t("minutesLabel")} error={fields.duration}>
          <input type="number" inputMode="numeric" min="5" max="240" className="form-control" value={v.duration} onChange={set("duration")} />
        </FormField>
      </div>
      <Pair v={v} setV={setV} fields={fields} id={`${id}-name`} ar="nameAr" en="name" label={t("serviceName")} max={60} />
      {note}
      <div className="dk-split">
        <button type="submit" className="btn btn-primary" disabled={busy}>{service ? t("save") : t("addService")}</button>
        {service && !last && <button type="button" className="btn btn-link dk-danger" disabled={busy} onClick={() => window.confirm(t("removeServiceSure")) && save("service/remove", { barberId, id: service.id })}>{t("remove")}</button>}
      </div>
    </form>
  );
}

function PhotoEditor({ barber, max, onSaved }) {
  const { t, pick, msg } = useLang();
  const { wasLocked } = useOutletContext();
  const { save, busy: removing } = useSave(onSaved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const input = useRef(null);
  const room = max - barber.photos.length;

  const add = async (files) => {
    setBusy(true);
    setError(null);
    try {
      for (const file of files.slice(0, room)) {
        let data;
        try {
          data = await shrinkPhoto(file);
        } catch {
          throw new Error("That file isn't a photo we can use.");
        }
        await post("/api/manage/photo", { barberId: barber.id, data });
      }
    } catch (err) {
      if (!wasLocked(err)) setError(msg(err.message));
    } finally {
      setBusy(false);
      onSaved();
    }
  };
  return (
    <div className="mb-4">
      {barber.photos.length > 0 && (
        <ul className="dk-photos dk-photos--edit">
          {barber.photos.map((id, i) => (
            <li key={id}>
              <img src={photoUrl(id)} alt={t("photoAlt", { name: pick(barber, "name"), n: i + 1 })} />
              <button type="button" className="dk-photos__x" disabled={removing} aria-label={t("removePhoto", { n: i + 1 })} onClick={() => window.confirm(t("removePhotoSure")) && save("photo/remove", { id })}>×</button>
            </li>
          ))}
        </ul>
      )}
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => { const files = [...e.target.files]; e.target.value = ""; if (files.length) add(files); }} />
      {room > 0 && <button type="button" className="btn btn-outline-primary" disabled={busy} onClick={() => input.current.click()}>{busy ? t("uploading") : `+ ${t("addPhotos")}`}</button>}
      <p className="form-text mb-0">{t("photosHint", { n: max })}</p>
      {error && <Note kind="bad">{error}</Note>}
    </div>
  );
}

function PasswordForm() {
  const { t } = useLang();
  const [v, setV] = useState({ password: "", next: "" });
  const { save, busy, fields, note } = useSave(() => setV({ password: "", next: "" }));
  const set = (k) => (e) => setV((o) => ({ ...o, [k]: e.target.value }));
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); save("password", v, t("passwordChanged")); }}>
      <FormField id="pw-old" label={t("passwordNow")} error={fields.password}>
        <input type="password" dir="ltr" autoComplete="current-password" className="form-control" value={v.password} onChange={set("password")} />
      </FormField>
      <FormField id="pw-new" label={t("passwordNew")} hint={t("signupHint")} error={fields.next}>
        <input type="password" dir="ltr" autoComplete="new-password" className="form-control" value={v.next} onChange={set("next")} />
      </FormField>
      <p className="dk-muted">{t("passwordNote")}</p>
      {note}
      <button type="submit" className="btn btn-primary" disabled={busy}>{t("changePassword")}</button>
    </form>
  );
}
