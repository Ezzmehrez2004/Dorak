import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import NavBar, { TabBar } from "./components/NavBar.jsx";
import OwnerArea from "./components/OwnerArea.jsx";
import RequireAuth, { PublicOnly } from "./components/RequireAuth.jsx";
import { useKeepShop } from "./hooks/useHome.js";
import { useLang } from "./i18n/LangContext.jsx";
import AboutPage from "./pages/AboutPage.jsx";
import AccountPage from "./pages/AccountPage.jsx";
import BarberPage from "./pages/BarberPage.jsx";
import DashboardPage from "./pages/DashboardPage.jsx";
import HomePage from "./pages/HomePage.jsx";
import JoinQueuePage from "./pages/JoinQueuePage.jsx";
import LoginPage from "./pages/LoginPage.jsx";
import ManagePage from "./pages/ManagePage.jsx";
import MyTurnPage from "./pages/MyTurnPage.jsx";
import NotFoundPage from "./pages/NotFoundPage.jsx";
import OpenPage from "./pages/OpenPage.jsx";
import OwnersPage from "./pages/OwnersPage.jsx";
import QrPage from "./pages/QrPage.jsx";
import ShopPage from "./pages/ShopPage.jsx";
import SignupPage from "./pages/SignupPage.jsx";
import StatsPage from "./pages/StatsPage.jsx";

// Scroll to the top whenever the route changes.
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

export default function App() {
  const { t } = useLang();
  useKeepShop();
  return (
    <div className="dk-app">
      <a href="#main" className="visually-hidden-focusable dk-skip-link">
        {t("skip")}
      </a>
      <ScrollToTop />
      <NavBar />
      <main id="main" tabIndex={-1}>
        <Routes>
          {/* Anyone: look around and join without an account */}
          <Route path="/" element={<HomePage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/owners" element={<OwnersPage />} />
          <Route path="/s/:shopId" element={<ShopPage here />} />
          <Route path="/shop/:shopId" element={<ShopPage />} />
          <Route path="/barbers/:barberId" element={<BarberPage />} />
          <Route path="/barbers/:barberId/join" element={<JoinQueuePage />} />
          <Route path="/login" element={<PublicOnly allowGuest><LoginPage /></PublicOnly>} />
          <Route path="/signup" element={<PublicOnly allowGuest><SignupPage /></PublicOnly>} />
          {/* Customers: with an account, or a guest on this phone */}
          <Route path="/my-turn" element={<RequireAuth role="customer"><MyTurnPage /></RequireAuth>} />
          <Route path="/my-turn/:ticketId" element={<RequireAuth role="customer"><MyTurnPage /></RequireAuth>} />
          <Route path="/account" element={<RequireAuth role="customer"><AccountPage /></RequireAuth>} />
          {/* Shop owners */}
          <Route path="/dashboard" element={<RequireAuth role="owner"><DashboardPage /></RequireAuth>} />
          <Route path="/dashboard/qr" element={<RequireAuth role="owner"><QrPage /></RequireAuth>} />
          <Route element={<RequireAuth role="owner"><OwnerArea /></RequireAuth>}>
            <Route path="/dashboard/manage" element={<ManagePage />} />
            <Route path="/dashboard/stats" element={<StatsPage />} />
          </Route>
          {/* Where a guest's iPhone home screen icon opens */}
          <Route path="/open" element={<OpenPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
      </main>
      <TabBar />
    </div>
  );
}
