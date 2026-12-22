import { useLang } from "../i18n/LangContext.jsx";

// Verified reviews on a barber's page.
export default function ReviewList({ reviews }) {
  const { t, date } = useLang();
  if (!reviews.length) return <p className="dk-muted">{t("noReviews")}</p>;
  return (
    <ul className="dk-list">
      {reviews.map((r) => (
        <li key={r.id}>
          <div className="dk-split">
            <strong><bdi>{r.customerName}</bdi></strong>
            <span className="dk-stars" aria-hidden="true">
              {"★".repeat(r.rating)}
              <span className="dk-stars__off">{"★".repeat(5 - r.rating)}</span>
            </span>
            <span className="visually-hidden">{t("ratedSr", { value: r.rating })}</span>
          </div>
          {r.comment && <p><bdi>{r.comment}</bdi></p>}
          <p className="dk-muted">{t("verifiedVisit", { date: date(r.createdAt, { day: "numeric", month: "long" }) })}</p>
        </li>
      ))}
    </ul>
  );
}
