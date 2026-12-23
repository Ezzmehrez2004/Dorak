import { useEffect } from "react";
import { useLocation } from "react-router-dom";

/*
 * Someone who opened a shop's own link (/shop/2) came for that shop, so
 * "Barbers" leads back to it, not to every shop. It lasts until this tab
 * closes, or until they open the full list themselves.
 */
const KEY = "dorak-shop-link";
const isShop = (path) => /^\/shop\/\d+$/.test(path);
const read = () => {
  try {
    return sessionStorage.getItem(KEY);
  } catch {
    return null; // private mode
  }
};

export function useHome() {
  const { pathname } = useLocation();
  if (isShop(pathname) || pathname === "/") return pathname;
  return read() || "/";
}

// Once, in App.
export function useKeepShop() {
  const { pathname } = useLocation();
  useEffect(() => {
    try {
      if (isShop(pathname)) sessionStorage.setItem(KEY, pathname);
      else if (pathname === "/") sessionStorage.removeItem(KEY);
    } catch {
      /* private mode */
    }
  }, [pathname]);
}
