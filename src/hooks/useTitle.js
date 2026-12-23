import { useEffect } from "react";

// The browser tab's title while a page is open; the usual one comes back after.
export function useTitle(title) {
  useEffect(() => {
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);
}
