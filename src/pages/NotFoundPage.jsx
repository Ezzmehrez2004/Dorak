import { Link } from "react-router-dom";
import { EmptyState } from "../components/States.jsx";
import { useLang } from "../i18n/LangContext.jsx";

export default function NotFoundPage() {
  const { t } = useLang();
  return (
    <div className="container dk-page">
      <EmptyState title={t("page404")} message={t("page404Hint")}>
        <Link to="/" className="btn btn-primary">{t("findBarber")}</Link>
      </EmptyState>
    </div>
  );
}
