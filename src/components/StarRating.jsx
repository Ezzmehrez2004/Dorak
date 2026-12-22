import { useLang } from "../i18n/LangContext.jsx";

// Read-only rating: one star and the number.
export default function StarRating({ value, count }) {
  const { t, num } = useLang();
  if (value === null || value === undefined) return <span className="dk-muted">{t("noReviews")}</span>;
  return (
    <span className="dk-stars">
      <span aria-hidden="true">★ {num(value)}</span>
      <span className="visually-hidden">{t("ratedSr", { value })}</span>
      {count !== undefined && <span className="dk-muted"> ({count === 1 ? t("reviewsOne") : t("reviewsCount", { n: count })})</span>}
    </span>
  );
}
