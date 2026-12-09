"use client";

import { useEffect, useRef, useState } from "react";
import { flushHimetricaEvents, getAnalyticsPreference, isHimetricaPage } from "@/lib/analytics/lot-events";
import type { User } from "@/types/auth/user";

const apiKey = "hm_81dff76abd7609098df97da0365eac4c6be797e9b85c22a3";

type HimetricaUser = Pick<User, "id" | "email" | "accountType">;

export function HimetricaAnalytics({ enabled, pathname, user }: {
  enabled: boolean;
  pathname: string;
  user: HimetricaUser | null;
}) {
  const installed = useRef(false);
  const identifiedUser = useRef<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!enabled || !isHimetricaPage(pathname, window.location.search)) {
      // The script has its own navigation and lifecycle listeners with no unload API.
      if (installed.current) {
        if (getAnalyticsPreference() === "denied" && identifiedUser.current) {
          try {
            window.himetrica?.reset?.();
          } catch {
            // Reload even if the tracker is unable to reset its identity.
          }
        }
        window.location.reload();
      }
      return;
    }
    if (installed.current) return;

    const script = document.createElement("script");
    script.defer = true;
    script.src = "https://cdn.himetrica.com/tracker.js";
    script.dataset.apiKey = apiKey;
    script.referrerPolicy = "origin";
    script.addEventListener("load", () => {
      if (getAnalyticsPreference() === "denied" || !isHimetricaPage(window.location.pathname, window.location.search)) return;
      flushHimetricaEvents();
      setReady(true);
    }, { once: true });
    installed.current = true;
    document.head.appendChild(script);
  }, [enabled, pathname]);

  const userId = user?.id ?? null;
  const email = user?.email;
  const accountType = user?.accountType;

  useEffect(() => {
    const tracker = window.himetrica;
    if (!ready || !enabled || getAnalyticsPreference() === "denied" || !tracker || userId === identifiedUser.current ||
        !isHimetricaPage(pathname, window.location.search)) return;

    try {
      if (identifiedUser.current) tracker.reset?.();
      if (userId && email && accountType && getAnalyticsPreference() === "granted-with-himetrica") {
        // The Web Tracker copies extra identify fields into the visitor metadata.
        tracker.identify({ userId, email, type: accountType });
      }
      identifiedUser.current = userId;
    } catch {
      // Analytics must not interrupt the authenticated session.
    }
  }, [accountType, email, enabled, pathname, ready, userId]);

  return null;
}
