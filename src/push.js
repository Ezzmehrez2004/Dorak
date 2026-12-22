/*
 * Notifications and installing, on this phone.
 *   alertState() -> "on" | "off" | "denied" | "ios" | "browser"
 */
import { get, post } from "./api/api.js";

const ua = navigator.userAgent;
export const isIos = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
export const isInstalled = () => window.matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const canPush = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

const registration = async () => {
  await navigator.serviceWorker.register("/sw.js");
  return navigator.serviceWorker.ready;
};

export async function alertState() {
  // iPhone only allows this once the site is on the home screen.
  if (isIos && !isInstalled()) return "ios";
  if (!canPush()) return "browser";
  if (Notification.permission === "denied") return "denied";
  if (Notification.permission !== "granted") return "off";
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? "on" : "off";
}

const bytes = (key) => Uint8Array.from(atob(key.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
const sameKey = (sub, key) => {
  const have = new Uint8Array(sub.options?.applicationServerKey || []);
  return have.length === key.length && have.every((b, i) => b === key[i]);
};

// Must run from a tap: browsers only ask for permission then.
export async function turnOnAlerts(lang) {
  const permission = await Notification.requestPermission();
  if (permission === "denied") return "denied";
  if (permission !== "granted") return "off";
  const reg = await registration();
  const key = bytes((await get("/api/push/key")).publicKey);
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  await post("/api/push/subscribe", { subscription: sub.toJSON(), lang });
  return "on";
}

// Already allowed: make sure the server knows this phone and its language.
export async function keepAlerts(lang) {
  try {
    if ((await alertState()) === "on") await turnOnAlerts(lang);
  } catch {
    /* the page itself still works */
  }
}

export async function turnOffAlerts() {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    const sub = await reg?.pushManager?.getSubscription();
    if (!sub) return;
    await post("/api/push/unsubscribe", { endpoint: sub.endpoint });
    await sub.unsubscribe();
  } catch {
    /* logging out still goes ahead */
  }
}

/*
 * iPhone starts a home screen site logged out. Point the install details at
 * a link that brings this guest's turn along. Harmless elsewhere.
 */
export async function carryTurnToHomeScreen() {
  try {
    const { token } = await get("/api/auth/handoff");
    if (token) document.getElementById("manifest").href = `/api/manifest?t=${token}`;
  } catch {
    /* they can still log in or join again */
  }
}

// Chrome offers installing through an event that comes once, early.
let offer = null;
const listeners = new Set();
const tell = () => listeners.forEach((fn) => fn());
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  offer = event;
  tell();
});
window.addEventListener("appinstalled", () => {
  offer = null;
  tell();
});
export const install = {
  available: () => !!offer,
  subscribe: (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  },
  run: async () => {
    const event = offer;
    offer = null;
    await event?.prompt();
    tell();
  },
};
