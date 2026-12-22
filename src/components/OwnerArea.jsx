import { useCallback, useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { get, post } from "../api/api.js";
import { useLang } from "../i18n/LangContext.jsx";
import FormField from "./FormField.jsx";
import { ErrorState, LoadingState, Note } from "./States.jsx";

const IDLE_MS = 5 * 60 * 1000;

/*
 * Wraps the owner's own pages (shop settings and numbers) in the PIN. It
 * locks again on leaving them, and after five minutes without a touch,
 * because the phone goes back to the barbers.
 */
export default function OwnerArea() {
  const { t } = useLang();
  const [state, setState] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(() => {
    setError(null);
    get("/api/manage/state").then(setState, setError);
  }, []);
  const lock = useCallback(() => {
    setState((s) => s && { ...s, unlocked: false });
    post("/api/manage/lock").catch(() => {});
  }, []);
  useEffect(load, [load]);

  const unlocked = !!state?.unlocked;
  useEffect(() => {
    if (!unlocked) return undefined;
    let timer;
    const touch = () => {
      clearTimeout(timer);
      timer = setTimeout(lock, IDLE_MS);
    };
    touch();
    const events = ["pointerdown", "keydown", "scroll"];
    events.forEach((e) => window.addEventListener(e, touch, { passive: true }));
    return () => {
      clearTimeout(timer);
      events.forEach((e) => window.removeEventListener(e, touch));
      post("/api/manage/lock").catch(() => {});
    };
  }, [unlocked, lock]);

  // For the pages inside: true when an error meant "locked", which this shows instead.
  const wasLocked = useCallback((err) => {
    if (err?.status !== 423) return false;
    setState((s) => ({ ...s, unlocked: false }));
    return true;
  }, []);

  if (error) return <div className="container dk-page"><ErrorState error={error} onRetry={load} /></div>;
  if (!state) return <div className="container dk-page"><LoadingState /></div>;
  if (!unlocked) return <PinDoor hasPin={state.hasPin} onOpen={() => setState({ hasPin: true, unlocked: true })} />;
  return (
    <div className="container dk-page dk-owner">
      <Outlet context={{ wasLocked }} />
      <p className="dk-under"><button type="button" className="btn btn-link" onClick={lock}>{t("lockNow")}</button></p>
    </div>
  );
}

function PinDoor({ hasPin, onOpen }) {
  const { t } = useLang();
  const [resetting, setResetting] = useState(false);
  const setting = !hasPin || resetting;
  return (
    <div className="container dk-page dk-auth">
      <h1 className="dk-h1">{setting ? t(hasPin ? "pinReset" : "pinSetTitle") : t("pinTitle")}</h1>
      <p className="dk-lead">{setting ? t("pinSetLead") : t("pinLead")}</p>
      {setting ? <PinForm onDone={onOpen} /> : <PinEntry onOpen={onOpen} />}
      {hasPin && <button type="button" className="btn btn-link" onClick={() => setResetting((r) => !r)}>{resetting ? t("back") : t("pinForgot")}</button>}
    </div>
  );
}

const PIN_INPUT = { type: "password", inputMode: "numeric", autoComplete: "off", maxLength: 8, dir: "ltr", className: "form-control dk-code-input" };
// Arabic keyboards type Arabic digits.
const digits = (v) => v.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/\D/g, "");

function PinEntry({ onOpen }) {
  const { t, msg } = useLang();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/manage/unlock", { pin });
      onOpen();
    } catch (err) {
      setError(err);
      setPin("");
      setBusy(false);
      document.getElementById("pin")?.focus();
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      {error && !error.fields?.pin && <Note kind="bad">{msg(error.message)}</Note>}
      <FormField id="pin" label={t("pin")} error={error?.fields?.pin}>
        <input {...PIN_INPUT} autoFocus value={pin} onChange={(e) => setPin(digits(e.target.value))} />
      </FormField>
      <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy || pin.length < 4}>{t("pinOpen")}</button>
    </form>
  );
}

// Choosing a PIN, with the shop's password as proof. Also used in the settings.
export function PinForm({ onDone }) {
  const { t, msg } = useLang();
  const [values, setValues] = useState({ password: "", pin: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await post("/api/manage/pin", values);
      setValues({ password: "", pin: "" });
      onDone();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} noValidate>
      {error && !error.fields && <Note kind="bad">{msg(error.message)}</Note>}
      <FormField id="pin-password" label={t("shopPassword")} error={error?.fields?.password}>
        <input type="password" dir="ltr" autoComplete="current-password" className="form-control" value={values.password} onChange={(e) => setValues((v) => ({ ...v, password: e.target.value }))} />
      </FormField>
      <FormField id="new-pin" label={t("newPin")} hint={t("newPinHint")} error={error?.fields?.pin}>
        <input {...PIN_INPUT} value={values.pin} onChange={(e) => { const pin = digits(e.target.value); setValues((v) => ({ ...v, pin })); }} />
      </FormField>
      <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>{t("pinSave")}</button>
    </form>
  );
}
