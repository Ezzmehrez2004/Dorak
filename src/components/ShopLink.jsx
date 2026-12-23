import { useState } from "react";
import { useLang } from "../i18n/LangContext.jsx";

// The link an owner shares with people at home. The QR code is for people in the shop.
export default function ShopLink({ url, shopName }) {
  const { t } = useLang();
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      window.prompt(t("linkCopy"), url); // the browser won't copy for us: let them do it
    }
  };
  const share = () => navigator.share({ text: t("linkText", { shop: shopName }), url }).catch(() => {}); // closed without sharing
  return (
    <section className="dk-panel dk-noprint dk-link">
      <h2 className="dk-h2">{t("linkTitle")}</h2>
      <p>{t("linkLead")}</p>
      <p className="dk-link__url"><a href={url} target="_blank" rel="noreferrer" dir="ltr">{url.replace(/^https?:\/\//, "")}</a></p>
      <div className="dk-btns mb-0">
        <button type="button" className="btn btn-primary btn-lg" onClick={copy} aria-live="polite">{copied ? `✓ ${t("linkCopied")}` : t("linkCopy")}</button>
        {navigator.share && <button type="button" className="btn btn-outline-primary btn-lg" onClick={share}>{t("linkShare")}</button>}
      </div>
    </section>
  );
}
