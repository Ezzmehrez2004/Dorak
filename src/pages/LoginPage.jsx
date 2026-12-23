import { useState } from "react";
import { get } from "../api/api.js";
import { Link, useLocation, useNavigate } from "react-router-dom";
import FormField from "../components/FormField.jsx";
import { Note } from "../components/States.jsx";
import { afterLoginPath, useAuth } from "../context/AuthContext.jsx";
import { useApi } from "../hooks/useApi.js";
import { useForm } from "../hooks/useForm.js";
import { useHome } from "../hooks/useHome.js";
import { LangSwitch, useLang } from "../i18n/LangContext.jsx";
import { validateLogin } from "../utils/validation.js";

const idFor = (f) => `login-${f}`;

// Route "/login": pick a language, then log in. Owners land on their queue.
export default function LoginPage() {
  const { login, user } = useAuth();
  // A guest's turn is kept by this browser only, and logging in takes its place.
  const { data: me } = useApi(() => get("/api/me"), [], { skip: !user?.guest });
  const { t, msg } = useLang();
  const navigate = useNavigate();
  const home = useHome();
  const { state } = useLocation();
  const form = useForm({ phone: "", password: "" }, validateLogin);
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    setError(null);
    if (!form.trySubmit(["phone", "password"], idFor)) return;
    setBusy(true);
    try {
      const user = await login(form.values);
      navigate(afterLoginPath(user, state?.from), { replace: true });
    } catch (err) {
      setBusy(false);
      setError(err.message);
      if (err.fields) form.setServerErrors(err.fields);
    }
  };

  return (
    <div className="container dk-page dk-auth">
      <LangSwitch className="dk-lang--big" />
      <h1 className="dk-h1">{t("loginTitle")}</h1>
      <p className="dk-lead">{t("loginLead")}</p>
      <form className="dk-panel" onSubmit={submit} noValidate>
        {me?.activeTickets?.length > 0 && <Note kind="warn">{t("loginHasTurn")}</Note>}
        {error && <Note kind="bad">{msg(error)}</Note>}
        <FormField id={idFor("phone")} label={t("mobile")} error={form.errorFor("phone")}>
          <input type="tel" inputMode="tel" autoComplete="username" dir="ltr" className="form-control" value={form.values.phone} onChange={form.change("phone")} onBlur={form.blur("phone")} />
        </FormField>
        <FormField id={idFor("password")} label={t("password")} error={form.errorFor("password")}>
          <input type={show ? "text" : "password"} autoComplete="current-password" dir="ltr" className="form-control" value={form.values.password} onChange={form.change("password")} onBlur={form.blur("password")} />
        </FormField>
        <div className="form-check mb-3">
          <input className="form-check-input" type="checkbox" id="login-show" checked={show} onChange={(e) => setShow(e.target.checked)} />
          <label className="form-check-label" htmlFor="login-show">{t("showPassword")}</label>
        </div>
        <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>{busy ? t("loggingIn") : t("login")}</button>
      </form>
      <p className="dk-under">{t("loginGuest")} <Link to={home}>{t("findBarber")}</Link></p>
      <p>{t("newHere")} <Link to="/signup" state={state}>{t("makeAccount")}</Link></p>
    </div>
  );
}
