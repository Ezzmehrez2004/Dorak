import { Link } from "react-router-dom";
import { useLang } from "../i18n/LangContext.jsx";
import Line from "./Line.jsx";
import StarRating from "./StarRating.jsx";
import Wait from "./Wait.jsx";

// One barber: who, how long, and the line itself. The whole row is the link.
export default function BarberRow({ barber, to, showShop = true, tag }) {
  const { t, pick, list } = useLang();
  const waiting = barber.queueLength - (barber.chairBusy ? 1 : 0);
  return (
    <li className="dk-row">
      <div className="dk-row__who">
        <h3>
          <Link to={to} className="stretched-link">
            {pick(barber, "name")}
          </Link>
          {tag && <span className="dk-tag dk-tag--on">{tag}</span>}
        </h3>
        <p>{showShop ? list(pick(barber.shop, "name"), pick(barber.shop, "area")) : pick(barber, "specialty")}</p>
        <p className="dk-row__meta">
          <StarRating value={barber.rating} />
          {barber.fromPrice !== null && <span>{t("from", { n: barber.fromPrice })}</span>}
        </p>
      </div>
      <Line busy={barber.chairBusy} waiting={waiting} className="dk-row__line" />
      <div className="dk-row__wait">
        <Wait minutes={barber.waitMinutes} />
      </div>
    </li>
  );
}
