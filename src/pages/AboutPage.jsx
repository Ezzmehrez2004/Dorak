import { Link } from "react-router-dom";
import Line from "../components/Line.jsx";
import TryLine from "../components/TryLine.jsx";
import { useTitle } from "../hooks/useTitle.js";
import { useLang } from "../i18n/LangContext.jsx";

const STEPS = [
  { key: "step1", line: { busy: false, waiting: 0 } },
  { key: "step2", line: { busy: true, waiting: 4, you: 4 } },
  { key: "step3", line: { busy: true, waiting: 1, you: 1 } },
];
const QUESTIONS = ["Here", "Late", "Number", "Pay"];

// Route "/about": what Dorak is, for customers. Shop owners have /owners.
export default function AboutPage() {
  const { t } = useLang();
  useTitle(t("aboutTab"));
  return (
    <div className="dk-about">
      <section className="dk-about__top">
        <div className="container dk-about__open">
          <div>
            <h1>{t("aboutTitle")}</h1>
            <p className="dk-about__lead">{t("aboutLead")}</p>
            <p className="dk-about__jump">
              <Link to="/">{t("findBarber")}</Link>
            </p>
          </div>
          <div>
            <h2>{t("mineTitle")}</h2>
            <TryLine mine />
          </div>
        </div>
      </section>

      <section className="container dk-about__part">
        <h2>{t("aboutCustomers")}</h2>
        <ol className="dk-about__steps">
          {STEPS.map(({ key, line }) => (
            <li key={key}>
              <Line {...line} className="dk-line--mid" />
              <h3>{t(key)}</h3>
              <p>{t(`${key}Text`)}</p>
            </li>
          ))}
        </ol>
        <Link to="/" className="btn btn-primary btn-lg">{t("findBarber")}</Link>
        <dl className="dk-about__asked">
          {QUESTIONS.map((q) => (
            <div key={q}>
              <dt>{t(`q${q}`)}</dt>
              <dd>{t(`a${q}`)}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="dk-about__other">
        <div className="container">
          <h2>{t("aboutOwnerLink")}</h2>
          <p>{t("toOwnersText")}</p>
          <Link to="/owners" className="btn btn-outline-primary">{t("toOwners")}</Link>
        </div>
      </section>
    </div>
  );
}
