import "server-only";
import { cache } from "react";
import { notFound } from "next/navigation";
import { permissionsToAuctionCapabilities } from "@/components/Management/capabilities";
import { getAdminAuctionAction } from "@/hooks/actions/auctionActions";
import { mapAuction } from "@/lib/auctions/catalog";
import { getAuctionManagementAccess } from "@/lib/permissions/server/auction-access";
import type { AuctionLotStatus } from "@/lib/auctions/types";

const publishableLotStatuses = new Set<AuctionLotStatus>(["OPEN", "SOLD", "CLOSED"]);

export const getDraftAuctionPreview = cache(async (id: string) => {
  const { session, permissions } = await getAuctionManagementAccess();
  if (!permissionsToAuctionCapabilities(permissions, session.user.accountType).canView) notFound();

  const result = await getAdminAuctionAction(id);
  if (!result.success || result.data?.status !== "DRAFT") notFound();
  const draft = result.data;
  const lots = draft.lots.flatMap((lot) =>
    lot.status !== "DRAFT" && publishableLotStatuses.has(lot.status)
      ? [{ ...lot, status: lot.status }]
      : [],
  );
  return mapAuction({ ...draft, status: "COMING_SOON", lotCount: lots.length, lots });
});
