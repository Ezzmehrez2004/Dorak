import { post } from "../api/api.js";
import { formatMins, useLang } from "../i18n/LangContext.jsx";
import { WHATSAPP } from "../i18n/strings.js";
import { ChatIcon, PhoneIcon } from "./Icons.jsx";

/*
 * Reaching a customer from the barber's screen: WhatsApp opens on their chat
 * with the message written, the phone button opens the dialer. The number
 * itself is never shown here.
 */
const isPhone = /Android|iPhone|iPad|iPod/.test(navigator.userAgent);

// Which message fits their place: the chair is theirs, they're next, or still far.
export function stageOf(entry) {
  if (entry.status === "in_chair" || entry.position === 1) return "turn";
  return entry.position === 2 ? "near" : "later";
}
export const wasTold = (entry) => entry.contacted?.includes(stageOf(entry));

function messageFor(entry, shop) {
  const lang = entry.lang === "en" ? "en" : "ar";
  const num = (n) => new Intl.NumberFormat(lang === "ar" ? "ar-EG" : "en-GB").format(n);
  const values = {
    name: entry.customerName.trim().split(/\s+/)[0],
    shop: (lang === "ar" && shop.nameAr) || shop.name,
    n: num(entry.position - 1),
    time: formatMins(lang, Math.max(5, entry.waitMinutes)),
    link: `${window.location.origin}${import.meta.env.BASE_URL.replace(/\/$/, "")}/my-turn/${entry.id}`,
  };
  return WHATSAPP[lang][stageOf(entry)].replace(/\{(\w+)\}/g, (_, k) => values[k]);
}

export default function Contact({ entry, shop, big = false, onContact }) {
  const { t } = useLang();
  if (!entry.phone) return null;
  const international = `20${entry.phone.slice(1)}`; // 010... -> 2010...
  const name = entry.customerName;
  // Marks it without holding up WhatsApp; the mark is a reminder, not proof it was sent.
  const mark = (kind) => () => {
    onContact?.(entry, kind);
    post("/api/queue/contacted", { entryId: entry.id, kind }).catch(() => {});
  };
  return (
    <span className={`dk-reach${big ? " dk-reach--big" : ""}`}>
      <a
        className="dk-reach__wa"
        href={`https://wa.me/${international}?text=${encodeURIComponent(messageFor(entry, shop))}`}
        target={isPhone ? undefined : "_blank"} // on a phone this opens the app and Dorak stays put
        rel="noreferrer"
        aria-label={t("waFor", { name })}
        onClick={mark(stageOf(entry))}
      >
        <ChatIcon />
        {big && t("wa")}
      </a>
      <a className="dk-reach__call" href={`tel:+${international}`} aria-label={t("callFor", { name })} onClick={mark("call")}>
        <PhoneIcon />
        {big && t("call")}
      </a>
    </span>
  );
}
