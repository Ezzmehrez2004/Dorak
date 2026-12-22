import { useEffect, useState } from "react";
import { useLang } from "../i18n/LangContext.jsx";
import { alertState, carryTurnToHomeScreen, isIos, isInstalled, keepAlerts, turnOnAlerts } from "../push.js";
import IosSteps from "./IosSteps.jsx";

// Under a waiting ticket: turn on "your turn is close", or say how.
export default function AlertCard() {
  const { t, lang } = useLang();
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    alertState().then((s) => live && setState(s)).catch(() => live && setState("browser"));
    keepAlerts(lang);
    if (isIos && !isInstalled()) carryTurnToHomeScreen();
    return () => { live = false; };
  }, [lang]);

  const turnOn = async () => {
    setBusy(true);
    try {
      setState(await turnOnAlerts(lang));
    } catch {
      setState("failed");
    } finally {
      setBusy(false);
    }
  };

  if (!state) return null;
  if (state === "on") {
    return (
      <div className="dk-alert dk-alert--on" role="status">
        <p><strong>{t("alertIsOn")}</strong></p>
        <p className="dk-muted">{t("alertBackup")}</p>
      </div>
    );
  }
  return (
    <div className="dk-alert">
      {state === "ios" && (
        <>
          <strong>{t("alertIos")}</strong>
          <IosSteps steps={["ios1", "ios2", "ios3"]} />
        </>
      )}
      {(state === "off" || state === "failed") && (
        <>
          <button type="button" className="btn btn-primary btn-lg" onClick={turnOn} disabled={busy}>
            {busy ? t("alertBusy") : t("alertOn")}
          </button>
          <p className="dk-muted" role={state === "failed" ? "alert" : undefined}>{t(state === "failed" ? "alertFailed" : "alertHint")}</p>
        </>
      )}
      {state === "denied" && <span role="alert">{t("alertDenied")}</span>}
      {state === "browser" && <span>{t("alertBrowser")}</span>}
    </div>
  );
}
