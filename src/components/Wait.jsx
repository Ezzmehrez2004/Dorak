import { useLang } from "../i18n/LangContext.jsx";

export const waitLevel = (minutes) => (minutes <= 0 ? "free" : minutes < 45 ? "medium" : "long");

// A barber's wait as plain large text; the color says free, some or long.
export default function Wait({ minutes, size = "md" }) {
  const { t, mins } = useLang();
  return (
    <span className={`dk-wait dk-wait--${waitLevel(minutes)} dk-wait--${size}`}>
      {minutes <= 0 ? t("free") : mins(minutes)}
      {minutes > 0 && <span className="dk-wait__unit"> {t("waitLabel")}</span>}
    </span>
  );
}
