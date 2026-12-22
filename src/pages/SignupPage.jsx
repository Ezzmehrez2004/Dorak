import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import FormField from "../components/FormField.jsx";
import { Note } from "../components/States.jsx";
import VerifyCodeForm from "../components/VerifyCodeForm.jsx";
import { FEATURES, RULES } from "../config.js";
import { afterLoginPath, useAuth } from "../context/AuthContext.jsx";
import { useForm } from "../hooks/useForm.js";
import { useLang } from "../i18n/LangContext.jsx";
import { validateRegister } from "../utils/validation.js";

const FIELDS = ["name", "phone", "password", "confirmPassword", "acceptRules"];
const idFor = (f) => `signup-${f}`;

// Route "/signup": optional account in two steps, details then SMS code.
export default function SignupPage() {
  const { register } = useAuth();
  const { t, msg } = useLang();
  const navigate = useNavigate();
  const { state } = useLocation();
  const form = useForm({ name: "", phone: "", password: "", confirmPassword: "", acceptRules: false }, validateRegister);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [pending, setPending] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    if (!form.trySubmit(FIELDS, idFor)) return;
    setBusy(true);
    try {
      setPending(await register(form.values));
    } catch (err) {
      setError(err.message);
      if (err.fields) form.setServerErrors(err.fields);
    } finally {
      setBusy(false);
    }
  };

  if (pending) {
    return (
      <div className="container dk-page dk-auth">
        <h1 className="dk-h1">{t("verifyTitle")}</h1>
        <VerifyCodeForm pending={pending} onVerified={(user) => navigate(afterLoginPath(user, state?.from), { replace: true })} onChangeNumber={() => setPending(null)} />
      </div>
    );
  }

  const input = (field, props) => (
    <input className="form-control" value={form.values[field]} onChange={form.change(field)} onBlur={form.blur(field)} {...props} />
  );
  return (
    <div className="container dk-page dk-auth">
      <h1 className="dk-h1">{t("signupTitle")}</h1>
      <p className="dk-lead">{t("signupLead")}</p>
      <form className="dk-panel" onSubmit={submit} noValidate>
        {error && <Note kind="bad">{msg(error)}</Note>}
        <FormField id={idFor("name")} label={t("yourName")} error={form.errorFor("name")}>{input("name", { type: "text", autoComplete: "name", dir: "auto" })}</FormField>
        <FormField id={idFor("phone")} label={t("mobile")} hint={t("mobileHint")} error={form.errorFor("phone")}>{input("phone", { type: "tel", inputMode: "tel", autoComplete: "tel", dir: "ltr" })}</FormField>
        <FormField id={idFor("password")} label={t("password")} hint={t("signupHint")} error={form.errorFor("password")}>{input("password", { type: "password", autoComplete: "new-password", dir: "ltr" })}</FormField>
        <FormField id={idFor("confirmPassword")} label={t("confirmPassword")} error={form.errorFor("confirmPassword")}>{input("confirmPassword", { type: "password", autoComplete: "new-password", dir: "ltr" })}</FormField>
        <h2 className="dk-h3">{t("rulesTitle")}</h2>
        <ul className="dk-rules">
          <li>{FEATURES.autoMoveBack ? t("rule1", { n: RULES.confirmWindowMinutes }) : t("ruleText")}</li>
          <li>{t("rule2")}</li>
          <li>{t("rule3", { n: RULES.strikeLimit, days: RULES.strikeWindowDays, block: RULES.blockDays })}</li>
        </ul>
        <div className="form-check mb-3">
          <input className={`form-check-input${form.errorFor("acceptRules") ? " is-invalid" : ""}`} type="checkbox" id={idFor("acceptRules")} checked={form.values.acceptRules} onChange={form.change("acceptRules")} />
          <label className="form-check-label" htmlFor={idFor("acceptRules")}>{t("acceptRules")}</label>
          {form.errorFor("acceptRules") && <div className="invalid-feedback d-block">{msg(form.errorFor("acceptRules"))}</div>}
        </div>
        <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>{busy ? t("sending") : t("continue")}</button>
      </form>
      <p className="dk-under">{t("alreadyHave")} <Link to="/login" state={state}>{t("login")}</Link></p>
    </div>
  );
}
