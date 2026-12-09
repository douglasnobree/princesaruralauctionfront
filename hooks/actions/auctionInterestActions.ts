"use server";

import { authenticatedFetch } from "@/lib/auth/server/authenticated-fetch";
import { normalizeApiBaseUrl } from "@/lib/api/base-url";
import type { ActionResult } from "@/types/common";
import type { AuctionInterestContact, AuctionInterestParticipant } from "@/lib/auctions/engine-types";

const api = `${normalizeApiBaseUrl(process.env.API_BASE_URL)}/auction-engine`;

async function request<T>(path: string, fallback: string, method = "GET", body?: unknown, isPublic = false): Promise<ActionResult<T>> {
  try {
    const init: RequestInit = {
      method,
      cache: "no-store",
      ...(body !== undefined ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : {}),
    };
    const response = isPublic
      ? await fetch(`${api}${path}`, { ...init, signal: AbortSignal.timeout(10000) })
      : await authenticatedFetch(`${api}${path}`, init, { auth: "required" });
    if (response.status === 204) return { success: true };
    const payload = await response.json();
    if (!response.ok) return { success: false, error: typeof payload.message === "string" ? payload.message : fallback };
    return { success: true, data: payload as T };
  } catch {
    return { success: false, error: fallback };
  }
}

export async function captureLotInterestAction(auctionId: string, lotId: string, contact: AuctionInterestContact) {
  return request<void>(`/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/interest`, "Não foi possível enviar seu interesse. Tente novamente.", "POST", contact, true);
}

export async function createAuctionInterestAction(auctionId: string, contact: AuctionInterestContact) {
  return request<void>(`/manager/auctions/${encodeURIComponent(auctionId)}/interests`, "Não foi possível cadastrar o interessado. Tente novamente.", "POST", contact);
}

export async function listAuctionInterestsAction(auctionId: string, cursor?: string) {
  return request<{ items: AuctionInterestParticipant[]; nextCursor: string | null }>(`/manager/auctions/${encodeURIComponent(auctionId)}/interests${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, "Não foi possível carregar os interessados.");
}

export async function setAuctionInterestEnabledAction(auctionId: string, participantId: string, enabled: boolean) {
  return request<{ enabled: boolean }>(`/manager/auctions/${encodeURIComponent(auctionId)}/interests/${encodeURIComponent(participantId)}`, "Não foi possível atualizar a habilitação. Tente novamente.", "PUT", { enabled });
}
