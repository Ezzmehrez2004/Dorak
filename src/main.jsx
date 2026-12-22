import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import "./styles/theme.css";
import App from "./App.jsx";
import { AuthProvider } from "./context/AuthContext.jsx";
import "./push.js"; // catches the browser's install offer early
import { applyLang, LangProvider, savedLang } from "./i18n/LangContext.jsx";

// Load the stylesheet for the right direction first, so nothing jumps.
applyLang(savedLang()).then(() => {
  ReactDOM.createRoot(document.getElementById("root")).render(
    <React.StrictMode>
      {/* basename is "/" normally and "/Dorak" on GitHub Pages (see vite.config.js) */}
      <BrowserRouter basename={import.meta.env.BASE_URL.replace(/\/$/, "") || "/"} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <LangProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </LangProvider>
      </BrowserRouter>
    </React.StrictMode>,
  );
});
