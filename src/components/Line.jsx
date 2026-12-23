import { useLang } from "../i18n/LangContext.jsx";

/*
 * The queue, drawn: the barber's chair from the logo, then everyone waiting
 * behind it. `you` is your 1-based place among the people waiting.
 */
export function Chair({ busy, you = false, className = "" }) {
  return (
    <svg className={`dk-chair ${className}`} viewBox="28 18 150 153" aria-hidden="true" focusable="false">
      <path className="dk-chair__seat" d="M164 30L146 158H40V122" />
      {busy && (
        <g className={you ? "dk-person--you" : "dk-chair__person"}>
          <circle cx="121" cy="46" r="16" />
          <path d="M127 72H109Q97 101 63 118V133H118Z" strokeWidth="5" strokeLinejoin="round" stroke="currentColor" />
        </g>
      )}
    </svg>
  );
}

export function Person({ you }) {
  return (
    <svg className={`dk-person${you ? " dk-person--you" : ""}`} viewBox="0 0 56 150" preserveAspectRatio="xMidYMax meet" aria-hidden="true" focusable="false">
      <circle cx="28" cy="20" r="16" />
      <path d="M8 62Q8 44 28 44T48 62V146H8Z" />
    </svg>
  );
}

export default function Line({ busy, waiting, you = null, youInChair = false, max = 6, className = "" }) {
  const { t, num } = useLang();
  // Keep "you" visible even when the line is longer than fits.
  const shown = waiting <= max ? waiting : max;
  const youAt = you && you > shown ? shown : you;
  const label = `${busy ? t("inChair") : t("chairFree")}. ${waiting ? t("inLine", { n: waiting + (busy ? 1 : 0) }) : t("nobody")}`;
  return (
    <div className={`dk-line ${className}`} role="img" aria-label={label}>
      <Chair busy={busy} you={youInChair} />
      {Array.from({ length: shown }, (_, i) => (
        <Person key={i} you={youAt === i + 1} />
      ))}
      {waiting > max && <span className="dk-line__more">+{num(waiting - max)}</span>}
    </div>
  );
}
