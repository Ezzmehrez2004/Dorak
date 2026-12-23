import { useState } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext.jsx";
import { useHome } from "../hooks/useHome.js";
import { LangSwitch, useLang } from "../i18n/LangContext.jsx";
import { turnOffAlerts } from "../push.js";
import Logo from "./Logo.jsx";

const linksFor = (role, home) => ({
  customer: [
    { to: home, label: "navBarbers", end: true },
    { to: "/my-turn", label: "navTurn" },
    { to: "/account", label: "navAccount" },
  ],
  owner: [
    { to: "/dashboard", label: "navQueue", end: true },
    { to: "/dashboard/qr", label: "navQr" },
    { to: "/dashboard/manage", label: "navShop" },
    { to: "/dashboard/stats", label: "navStats" },
  ],
})[role];

// Logs out, warning guests first: their turn lives only in this session.
export function useLogout() {
  const { user, logout } = useAuth();
  const { t } = useLang();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (user?.guest && !window.confirm(t("logoutGuest"))) return;
    setBusy(true);
    try {
      await turnOffAlerts(); // the next person on this phone shouldn't get them
      await logout();
      navigate("/login", { replace: true });
    } catch {
      window.alert(t("logoutFailed")); // still logged in, the button works again
    } finally {
      setBusy(false);
    }
  };
  return { run, busy };
}

export default function NavBar() {
  const { user, loading } = useAuth();
  const { t } = useLang();
  const { run, busy } = useLogout();
  const home = useHome();
  return (
    <header className="dk-top">
      <div className="container dk-top__in">
        <Link to={user?.role === "owner" ? "/dashboard" : home} className="dk-top__brand">
          <Logo className="dk-top__logo" />
        </Link>
        {user && (
          <nav className="dk-top__links" aria-label="Dorak">
            {linksFor(user.role, home).map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end}>
                {t(l.label)}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="dk-top__side">
          <LangSwitch />
          {!loading &&
            (user && !user.guest ? ( // a guest has nothing to log out of, but may be a barber wanting in
              <button type="button" className="dk-top__auth" onClick={run} disabled={busy}>
                {t("logout")}
              </button>
            ) : (
              <Link to="/login" className="dk-top__auth">
                {t("login")}
              </Link>
            ))}
        </div>
      </div>
    </header>
  );
}

// The same links at the bottom of the screen on phones, within thumb reach.
export function TabBar() {
  const { user } = useAuth();
  const { t } = useLang();
  const home = useHome();
  if (!user) return null;
  return (
    <nav className="dk-tabs" aria-label="Dorak">
      {linksFor(user.role, home).map((l) => (
        <NavLink key={l.to} to={l.to} end={l.end}>
          {t(l.label)}
        </NavLink>
      ))}
    </nav>
  );
}
