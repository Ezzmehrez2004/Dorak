import { useMemo } from "react";
import Poster, { qrPath } from "../components/Poster.jsx";
import ShopLink from "../components/ShopLink.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useLang } from "../i18n/LangContext.jsx";

/*
 * Route "/dashboard/qr": the shop's own code on a poster ready to print.
 * It opens /s/:shopId, where customers take their turn. The code never
 * changes, so one print lasts. Under it, the link for people at home.
 */
export default function QrPage() {
  const { user } = useAuth();
  const { t, pick } = useLang();
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const url = `${window.location.origin}${base}/s/${user.shop.id}`;

  const { size, path } = useMemo(() => qrPath(url), [url]);

  const download = () => {
    const px = 24;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size * px;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.scale(px, px);
    ctx.fillStyle = "#06323a";
    ctx.fill(new Path2D(path));
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `dorak-qr-shop-${user.shop.id}.png`;
    a.click();
  };

  return (
    <div className="container dk-page dk-narrow">
      <div className="dk-noprint">
        <h1 className="dk-h1">{t("qrTitle")}</h1>
        <p className="dk-lead">{t("qrLead")}</p>
        <div className="dk-btns">
          <button type="button" className="btn btn-primary btn-lg" onClick={() => window.print()}>{t("qrPrint")}</button>
          <button type="button" className="btn btn-outline-primary btn-lg" onClick={download}>{t("qrDownload")}</button>
        </div>
      </div>
      <Poster url={url} shopName={pick(user.shop, "name")} />
      <p className="dk-noprint text-center mt-3"><a href={url} target="_blank" rel="noreferrer">{t("qrTry")}</a></p>
      <ShopLink url={`${window.location.origin}${base}/shop/${user.shop.id}`} shopName={pick(user.shop, "name")} />
    </div>
  );
}
