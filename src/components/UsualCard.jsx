import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { post } from "../api/api.js";
import { useLang } from "../i18n/LangContext.jsx";
import { useHours } from "./Hours.jsx";
import { Note } from "./States.jsx";
import Wait from "./Wait.jsx";

// "The usual": the same barber and service again, in one tap.
export default function UsualCard({ me }) {
  const { t, lang, pick, msg, list } = useLang();
  const h = useHours();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const usual = me?.usual;
  if (!usual || me.activeTickets.length || me.strikes.blocked) return null;
  const { barber, service } = usual;
  const name = pick(barber, "name");

  const join = async () => {
    setBusy(true);
    setError(null);
    try {
      const ticket = await post("/api/queue/join", { barberId: barber.id, serviceId: service.id, type: "walk_in", lang });
      navigate(`/my-turn/${ticket.id}`);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <section className="dk-usual" aria-labelledby="usual-h">
      <div>
        <h2 id="usual-h">{usual.isUsual ? t("usualTitle") : t("againTitle")}</h2>
        <p><Link to={`/barbers/${barber.id}`}>{name}</Link> {list(pick(service, "name"), t("egp", { n: service.price }))}</p>
        {usual.open && !(barber.onBreak && barber.waitMinutes <= 0) && <Wait minutes={barber.waitMinutes} />}
        {usual.open && barber.onBreak && <p>{h.breakText(barber.onBreak)}</p>}
        {!usual.open && <p>{t("closedNow")}. {h.opens(barber.shop)}</p>}
      </div>
      {usual.open && <button type="button" className="btn btn-primary btn-lg" disabled={busy} onClick={join}>{busy ? t("joining") : usual.isUsual ? t("usualJoin") : t("joinLine")}</button>}
      {error && <Note kind="bad">{msg(error.message)}</Note>}
    </section>
  );
}
