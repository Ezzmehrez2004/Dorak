import { useEffect, useRef, useState } from "react";
import { useAuth } from "../context/AuthContext.jsx";
import { useLang } from "../i18n/LangContext.jsx";
import { validateCode } from "../utils/validation.js";
import FormField from "./FormField.jsx";
import { Note } from "./States.jsx";

/*
 * Second step of sign-up: enter the 6-digit SMS code.
 * No SMS gateway is connected yet. When the server runs with SMS_MODE=demo
 * it returns the code as `demoCode`, and it is shown on the page. In any
 * other mode the server never returns the code and the box is hidden.
 */
export default function VerifyCodeForm({ pending: first, onVerified, onChangeNumber }) {
  const { verifyCode, resendCode } = useAuth();
  const { t, msg } = useLang();
  const [pending, setPending] = useState(first);
  const [code, setCode] = useState("");
  const [tried, setTried] = useState(false);
  const [fieldError, setFieldError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [now, setNow] = useState(Date.now());
  const input = useRef(null);

  useEffect(() => {
    input.current?.focus();
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const resendIn = Math.max(0, Math.ceil((pending.resendAvailableAt - now) / 1000));
  const clientError = validateCode({ code }).code;

  const submit = async (event) => {
    event.preventDefault();
    setTried(true);
    setNotice(null);
    if (clientError) return input.current?.focus();
    setBusy(true);
    try {
      onVerified(await verifyCode(pending.pendingId, code.trim()));
    } catch (err) {
      setBusy(false);
      setFieldError(err.fields?.code || null);
      if (!err.fields?.code) setNotice({ kind: "bad", text: msg(err.message) });
      input.current?.focus();
    }
    return undefined;
  };

  const resend = async () => {
    setBusy(true);
    setNotice(null);
    try {
      setPending(await resendCode(pending.pendingId));
      setCode("");
      setTried(false);
      setFieldError(null);
      setNotice({ kind: "good", text: t("resent") });
    } catch (err) {
      setNotice({ kind: "bad", text: msg(err.message) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form className="dk-panel" onSubmit={submit} noValidate>
      <p>
        {t("verifySent")} <bdi dir="ltr"><strong>{pending.phoneMasked}</strong></bdi>
      </p>
      {pending.demoCode && (
        <Note kind="warn">
          {t("verifyDemo")} <strong className="dk-code">{pending.demoCode}</strong>
        </Note>
      )}
      {notice && <Note kind={notice.kind}>{notice.text}</Note>}
      <FormField id="verify-code" label={t("verifyCode")} error={(tried && clientError) || fieldError}>
        <input
          ref={input}
          type="text"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          dir="ltr"
          className="form-control dk-code-input"
          value={code}
          onChange={(e) => {
            setCode(e.target.value.replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d)).replace(/\D/g, ""));
            setFieldError(null);
          }}
        />
      </FormField>
      <button type="submit" className="btn btn-primary btn-lg w-100" disabled={busy}>
        {busy ? t("verifying") : t("verifyBtn")}
      </button>
      <div className="dk-split mt-3">
        <button type="button" className="btn btn-link" onClick={resend} disabled={resendIn > 0 || busy}>
          {resendIn > 0 ? t("resendIn", { n: resendIn }) : t("resend")}
        </button>
        <button type="button" className="btn btn-link" onClick={onChangeNumber}>
          {t("changeNumber")}
        </button>
      </div>
    </form>
  );
}
