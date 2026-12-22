import { useLang } from "../i18n/LangContext.jsx";
import { Chair } from "./Line.jsx";

// Shared loading, error and empty states, so every page reports them the same way.
export function LoadingState() {
  const { t } = useLang();
  return (
    <div className="dk-state" role="status">
      <span className="spinner-border spinner-border-sm" aria-hidden="true"></span>
      {t("loading")}
    </div>
  );
}

export function ErrorState({ error, onRetry }) {
  const { t, msg } = useLang();
  return (
    <div className="dk-note dk-note--bad" role="alert">
      <h2 className="dk-h3">{t("loadError")}</h2>
      <p>{msg(error?.message)}</p>
      {onRetry && (
        <button type="button" className="btn btn-outline-danger" onClick={onRetry}>
          {t("retry")}
        </button>
      )}
    </div>
  );
}

export function EmptyState({ title, message, children }) {
  return (
    <div className="dk-empty">
      <Chair busy={false} />
      <p className="dk-h3">{title}</p>
      {message && <p className="dk-muted">{message}</p>}
      {children}
    </div>
  );
}

export function Note({ kind = "info", children, ...rest }) {
  return (
    <div className={`dk-note dk-note--${kind}`} role={kind === "bad" ? "alert" : "status"} {...rest}>
      {children}
    </div>
  );
}
