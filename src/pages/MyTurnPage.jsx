import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { del, get, post } from "../api/api.js";
import AlertCard from "../components/AlertCard.jsx";
import { ChatIcon } from "../components/Icons.jsx";
import ReviewForm from "../components/ReviewForm.jsx";
import { EmptyState, ErrorState, LoadingState, Note } from "../components/States.jsx";
import TicketCard from "../components/TicketCard.jsx";
import UsualCard from "../components/UsualCard.jsx";
import { FEATURES, POLL_MS } from "../config.js";
import { useApi } from "../hooks/useApi.js";
import { carryTurnToHomeScreen, isInstalled, isIos } from "../push.js";
import { useHome } from "../hooks/useHome.js";
import { useLang } from "../i18n/LangContext.jsx";

// "/my-turn" opens your current turn; "/my-turn/:ticketId" is one turn, live.
export default function MyTurnPage() {
  const { ticketId } = useParams();
  return <div className="container dk-page dk-narrow">{ticketId ? <LiveTicket ticketId={ticketId} /> : <Current />}</div>;
}

function NoTurn() {
  const home = useHome();
  const { t } = useLang();
  return (
    <EmptyState title={t("noTurn")} message={t("noTurnHint")}>
      <Link to={home} className="btn btn-primary">{t("findBarber")}</Link>
    </EmptyState>
  );
}

function Current() {
  const { t } = useLang();
  const { data: me, loading, error, reload } = useApi(() => get("/api/me"), []);
  if (loading && !me) return <LoadingState />;
  if (error && !me) return <ErrorState error={error} onRetry={reload} />;
  if (me.activeTickets.length) return <Navigate to={`/my-turn/${me.activeTickets[0].id}`} replace />;
  return (
    <>
      <h1 className="dk-h1">{t("turnTitle")}</h1>
      <UsualCard me={me} />
      <NoTurn />
    </>
  );
}

function LiveTicket({ ticketId }) {
  const { t, msg, pick } = useLang();
  const { data: fetched, loading, error, reload, updatedAt } = useApi(() => get("/api/ticket", { id: ticketId }), [ticketId], { pollMs: POLL_MS });
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [reviewed, setReviewed] = useState(false);
  // What confirm or leave returned, shown until the next refresh arrives.
  const [latest, setLatest] = useState(null);
  useEffect(() => setLatest(null), [updatedAt]);
  useEffect(() => {
    if (isIos && !isInstalled()) carryTurnToHomeScreen();
  }, []);

  const ticket = latest ?? fetched;
  if (loading && !ticket) return <LoadingState />;
  if (error && !ticket) return error.status === 404 || error.status === 400 ? <NoTurn /> : <ErrorState error={error} onRetry={reload} />;

  const act = async (fn, done) => {
    setBusy(true);
    setNotice(null);
    try {
      await fn();
      if (done) setNotice({ kind: "good", text: done });
    } catch (err) {
      setNotice({ kind: "bad", text: msg(err.message) });
    } finally {
      setBusy(false);
    }
  };
  const send = (path) => async () => setLatest(await post(path, { ticketId: Number(ticketId) }));

  const waiting = ticket.status === "waiting";
  const asked = waiting && ticket.confirm?.state === "asked";
  const barber = pick(ticket.barber, "name");

  return (
    <>
      <h1 className="visually-hidden">{t("turnTitle")}</h1>
      {error && <Note kind="warn">{t("refreshError")}</Note>}
      {notice && <Note kind={notice.kind}>{notice.text}</Note>}

      {asked && (
        <div className="dk-ask" role="alert">
          <p className="dk-h2">{t("askTitle")}</p>
          <p>{!FEATURES.autoMoveBack ? t("askHintOpen") : ticket.movedBack > 0 ? t("askLast") : t("askHint", { n: ticket.confirm.minutesLeft })}</p>
          <button type="button" className="btn btn-lg dk-ask__yes" disabled={busy} onClick={() => act(send("/api/queue/confirm"))}>
            {t("onMyWay")}
          </button>
        </div>
      )}

      <TicketCard ticket={ticket} />

      {waiting && ticket.confirm?.state === "confirmed" && ticket.source !== "qr" && <p className="dk-under">{t("confirmed")}</p>}
      {waiting && !asked && FEATURES.autoMoveBack && ticket.movedBack > 0 && <Note kind="warn">{t("movedBack")}</Note>}
      {waiting && ticket.stale && <Note kind="warn">{t("staleWarning")}</Note>}
      {waiting && FEATURES.push && <AlertCard />}
      {waiting && !FEATURES.push && ticket.source !== "qr" && (
        <p className="dk-told">
          <ChatIcon />
          <span><strong>{t("barberWillText")}</strong> <span className="dk-muted">{t("barberWillTextHint")}</span></span>
        </p>
      )}
      {waiting && (
        <div className="dk-split dk-under">
          <span className="dk-muted">{(FEATURES.push || ticket.source === "qr") && t("keepOpen")}</span>
          <button type="button" className="btn btn-link dk-danger" disabled={busy} onClick={() => window.confirm(t("leaveSure")) && act(send("/api/queue/leave"))}>
            {t("leaveLine")}
          </button>
        </div>
      )}

      {ticket.status === "served" && !ticket.hasReview && !reviewed && (
        <ReviewForm ticketId={ticket.id} barberName={barber} onSubmitted={() => { setReviewed(true); reload(); }} />
      )}
      {ticket.status === "served" && (ticket.hasReview || reviewed) && (
        <Note kind="good">
          {t("reviewThanks", { name: barber })}{" "}
          {ticket.reviewId && (
            <button
              type="button"
              className="btn btn-link dk-danger"
              disabled={busy}
              onClick={() => window.confirm(t("deleteReviewSure")) && act(async () => { await del(`/api/reviews/${ticket.reviewId}`); setReviewed(false); reload(); }, t("reviewDeleted"))}
            >
              {t("deleteReview")}
            </button>
          )}
        </Note>
      )}
      {["no_show", "cancelled"].includes(ticket.status) && (
        <Link to={`/barbers/${ticket.barber.id}/join`} className="btn btn-primary btn-lg w-100 mt-3">{t("joinAgain")}</Link>
      )}
    </>
  );
}
