import { useEffect, useState } from "react";
import { useLang } from "../i18n/LangContext.jsx";
import { install, isInstalled, isIos } from "../push.js";
import IosSteps from "./IosSteps.jsx";

// "Put Dorak on your phone". Shown only where it can actually be done.
export default function InstallCard() {
  const { t } = useLang();
  const [ready, setReady] = useState(install.available());
  useEffect(() => install.subscribe(() => setReady(install.available())), []);
  if (isInstalled() || (!ready && !isIos)) return null;
  return (
    <aside className="dk-install">
      <div>
        <p className="dk-h3 mb-0">{t("installTitle")}</p>
        <p className="dk-muted">{t("installLead")}</p>
        {isIos && <IosSteps steps={["ios1", "iosInstall2"]} />}
      </div>
      {ready && <button type="button" className="btn btn-outline-primary" onClick={install.run}>{t("installBtn")}</button>}
    </aside>
  );
}
