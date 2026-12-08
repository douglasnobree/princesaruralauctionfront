"use server";

import { getAuctionRegistrationAction } from "@/hooks/actions/auctionEngineActions";
import { getRefreshToken, getSession } from "@/lib/auth/server/session";

export async function getShoppingLotRegistrationAction(auctionId: string) {
  // The registration request may refresh or clear the session cookies.
  const registration = await getAuctionRegistrationAction(auctionId);
  const session = await getSession();
  const visitor = registration.errorCode === "AUTH_UNAVAILABLE" ? "unknown"
    : session?.user && session.expiresAt > Date.now() ? "signed-in"
    : await getRefreshToken() ? "unknown"
    : "guest";
  return { registration, visitor } as const;
}
