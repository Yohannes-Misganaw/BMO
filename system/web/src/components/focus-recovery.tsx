"use client";

import { useEffect } from "react";

const LANDING_PLACES = "li, form, section, [role=dialog], main";

export function FocusRecovery() {
  useEffect(() => {
    let focusedPath: Element[] = [];

    function rememberFocus(event: FocusEvent) {
      focusedPath = [];
      for (let element = event.target as Element | null; element; element = element.parentElement) focusedPath.push(element);
    }
    const forgetFocus = (event: PointerEvent) => {
      if (!focusedPath[0]?.contains(event.target as Node)) focusedPath = [];
    };

    const observer = new MutationObserver(() => {
      if (!focusedPath.length || focusedPath[0]!.isConnected || document.activeElement !== document.body) return;
      const landing = focusedPath.find((element) => element.isConnected && element.matches(LANDING_PLACES));
      focusedPath = [];
      if (!(landing instanceof HTMLElement)) return;
      landing.tabIndex = -1;
      landing.focus({ preventScroll: true });
    });

    document.addEventListener("focusin", rememberFocus);
    document.addEventListener("pointerdown", forgetFocus, true);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      document.removeEventListener("focusin", rememberFocus);
      document.removeEventListener("pointerdown", forgetFocus, true);
      observer.disconnect();
    };
  }, []);
  return null;
}
