import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import arCss from "bootstrap/dist/css/bootstrap.rtl.min.css?url";
import enCss from "bootstrap/dist/css/bootstrap.min.css?url";
import { MESSAGES_AR, PATTERNS_AR, STRINGS } from "./strings.js";

/*
 * Language for the whole site. Arabic first; the choice is remembered on
 * this device. Switching also flips the page direction and swaps
 * Bootstrap's left-to-right stylesheet for its right-to-left one.
 *   const { t, lang, setLang, num, mins, pick, msg } = useLang();
 */
const LangContext = createContext(null);
const KEY = "dorak-lang";

export function savedLang() {
  // ?lang=en in a link wins, so a shop can share either version.
  const asked = new URLSearchParams(window.location.search).get("lang");
  if (asked === "ar" || asked === "en") return asked;
  try {
    return localStorage.getItem(KEY) === "en" ? "en" : "ar";
  } catch {
    return "ar";
  }
}

// Points the page at the right stylesheet; resolves once it has loaded.
// Asked again before that, only the last one counts.
let newest = null;
export function applyLang(lang) {
  const root = document.documentElement;
  root.lang = lang;
  root.dir = lang === "ar" ? "rtl" : "ltr";
  document.title = lang === "ar" ? "دورك | شوف الدور قبل ما تنزل" : "Dorak | See the line before you leave home";
  const old = document.getElementById("bootstrap-css");
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = lang === "ar" ? arCss : enCss;
  newest = link;
  return new Promise((done) => {
    const finish = () => {
      if (link !== newest) {
        link.remove();
        return;
      }
      old?.remove();
      link.id = "bootstrap-css";
      done();
    };
    link.onload = finish;
    link.onerror = finish;
    document.head.prepend(link); // before our own styles, so ours win
  });
}

const fill = (text, params) => (params ? text.replace(/\{(\w+)\}/g, (_, k) => params[k] ?? "") : text);

function arabicMinutes(m, num) {
  if (m === 1) return "دقيقة";
  if (m === 2) return "دقيقتين";
  return `${num(m)} ${m <= 10 ? "دقايق" : "دقيقة"}`;
}
function arabicHours(h, num) {
  if (h === 1) return "ساعة";
  if (h === 2) return "ساعتين";
  return `${num(h)} ${h <= 10 ? "ساعات" : "ساعة"}`;
}

// "2 h 13 min" in either language; used for messages in the customer's language too.
export function formatMins(lang, m) {
  const h = Math.floor(m / 60);
  const rest = m % 60;
  if (lang === "en") return h ? `${h} h${rest ? ` ${rest} min` : ""}` : `${rest} min`;
  const num = (n) => new Intl.NumberFormat("ar-EG").format(n);
  if (!h) return arabicMinutes(rest, num);
  return rest ? `${arabicHours(h, num)} و${arabicMinutes(rest, num)}` : arabicHours(h, num);
}

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(savedLang);

  const setLang = useCallback((next) => {
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* private mode: the choice just isn't remembered */
    }
    applyLang(next).then(() => setLangState(next));
  }, []);

  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo(() => {
    const locale = lang === "ar" ? "ar-EG" : "en-GB";
    const nf = new Intl.NumberFormat(locale);
    const num = (n) => nf.format(n);
    const t = (key, params) => {
      const shown = params && Object.fromEntries(Object.entries(params).map(([k, v]) => [k, typeof v === "number" ? num(v) : v]));
      const text = STRINGS[lang][key];
      if (text === undefined) throw new Error(`Missing text "${key}" (${lang})`);
      return fill(text, shown);
    };
    const mins = (m) => formatMins(lang, m);
    // pick(shop, "name") -> the Arabic name in Arabic, when there is one.
    const pick = (obj, field) => (lang === "ar" && obj?.[`${field}Ar`]) || obj?.[field] || "";
    const date = (value, options) => new Intl.DateTimeFormat(locale, options).format(new Date(value));
    // Server and validation messages are written in English; show them in Arabic.
    const msg = (text) => {
      if (!text || lang === "en") return text;
      if (MESSAGES_AR[text]) return MESSAGES_AR[text];
      const found = PATTERNS_AR.find(([re]) => re.test(text));
      if (!found) return "حصلت مشكلة. جرب تاني.";
      const [re, out] = found;
      const m = text.match(re);
      return out.replace(/\$(\d)/g, (_, i) => num(Number(m[i])));
    };
    // Joins parts of an address with the right comma.
    const list = (...parts) => parts.filter(Boolean).join(lang === "ar" ? "، " : ", ");
    return { lang, setLang, t, num, mins, pick, date, msg, list };
  }, [lang, setLang]);

  return <LangContext.Provider value={value}>{children}</LangContext.Provider>;
}

export function useLang() {
  const ctx = useContext(LangContext);
  if (!ctx) throw new Error("useLang must be used inside <LangProvider>");
  return ctx;
}

// Two buttons side by side: each language in its own words.
export function LangSwitch({ className = "" }) {
  const { lang, setLang, t } = useLang();
  return (
    <div className={`dk-lang ${className}`} role="group" aria-label={t("language")}>
      {["ar", "en"].map((l) => (
        <button key={l} type="button" lang={l} aria-pressed={lang === l} onClick={() => document.documentElement.lang !== l && setLang(l)}>
          {STRINGS[l].langName}
        </button>
      ))}
    </div>
  );
}
