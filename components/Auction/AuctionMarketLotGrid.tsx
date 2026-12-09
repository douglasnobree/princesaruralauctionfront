"use client";

import { useState } from "react";
import { AuctionLotCard } from "@/components/Auction/AuctionLotCard";
import { useVisiblePoll } from "@/hooks/use-visible-poll";
import type { EngineAuctionSnapshot } from "@/lib/auctions/engine-types";
import { mergeOperationSnapshot } from "@/lib/auctions/operation-state";
import type { AuctionLot } from "@/lib/auctions/types";

export function AuctionMarketLotGrid({ auctionId, lots, initialSnapshot }: {
  auctionId: string;
  lots: AuctionLot[];
  initialSnapshot?: EngineAuctionSnapshot;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  useVisiblePoll(async (signal) => {
    const response = await fetch(`/api/auction-engine/auctions/${encodeURIComponent(auctionId)}/snapshot`, {
      signal: AbortSignal.any([signal, AbortSignal.timeout(10000)]),
      cache: "no-store",
    });
    if (response.ok) {
      const result: EngineAuctionSnapshot = await response.json();
      if (!signal.aborted) setSnapshot((current) => mergeOperationSnapshot(current ?? null, result));
    }
  }, 5000);

  const engineLots = new Map(snapshot?.lots.map((lot) => [lot.externalId, lot]));
  return (
    <div className="grid gap-3 min-[380px]:grid-cols-2 sm:gap-4 xl:grid-cols-3">
      {lots.map((lot) => <AuctionLotCard
        key={lot.id}
        lot={lot}
        engineLot={engineLots.get(lot.id) ?? engineLots.get(lot.slug)}
        mode="SHOPPING"
        currency={snapshot?.auction.currency}
        marketEndsAt={snapshot?.auction.endsAt}
        serverTime={snapshot?.serverTime}
      />)}
    </div>
  );
}
