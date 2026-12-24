"use client";

import { useEffect } from "react";

export function OfflinePages() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/sw.js")
      .catch((error: unknown) => console.error("Pages will not open without a connection", error));
  }, []);
  return null;
}
