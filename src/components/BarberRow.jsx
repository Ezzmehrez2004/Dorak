import { Link } from "react-router-dom";
import { useLang } from "../i18n/LangContext.jsx";
import Hours, { resting, useHours } from "./Hours.jsx";
import Line from "./Line.jsx";
import { photoUrl } from "./Photos.jsx";
import StarRating from "./StarRating.jsx";
import Wait from "./Wait.jsx";

// One barber: who, how long, and the line itself. The whole row is the link.
export default function BarberRow({ barber, to, showShop = true, tag }) {
  const { t, pick, list } = useLang();
  const h = useHours();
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
        {showShop && <p><Hours shop={barber.shop} /></p>}
        <p className="dk-row__meta">
          <StarRating value={barber.rating} count={barber.rating === null ? undefined : barber.reviewCount} />
          {barber.fromPrice !== null && <span>{t("from", { n: barber.fromPrice })}</span>}
        </p>
      </div>
      <Line busy={barber.chairBusy} waiting={waiting} className="dk-row__line" />
      <div className="dk-row__wait">
        {!barber.shop.open && !(showShop === false && barber.shop.door) ? (
          <span className="dk-wait dk-wait--off">{t("closedNow")}<span className="dk-wait__unit">{h.opens(barber.shop)}</span></span>
        ) : resting(barber) ? (
          <span className="dk-wait dk-wait--off">{t("breakShort")}</span>
        ) : (
          <>
            <Wait minutes={barber.waitMinutes} />
            {barber.onBreak && <span className="dk-wait__unit">{h.breakText(barber.onBreak)}</span>}
          </>
        )}
      </div>
      {(barber.photos.length > 0 || barber.reviewCount > 0) && (
        <Link to={`/barbers/${barber.id}${showShop ? "" : "?here=1"}`} className="dk-row__more">
          {barber.photos.slice(0, 3).map((id) => <img key={id} src={photoUrl(id)} alt="" loading="lazy" />)}
          <span>{t(!barber.photos.length ? "seeReviews" : barber.reviewCount ? "seeWork" : "seePhotos")}</span>
        </Link>
      )}
    </li>
  );
}
