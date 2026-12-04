import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Vite setup, same tool as the course workshops (npm run dev).
// VITE_BASE lets the same code run at the site root (local dev, Netlify)
// and under /Dorak/ on GitHub Pages; the Pages workflow sets it.
// In development, /api requests are forwarded to the Express server, so the
// session cookie stays on the same origin as the page.
export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [react()],
  server: {
    port: 5173,
    open: true,
    proxy: { "/api": process.env.VITE_DEV_API || "http://localhost:4000" },
  },
});
