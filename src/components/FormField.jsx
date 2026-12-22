import { cloneElement } from "react";
import { useLang } from "../i18n/LangContext.jsx";

/*
 * Label + control + hint + error message, wired together for screen
 * readers (aria-describedby, aria-invalid). Pass the input, select or
 * textarea as the only child; this component adds the id and a11y props.
 */
export default function FormField({ id, label, hint, error, children, className = "mb-3" }) {
  const { msg } = useLang();
  const hintId = hint ? `${id}-hint` : null;
  const errorId = error ? `${id}-error` : null;
  const control = cloneElement(children, {
    id,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": [hintId, errorId].filter(Boolean).join(" ") || undefined,
    className: `${children.props.className ?? ""}${error ? " is-invalid" : ""}`,
  });
  return (
    <div className={className}>
      <label htmlFor={id} className="form-label">
        {label}
      </label>
      {control}
      {hint && !error && (
        <div id={hintId} className="form-text">
          {hint}
        </div>
      )}
      {error && (
        <div id={errorId} className="invalid-feedback d-block">
          {msg(error)}
        </div>
      )}
    </div>
  );
}
