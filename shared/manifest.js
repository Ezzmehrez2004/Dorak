// What a phone needs to install the site: name, icon, colors. public/manifest.webmanifest is the same.
export const manifest = {
  id: "/",
  name: "دورك",
  short_name: "دورك",
  description: "شوف الدور قبل ما تنزل",
  lang: "ar",
  dir: "rtl",
  start_url: "/",
  scope: "/",
  display: "standalone",
  background_color: "#06323a",
  theme_color: "#06323a",
  icons: [
    { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icons/maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};
