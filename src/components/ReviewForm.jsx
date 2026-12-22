import { useRef, useState } from "react";
import { post } from "../api/api.js";
import { useLang } from "../i18n/LangContext.jsx";
import { validateReview } from "../utils/validation.js";
import FormField from "./FormField.jsx";
import { Note } from "./States.jsx";

// Rating form shown after a visit is finished.
export default function ReviewForm({ ticketId, barberName, onSubmitted }) {
  const { t, msg } = useLang();
  const [values, setValues] = useState({ rating: "", comment: "" });
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const firstStar = useRef(null);
  const errors = validateReview(values);

  const submit = async (event) => {
    event.preventDefault();
    setTried(true);
    if (Object.keys(errors).length) {
      if (errors.rating) firstStar.current?.focus();
      return;
    }
    setBusy(true);
    setError(null);
    try {
      onSubmitted?.(await post("/api/reviews", { ticketId, ...values }));
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <form className="dk-panel" onSubmit={submit} noValidate>
      <h2 className="dk-h2">{t("reviewTitle", { name: barberName })}</h2>
      <fieldset className="mb-3">
        <legend className="visually-hidden">{t("rating")}</legend>
        <div className="dk-rate">
          {[1, 2, 3, 4, 5].map((n) => (
            <span key={n}>
              <input
                ref={n === 1 ? firstStar : undefined}
                className="visually-hidden"
                type="radio"
                name="rating"
                id={`rating-${n}`}
                value={n}
                checked={Number(values.rating) === n}
                onChange={(e) => setValues((v) => ({ ...v, rating: e.target.value }))}
              />
              <label htmlFor={`rating-${n}`} className={Number(values.rating) >= n ? "is-on" : ""}>
                <span aria-hidden="true">★</span>
                <span className="visually-hidden">{t(`r${n}`)}</span>
              </label>
            </span>
          ))}
          <span className="dk-muted" aria-hidden="true">
            {values.rating ? t(`r${values.rating}`) : t("ratingPick")}
          </span>
        </div>
        {tried && errors.rating && <div className="invalid-feedback d-block">{msg(errors.rating)}</div>}
      </fieldset>
      <FormField id="review-comment" label={t("comment")} error={tried && errors.comment}>
        <textarea className="form-control" rows={3} dir="auto" value={values.comment} onChange={(e) => setValues((v) => ({ ...v, comment: e.target.value }))} />
      </FormField>
      {error && <Note kind="bad">{msg(error)}</Note>}
      <button type="submit" className="btn btn-primary" disabled={busy}>
        {t("postReview")}
      </button>
    </form>
  );
}
