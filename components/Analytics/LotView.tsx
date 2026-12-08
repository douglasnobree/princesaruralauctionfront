"use client";

import { useEffect, useSyncExternalStore } from "react";
import { getAnalyticsRoute, getServerAnalyticsRoute, subscribeToAnalyticsRoute, trackLotView } from "@/lib/analytics/lot-events";

export function LotView({ auctionSlug, lotSlug }: { auctionSlug: string; lotSlug: string }) {
  const analyticsRoute = useSyncExternalStore(subscribeToAnalyticsRoute, getAnalyticsRoute, getServerAnalyticsRoute);

  useEffect(() => {
    if (analyticsRoute) trackLotView(auctionSlug, lotSlug);
  }, [analyticsRoute, auctionSlug, lotSlug]);

  return null;
}
