import { useState } from "react";
import { useLang } from "../i18n/LangContext.jsx";
import { WHATSAPP } from "../i18n/strings.js";
import { ChatIcon } from "./Icons.jsx";
import { Chair, Person } from "./Line.jsx";

const CUT = 25; // minutes for each person ahead, only in this example
const START = { chair: "demoP1", waiting: ["demoP2", "demoP3", "demoYou"], sent: false, added: 0, done: false };
const MOST = 6; // people waiting that fit on a phone

/*
 * A line to try by hand. On /owners the visitor taps as the barber and one
 * customer's phone follows; on /about (`mine`) that phone is the visitor's
 * own, and the barber's message arrives by itself. It is made up and talks to no server, but it uses
 * the words and the rules of the real screens.
 */
export default function TryLine({ mine = false }) {
  const { t, lang, num, mins } = useLang();
  const [line, setLine] = useState(START);
  const { chair, waiting, done } = line;

  const nameOf = (id) => (id.startsWith("walk") ? t("walkInCustomer") : t(id));
  const next = () =>
    setLine((l) => ({ ...l, chair: l.waiting[0] ?? null, waiting: l.waiting.slice(1), done: l.done || l.chair === "demoYou" }));
  const walkIn = () =>
    setLine((l) => {
      const id = `walk${l.added}`;
      return { ...l, added: l.added + 1, ...(l.chair ? { waiting: [...l.waiting, id] } : { chair: id }) };
    });

  const place = waiting.indexOf("demoYou"); // 0: next
  const near = place === 0;
  const seated = chair === "demoYou";
  const sent = mine || line.sent;
  const message = WHATSAPP[lang].near.replace(mine ? " {name}" : "{name}", mine ? "" : t("demoYou")).replace("{shop}", t("demoShop")).replace("\n{link}", "");

  return (
    <div className="dk-try">
      <div className="dk-try__line" role="img" aria-label={`${chair ? t("inChair") : t("chairFree")}. ${t("inLine", { n: waiting.length + (chair ? 1 : 0) })}`}>
        <Chair busy={!!chair} you={seated} />
        {waiting.map((id, i) => (
          <span key={id} className="dk-try__one" style={{ "--i": i }}>
            <Person you={id === "demoYou"} />
          </span>
        ))}
      </div>

      <div className={`dk-try__screens${mine ? " dk-try__screens--mine" : ""}`}>
        {!mine && (
          <section className="dk-try__barber" aria-label={t("demoBarber")}>
            <h3>{t("demoBarber")}</h3>
            <button type="button" className="dk-act dk-act--next" onClick={next} disabled={!chair && !waiting.length}>
              <strong>{waiting.length || !chair ? t("next") : t("finish")}</strong>
              <span>{waiting.length ? t("nextIs", { name: nameOf(waiting[0]) }) : t("nextNobody")}</span>
            </button>
            <button type="button" className="dk-act dk-act--add" onClick={walkIn} disabled={waiting.length >= MOST}>
              <strong>+ {t("addWalkIn")}</strong>
            </button>
          </section>
        )}

        <section className="dk-try__phone" aria-label={t(mine ? "minePhone" : "demoCustomer")}>
          <h3>{t(mine ? "minePhone" : "demoCustomer")}</h3>
          <div aria-live="polite">
            {place > 0 && (
              <>
                <p className="dk-ticket__title dk-ticket__title--count"><span className="dk-ticket__big">{num(place + (chair ? 1 : 0))}</span> {t("aheadOf")}</p>
                <p className="dk-try__sub">{t("estimated", { time: mins((place + 1) * CUT) })}</p>
              </>
            )}
            {near && (
              <>
                <p className="dk-ticket__title">{t("youAreNext")}</p>
                <p className="dk-try__sub">{t("estimated", { time: mins(CUT) })}</p>
                {sent && <p className="dk-try__msg">{message}</p>}
              </>
            )}
            {seated && (
              <>
                <p className="dk-ticket__title">{t("youInChair")}</p>
                <p className="dk-try__sub">{t("youInChairHint")}</p>
              </>
            )}
            {done && (
              <>
                <p className="dk-ticket__title">{t("served")}</p>
                <p className="dk-try__sub">{t("servedHint")}</p>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="dk-try__foot">
        {mine && !done && (
          <button type="button" className="btn btn-lg dk-try__send" onClick={next}>
            {t("mineTap")}
          </button>
        )}
        {mine ? (
          (near || line === START) && <p>{t(near ? "mineSent" : "mineHint")}</p>
        ) : near ? (
          <>
            <p>{t(sent ? "demoSent" : "demoNear")}</p>
            {!sent && (
              <button type="button" className="btn dk-try__send" onClick={() => setLine((l) => ({ ...l, sent: true }))}>
                <ChatIcon /> {t("demoSend")}
              </button>
            )}
          </>
        ) : (
          line === START && <p>{t("demoHint")}</p>
        )}
        {line !== START && <button type="button" className="dk-try__reset" onClick={() => setLine(START)}>{t("demoReset")}</button>}
      </div>
    </div>
  );
}
