import { useEffect } from "react";
import { Link, useLocation } from "react-router-dom";
import { ChatIcon } from "../components/Icons.jsx";
import Line from "../components/Line.jsx";
import Poster from "../components/Poster.jsx";
import TryLine from "../components/TryLine.jsx";
import { INSTAGRAM, MONTHLY_PRICE, OWNER_WHATSAPP } from "../config.js";
import { useLang } from "../i18n/LangContext.jsx";

const STEPS = [
  { key: "step1", line: { busy: false, waiting: 0 } },
  { key: "step2", line: { busy: true, waiting: 4, you: 4 } },
  { key: "step3", line: { busy: true, waiting: 1, you: 1 } },
];
const QUESTIONS = ["Here", "Late", "Number", "Pay"];
const FOR_OWNERS = ["own1", "own2", "own3", "own4", "own5", "own6"];

// WhatsApp once there is a number, Instagram messages until then.
const CONTACT = OWNER_WHATSAPP ? "startBtn" : INSTAGRAM ? "startInstagram" : null;

// Route "/about": what Dorak is, for customers and (from #owners) for shop owners.
export default function AboutPage() {
  const { t, lang } = useLang();
  const { hash } = useLocation();
  const contactUrl = OWNER_WHATSAPP ? `https://wa.me/${OWNER_WHATSAPP}?text=${encodeURIComponent(t("startMessage"))}` : `https://ig.me/m/${INSTAGRAM}`;
  const site = `${window.location.origin}${import.meta.env.BASE_URL}`;

  useEffect(() => {
    const before = document.title;
    document.title = t("aboutTab");
    return () => {
      document.title = before;
    };
  }, [lang]);

  // A link straight to one part, such as /about#owners. Waits a frame, because a new page first scrolls to the top.
  useEffect(() => {
    if (!hash) return undefined;
    const frame = requestAnimationFrame(() => document.getElementById(hash.slice(1))?.scrollIntoView());
    return () => cancelAnimationFrame(frame);
  }, [hash]);

  return (
    <div className="dk-about">
      <section className="dk-about__top">
        <div className="container dk-about__open">
          <div>
            <h1>{t("aboutTitle")}</h1>
            <p className="dk-about__lead">{t("aboutLead")}</p>
            <p className="dk-about__jump">
              <Link to="/">{t("findBarber")}</Link>
              <a href="#owners">{t("aboutOwnerLink")}</a>
            </p>
          </div>
          <div>
            <h2>{t("demoTitle")}</h2>
            <TryLine />
          </div>
        </div>
      </section>

      <section id="customers" className="container dk-about__part">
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

      <section id="owners" className="dk-about__owners">
        <div className="container dk-about__part">
          <h2>{t("aboutOwners")}</h2>
          <p className="dk-about__say">{t("aboutOwnersLead")}</p>
          <div className="dk-about__shop">
            <dl>
              {FOR_OWNERS.map((key) => (
                <div key={key}>
                  <dt>{t(key)}</dt>
                  <dd>{t(`${key}Text`)}</dd>
                </div>
              ))}
            </dl>
            <figure>
              <Poster url={site} />
              <figcaption>{t("posterCaption")}</figcaption>
            </figure>
          </div>
          <div className="dk-about__need">
            <h3>{t("needTitle")}</h3>
            <p>{t("needText")}</p>
          </div>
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
