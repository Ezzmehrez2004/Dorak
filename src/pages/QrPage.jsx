import qrcode from "qrcode-generator";
import { useMemo } from "react";
import Logo from "../components/Logo.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useLang } from "../i18n/LangContext.jsx";

/*
 * Route "/dashboard/qr": the shop's own code on a poster ready to print.
 * It opens /s/:shopId, where customers take their turn. The code never
 * changes, so one print lasts.
 */
export default function QrPage() {
  const { user } = useAuth();
  const { t, pick } = useLang();
  const base = import.meta.env.BASE_URL.replace(/\/$/, "");
  const url = `${window.location.origin}${base}/s/${user.shop.id}`;

  const { size, path } = useMemo(() => {
    const qr = qrcode(0, "Q"); // Q: still scans when a quarter is scratched or splashed
    qr.addData(url);
    qr.make();
    const n = qr.getModuleCount();
    let d = "";
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x + 4} ${y + 4}h1v1h-1z`;
    return { size: n + 8, path: d }; // 4 blank squares each side, as scanners expect
  }, [url]);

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
      <div className="dk-poster">
        <Logo className="dk-poster__logo" />
        <p className="dk-poster__title">{t("posterTitle")}</p>
        <svg className="dk-poster__qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={url} shapeRendering="crispEdges">
          <rect width={size} height={size} fill="#fff" />
          <path d={path} fill="#06323a" />
        </svg>
        <p className="dk-poster__how">{t("posterLine")}</p>
        <p className="dk-poster__note">{t("posterNote")}</p>
        <p className="dk-poster__shop">{pick(user.shop, "name")}</p>
      </div>
      <p className="dk-noprint text-center mt-3"><a href={url} target="_blank" rel="noreferrer">{t("qrTry")}</a></p>
    </div>
  );
}
