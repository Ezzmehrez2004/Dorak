import { Link } from "react-router-dom";
import { ChatIcon } from "../components/Icons.jsx";
import Poster from "../components/Poster.jsx";
import TryLine from "../components/TryLine.jsx";
import { INSTAGRAM, MONTHLY_PRICE, OWNER_WHATSAPP } from "../config.js";
import { useTitle } from "../hooks/useTitle.js";
import { useLang } from "../i18n/LangContext.jsx";

const FEATURES = ["own1", "own2", "own3", "own4", "own5", "own6"];

// WhatsApp once there is a number, Instagram messages until then.
const CONTACT = OWNER_WHATSAPP ? "startBtn" : INSTAGRAM ? "startInstagram" : null;

// Route "/owners": what Dorak does for a barbershop, what it needs, and how to start.
export default function OwnersPage() {
  const { t } = useLang();
  useTitle(t("ownersTab"));
  const contactUrl = OWNER_WHATSAPP ? `https://wa.me/${OWNER_WHATSAPP}?text=${encodeURIComponent(t("startMessage"))}` : `https://www.instagram.com/${INSTAGRAM}/`;
  const example = `${window.location.origin}${import.meta.env.BASE_URL}about`; // what the example poster opens

  return (
    <div className="dk-about">
      <section className="dk-about__top">
        <div className="container dk-about__open">
          <div>
            <h1>{t("ownersTitle")}</h1>
            <p className="dk-about__lead">{t("ownersLead")}</p>
            <p className="dk-about__jump">
              <a href="#start">{t("startTitle")}</a>
              <Link to="/about">{t("toCustomers")}</Link>
            </p>
          </div>
          <div>
            <h2>{t("demoTitle")}</h2>
            <TryLine />
          </div>
        </div>
      </section>

      <section className="container dk-about__part">
        <h2>{t("aboutOwners")}</h2>
        <div className="dk-about__shop">
          <dl>
            {FEATURES.map((key) => (
              <div key={key}>
                <dt>{t(key)}</dt>
                <dd>{t(`${key}Text`)}</dd>
              </div>
            ))}
          </dl>
          <figure>
            <Poster url={example} />
            <figcaption>{t("posterCaption")}</figcaption>
          </figure>
        </div>
      </section>

      <section className="dk-about__need">
        <div className="container dk-about__part">
          <h2>{t("needTitle")}</h2>
          <p>{t("needText")}</p>
        </div>
      </section>

      <section id="start" className="dk-about__start">
        <div className="container">
          <h2>{t("startTitle")}</h2>
          <p>
            {t("startText")} {MONTHLY_PRICE && t("startPrice", { n: MONTHLY_PRICE })}
          </p>
          {CONTACT ? (
            <a className="btn btn-lg dk-about__wa" href={contactUrl} target="_blank" rel="noreferrer">
              <ChatIcon /> {t(CONTACT)}
            </a>
          ) : (
            <p className="dk-about__missing">{t("startMissing")}</p>
          )}
        </div>
      </section>
    </div>
  );
}
