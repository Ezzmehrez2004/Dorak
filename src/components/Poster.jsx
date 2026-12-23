import qrcode from "qrcode-generator";
import { useMemo } from "react";
import { useLang } from "../i18n/LangContext.jsx";
import Logo from "./Logo.jsx";

// A QR code as one SVG path, with the 4 blank squares each side that scanners expect.
export function qrPath(url) {
  const qr = qrcode(0, "Q"); // Q: still scans when a quarter is scratched or splashed
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  let path = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) path += `M${x + 4} ${y + 4}h1v1h-1z`;
  return { size: n + 8, path };
}

// The sheet that hangs by the shop's door. Also shown on /owners, without a shop's name.
export default function Poster({ url, shopName }) {
  const { t } = useLang();
  const { size, path } = useMemo(() => qrPath(url), [url]);
  return (
    <div className="dk-poster">
      <Logo className="dk-poster__logo" />
      <p className="dk-poster__title">{t("posterTitle")}</p>
      <svg className="dk-poster__qr" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={url} shapeRendering="crispEdges">
        <rect width={size} height={size} fill="#fff" />
        <path d={path} fill="#06323a" />
      </svg>
      <p className="dk-poster__how">{t("posterLine")}</p>
      <p className="dk-poster__note">{t("posterNote")}</p>
      {shopName && <p className="dk-poster__shop">{shopName}</p>}
    </div>
  );
}
