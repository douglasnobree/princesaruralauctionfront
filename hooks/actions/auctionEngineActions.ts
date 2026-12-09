"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { authenticatedFetch } from "@/lib/auth/server/authenticated-fetch";
import type { ActionResult } from "@/types/common";
import type { AuctionParticipantSearchResult, EngineAuctionRegistration, EngineAuctionRegistrationPage, EngineAuctionSnapshot, EngineBidHistoryPage, EngineBidHistoryQuery, EngineBidManagementResult, EngineBidResult, EngineOwnProxyBid, EnginePendingBidsPage, EnginePendingEligibilityBidsPage, EngineRealtimeTicket, EngineStream } from "@/lib/auctions/engine-types";
import type { AcquisitionSource } from "@/lib/auctions/acquisition-sources";
import { explainEngineError, getEngineErrorCode } from "@/lib/auctions/engine-errors";
import { normalizeApiBaseUrl } from "@/lib/api/base-url";
import { getCloudflareDiagnosticTarget, type CloudflareStreamSetup } from "@/lib/auctions/cloudflare-stream";

const API_URL = normalizeApiBaseUrl(process.env.API_BASE_URL);

function engineRequest(
  path: string,
  init: RequestInit = {},
  auth: "required" | "optional" = "required",
) {
  return authenticatedFetch(`${API_URL}${path}`, init, { auth });
}

async function parse<T>(response: Response, fallback: string): Promise<ActionResult<T>> {
  const payload = (await response.json().catch(() => ({}))) as { error?: { message?: string; code?: string; details?: Record<string, unknown> } | string; code?: string; message?: string; correlationId?: string };
  if (!response.ok) {
    const errorObject = typeof payload.error === "object" && payload.error !== null ? payload.error : undefined;
    const code = getEngineErrorCode(payload);
    const rawMessage = errorObject?.message || payload.message || (typeof payload.error === "string" ? payload.error : undefined) || fallback;
    return { success: false, error: explainEngineError(code, rawMessage, errorObject?.details), errorCode: code, errorDetails: errorObject?.details, correlationId: payload.correlationId };
  }
  return { success: true, data: payload as T };
}

export async function getEngineSnapshotAction(auctionId: string): Promise<ActionResult<EngineAuctionSnapshot>> {
  try {
    const response = await fetch(`${API_URL}/auction-engine/auctions/${encodeURIComponent(auctionId)}/snapshot`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    return parse(response, "Não foi possível carregar o estado do leilão.");
  } catch { return { success: false, error: "O motor de leilão está indisponível." }; }
}

export async function listAuctionLotBidsAction(auctionId: string, lotId: string, query: EngineBidHistoryQuery = {}): Promise<ActionResult<EngineBidHistoryPage>> {
  try {
    const params = new URLSearchParams();
    if (query.limit) params.set("limit", query.limit);
    if (query.beforeSequence) params.set("beforeSequence", query.beforeSequence);
    const response = await fetch(`${API_URL}/auction-engine/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/bids${params.size ? `?${params.toString()}` : ""}`, { cache: "no-store", signal: AbortSignal.timeout(10000) });
    return parse(response, "Não foi possível carregar o histórico de lances.");
  } catch { return { success: false, error: "Não foi possível consultar o histórico de lances agora." }; }
}

export async function registerAuctionAction(auctionId: string, termsVersion: string, acquisitionSource: AcquisitionSource = "UNKNOWN", whatsappOptIn = true): Promise<ActionResult<EngineAuctionRegistration>> {
  try {
    const response = await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/registration`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ termsVersion, acquisitionSource, whatsappOptIn }), cache: "no-store" });
    return parse(response, "Não foi possível habilitar sua participação.");
  } catch { return { success: false, error: "Não foi possível conectar ao motor de leilão." }; }
}

export async function getAuctionWhatsAppAvailabilityAction(auctionId: string): Promise<ActionResult<{ hasWhatsApp: boolean; maskedPhone: string | null }>> {
  try {
    return parse(await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/registration/whatsapp-availability`, { cache: "no-store" }, "optional"), "Não foi possível verificar seu telefone.");
  } catch { return { success: false, error: "Não foi possível verificar seu telefone agora." }; }
}

export async function setAuctionWhatsAppConsentAction(auctionId: string, whatsappOptIn: boolean): Promise<ActionResult<EngineAuctionRegistration>> {
  try {
    return parse(await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/registration/whatsapp-consent`, { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ whatsappOptIn }), cache: "no-store" }), "Não foi possível atualizar as notificações.");
  } catch { return { success: false, error: "Não foi possível atualizar as notificações agora." }; }
}

export async function listAuctionRegistrationsAction(auctionId: string, query: { cursor?: string; limit?: string } = {}): Promise<ActionResult<EngineAuctionRegistrationPage>> {
  try {
    const params = new URLSearchParams();
    if (query.limit) params.set("limit", query.limit);
    if (query.cursor) params.set("cursor", query.cursor);
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/registrations${params.size ? `?${params.toString()}` : ""}`, { cache: "no-store" });
    return parse(response, "Não foi possível carregar as solicitações de participação.");
  } catch { return { success: false, error: "Não foi possível consultar as solicitações agora." }; }
}

export async function setAuctionRegistrationEnabledAction(auctionId: string, registrationId: string, enabled: boolean): Promise<ActionResult<EngineAuctionRegistration>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/registrations/${encodeURIComponent(registrationId)}`, { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ enabled }), cache: "no-store" });
    return parse(response, enabled ? "Não foi possível habilitar este participante." : "Não foi possível bloquear este participante.");
  } catch { return { success: false, error: "Não foi possível atualizar a habilitação agora." }; }
}

export async function getAuctionRegistrationAction(auctionId: string): Promise<ActionResult<EngineAuctionRegistration | null>> {
	try {
		const response = await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/registration`, { cache: "no-store" }, "optional");
		return parse(response, "Não foi possível verificar sua participação.");
	} catch { return { success: false, error: "Não foi possível verificar sua participação agora." }; }
}

export async function listManagerLotBidsAction(auctionId: string, lotId: string, query: EngineBidHistoryQuery = {}): Promise<ActionResult<EngineBidHistoryPage>> {
  try {
    const params = new URLSearchParams();
    if (query.limit) params.set("limit", query.limit);
    if (query.beforeSequence) params.set("beforeSequence", query.beforeSequence);
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/bids${params.size ? `?${params.toString()}` : ""}`, { cache: "no-store" });
    return parse(response, "Não foi possível carregar o histórico de lances.");
  } catch { return { success: false, error: "Não foi possível consultar o histórico de lances agora." }; }
}

export async function updateManagerBidAction(bidId: string, input: { amountCents: string; reason: string; expectedVersion?: string }): Promise<ActionResult<EngineBidManagementResult>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/bids/${encodeURIComponent(bidId)}`, { method: "PATCH", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(input), cache: "no-store" });
    return parse(response, "Não foi possível corrigir o lance.");
  } catch { return { success: false, error: "Não foi possível atualizar o lance agora." }; }
}

export async function deleteManagerBidAction(bidId: string, input: { reason: string; expectedVersion?: string }): Promise<ActionResult<EngineBidManagementResult>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/bids/${encodeURIComponent(bidId)}`, { method: "DELETE", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(input), cache: "no-store" });
    return parse(response, "Não foi possível anular o lance.");
  } catch { return { success: false, error: "Não foi possível anular o lance agora." }; }
}

/** @deprecated The approval queue is legacy and intentionally disabled. */
export async function listManagerPendingBidsAction(auctionId: string): Promise<ActionResult<EnginePendingBidsPage>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/pending-bids?limit=100`, { cache: "no-store" });
    return parse(response, "NÃ£o foi possÃ­vel carregar os prÃ©-lances pendentes.");
  } catch { return { success: false, error: "NÃ£o foi possÃ­vel consultar os prÃ©-lances pendentes agora." }; }
}

export async function listManagerPendingEligibilityBidsAction(auctionId: string, query: { lotId?: string; limit?: string } = {}): Promise<ActionResult<EnginePendingEligibilityBidsPage>> {
  try {
    const params = new URLSearchParams();
    if (query.lotId) params.set("lotId", query.lotId);
    if (query.limit) params.set("limit", query.limit);
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/pending-eligibility-bids${params.size ? `?${params.toString()}` : ""}`, { cache: "no-store" });
    return parse(response, "Não foi possível carregar os lances aguardando análise.");
  } catch { return { success: false, error: "Não foi possível consultar os lances aguardando análise agora." }; }
}

/** @deprecated The approval queue is legacy and intentionally disabled. */
export async function approveManagerBidAction(bidRequestId: string): Promise<ActionResult<EngineBidResult>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/bids/${encodeURIComponent(bidRequestId)}/approve`, { method: "POST", headers: { "Idempotency-Key": randomUUID() }, cache: "no-store" });
    return parse(response, "NÃ£o foi possÃ­vel aprovar o prÃ©-lance.");
  } catch { return { success: false, error: "NÃ£o foi possÃ­vel aprovar o prÃ©-lance agora." }; }
}

/** @deprecated The approval queue is legacy and intentionally disabled. */
export async function rejectManagerBidAction(bidRequestId: string, reason: string): Promise<ActionResult<EngineBidResult>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/bids/${encodeURIComponent(bidRequestId)}/reject`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ reason }), cache: "no-store" });
    return parse(response, "NÃ£o foi possÃ­vel rejeitar o prÃ©-lance.");
  } catch { return { success: false, error: "NÃ£o foi possÃ­vel rejeitar o prÃ©-lance agora." }; }
}

async function submitBid(path: string, body: Record<string, string>): Promise<ActionResult<EngineBidResult>> {
  try {
    const response = await engineRequest(path, { method: path.endsWith("proxy-bid") ? "PUT" : "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(body), cache: "no-store" });
    return parse(response, "O lance não foi aceito.");
  } catch { return { success: false, error: "Não foi possível enviar o lance." }; }
}

export async function placeBidAction(auctionId: string, lotId: string, amountCents: string, expectedVersion?: string) { return submitBid(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/bids`, { amountCents, ...(expectedVersion ? { expectedVersion } : {}) }); }
export async function setProxyBidAction(auctionId: string, lotId: string, maxBidCents: string, expectedVersion?: string) { return submitBid(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/proxy-bid`, { amountCents: maxBidCents, ...(expectedVersion ? { expectedVersion } : {}) }); }

export async function getOwnProxyBidAction(auctionId: string, lotId: string): Promise<ActionResult<EngineOwnProxyBid>> {
	try {
		const response = await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/proxy-bid`, { cache: "no-store" }, "optional");
		return parse(response, "Não foi possível consultar seu teto automático.");
	} catch { return { success: false, error: "Não foi possível consultar seu teto automático agora." }; }
}

export type SandboxAuction = {
  auctionId: string;
  externalAuctionId: string;
  title: string;
  status: string;
  mode: string;
  participantId: string;
  lots: Array<{ id: string; externalLotId: string; lotNumber: number; title: string; status?: string }>;
};

export async function createSandboxAuctionAction(input: { label?: string; lotCount?: number } = {}): Promise<ActionResult<SandboxAuction>> {
  try {
    const response = await engineRequest(`/auction-engine/sandbox/auctions`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(input), cache: "no-store" });
    return parse(response, "Não foi possível criar o leilão de teste.");
  } catch { return { success: false, error: "Não foi possível conectar ao ambiente de teste." }; }
}

export async function buyMarketLotAction(auctionId: string, lotId: string, idempotencyKey: string): Promise<ActionResult<import("@/lib/auctions/engine-types").EngineMarketPurchaseResult>> {
  try {
    const response = await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/reservation`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify({ quantity: 1 }), cache: "no-store" });
    return parse(response, "Não foi possível concluir a compra deste lote.");
  } catch { return { success: false, error: "O motor não confirmou o resultado desta tentativa. Tente novamente; a mesma chave será reutilizada e não criará uma segunda venda." }; }
}

/** Compatibilidade de nome enquanto o catálogo migra para a modalidade Mercado. */
export const buyShoppingLotAction = buyMarketLotAction;
export const reserveShoppingLotAction = buyMarketLotAction;

export async function listMarketSalesAction(auctionId: string): Promise<ActionResult<import("@/lib/auctions/engine-types").EngineMarketSalesPage>> {
	try {
		const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/shopping-sales`, { cache: "no-store" });
		return parse(response, "Não foi possível carregar as vendas do Mercado.");
	} catch { return { success: false, error: "Não foi possível carregar as vendas do Mercado agora." }; }
}

export async function issueRealtimeTicketAction(auctionId: string): Promise<ActionResult<EngineRealtimeTicket>> {
  try {
		const response = await engineRequest(`/auction-engine/auctions/${encodeURIComponent(auctionId)}/realtime/tickets`, { method: "POST", headers: { "Idempotency-Key": randomUUID() }, cache: "no-store" }, "optional");
    return parse(response, "Não foi possível conectar ao tempo real.");
  } catch { return { success: false, error: "Tempo real indisponível; atualize a página para consultar o snapshot." }; }
}

export async function managerAuctionCommandAction(auctionId: string, action: string, expectedVersion?: string, endsAt?: string): Promise<ActionResult<Record<string, unknown>>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/${action}`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ expectedVersion, endsAt }), cache: "no-store" });
    const result = await parse<Record<string, unknown>>(response, "Não foi possível executar o comando do manager.");
    if (result.success) revalidatePath(`/admin/leiloes/${auctionId}`);
    return result;
  } catch { return { success: false, error: "Não foi possível executar o comando do manager." }; }
}

export async function managerLotCommandAction(auctionId: string, lotId: string, action: string, expectedVersion?: string, input?: { endsAt?: string; participantId?: string; amountCents?: string; reason?: string }): Promise<ActionResult<Record<string, unknown>>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/${action}`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify({ expectedVersion, ...input }), cache: "no-store" });
    const result = await parse<Record<string, unknown>>(response, "Não foi possível alterar o estado do lote.");
    if (result.success && ["reopen", "replace-sale"].includes(action)) revalidatePath(`/admin/leiloes/${auctionId}`);
    return result;
  } catch { return { success: false, error: "Não foi possível conectar ao control room." }; }
}

export async function managerCurrentLotAction(auctionId: string, lotId: string, expectedVersion: string): Promise<ActionResult<Record<string, unknown>>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/current-lot`, {
      method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
      body: JSON.stringify({ lotId, expectedVersion }), cache: "no-store",
    });
    return parse(response, "Não foi possível colocar este lote em destaque.");
  } catch { return { success: false, error: "Não foi possível atualizar o lote em destaque." }; }
}

export async function getEnabledAuctionParticipantsAction(cursor?: string): Promise<ActionResult<import("@/lib/auctions/engine-types").AuctionEnabledParticipantsPage>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/participants/enabled${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
    return parse(response, "Não foi possível carregar os usuários habilitados.");
  } catch { return { success: false, error: "Não foi possível carregar os usuários habilitados agora." }; }
}

export async function searchAuctionParticipantsAction(query: string): Promise<ActionResult<AuctionParticipantSearchResult[]>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/participants?q=${encodeURIComponent(query)}`, { cache: "no-store" });
    return parse(response, "Não foi possível pesquisar os usuários.");
  } catch { return { success: false, error: "Não foi possível pesquisar os usuários agora." }; }
}

export async function createQuickParticipantAction(input: { name: string; document: string; phone?: string; whatsappOptIn?: boolean }): Promise<ActionResult<AuctionParticipantSearchResult>> {
  const name = input.name.trim();
  const document = input.document.trim();
  if (name.length < 2) return { success: false, error: "Informe o nome do participante." };
  if (![11, 14].includes(document.replace(/\D/g, "").length)) return { success: false, error: "Informe um CPF ou CNPJ válido." };

  try {
    const response = await engineRequest(`/auction-engine/manager/participants/quick`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
      body: JSON.stringify({ name, document, ...(input.phone?.trim() ? { phone: input.phone.trim() } : {}), whatsappOptIn: input.whatsappOptIn === true }),
      cache: "no-store",
    });
    return parse(response, "Não foi possível cadastrar o participante rápido.");
  } catch {
    return { success: false, error: "Não foi possível cadastrar o participante rápido agora." };
  }
}

export async function searchAuctionParticipantsFormAction(
  _previousState: ActionResult<AuctionParticipantSearchResult[]>,
  formData: FormData,
): Promise<ActionResult<AuctionParticipantSearchResult[]>> {
  const query = String(formData.get("query") ?? "").trim();
  if (query.length < 2) return { success: false, error: "Digite pelo menos 2 caracteres para pesquisar." };

  const result = await searchAuctionParticipantsAction(query);
  if (result.success && result.data?.length === 0) return { success: false, error: "Nenhum usuário cadastrado foi encontrado.", data: [] };
  return result;
}

export async function setAuctionParticipantEligibilityAction(userId: string, enabled: boolean): Promise<ActionResult<AuctionParticipantSearchResult>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/participants/${encodeURIComponent(userId)}/eligibility`, {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() },
      body: JSON.stringify({ enabled }),
      cache: "no-store",
    });
    return parse(response, enabled ? "Não foi possível habilitar este usuário." : "Não foi possível bloquear este usuário.");
  } catch { return { success: false, error: "Não foi possível atualizar a habilitação global agora." }; }
}

export async function managerFloorBidAction(auctionId: string, lotId: string, input: { participantId: string; amountCents: string; origin: "FLOOR" | "PHONE"; acquisitionSource?: AcquisitionSource; expectedVersion?: string }, idempotencyKey: string): Promise<ActionResult<EngineBidResult> & { outcomeUnknown?: boolean }> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/lots/${encodeURIComponent(lotId)}/floor-bids`, { method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey }, body: JSON.stringify(input), cache: "no-store", signal: AbortSignal.timeout(15000) });
    const result = await parse<EngineBidResult>(response, "Não foi possível registrar o lance assistido.");
    if (!result.success && (response.status === 408 || response.status === 429 || response.status >= 500)) return { ...result, outcomeUnknown: true };
    return result;
  } catch { return { success: false, error: "Não foi possível confirmar a resposta do motor de leilão.", outcomeUnknown: true }; }
}

function parseBidAmountToCents(value: string) {
  const normalized = value.trim().replace(/\./g, "").replace(",", ".");
  if (!/^\d+(\.\d{0,2})?$/.test(normalized)) return null;
  const [whole, fraction = ""] = normalized.split(".");
  return `${BigInt(whole)}${fraction.padEnd(2, "0")}`.replace(/^0+(?=\d)/, "");
}

export async function managerFloorBidFormAction(
  auctionId: string,
  _previousState: ActionResult<EngineBidResult>,
  formData: FormData,
): Promise<ActionResult<EngineBidResult>> {
  const lotId = String(formData.get("lotId") ?? "").trim();
  const participantId = String(formData.get("participantId") ?? "").trim();
  const amountCents = parseBidAmountToCents(String(formData.get("amount") ?? ""));
  const origin = formData.get("origin");
  const expectedVersion = String(formData.get("expectedVersion") ?? "").trim();

  if (!lotId) return { success: false, error: "Escolha um lote aberto." };
  if (!participantId) return { success: false, error: "Escolha o usuário que está ofertando o lance." };
  if (!amountCents) return { success: false, error: "Informe um valor de lance válido." };
  if (origin !== "FLOOR" && origin !== "PHONE") return { success: false, error: "Escolha uma origem de lance válida." };

  return managerFloorBidAction(auctionId, lotId, {
    participantId,
    amountCents,
    origin,
    ...(expectedVersion ? { expectedVersion } : {}),
  }, randomUUID());
}

export async function prepareCloudflareStreamAction(auctionId: string): Promise<ActionResult<CloudflareStreamSetup>> {
  const correlationId = randomUUID();
  const path = `/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/stream/cloudflare`;
  const startedAt = Date.now();
  const diagnostic = { correlationId, auctionId, method: "POST", target: getCloudflareDiagnosticTarget(`${API_URL}${path}`) };
  console.info("[cloudflare-stream]", { event: "prepare.request", ...diagnostic });
  try {
    const response = await engineRequest(path, {
      method: "POST", headers: { "Idempotency-Key": correlationId, "X-Correlation-Id": correlationId }, cache: "no-store", signal: AbortSignal.timeout(30000),
    });
    const result = await parse<CloudflareStreamSetup>(response, "Não foi possível preparar a transmissão na Cloudflare.");
    const missingRoute = response.status === 404 && !result.errorCode && /^Cannot POST\s/.test(result.error ?? "");
    const log = response.ok ? console.info : console.error;
    log("[cloudflare-stream]", { event: "prepare.response", ...diagnostic, httpStatus: response.status, durationMs: Date.now() - startedAt, missingRoute });
    if (missingRoute) {
      return { success: false, error: "A API não encontrou a rota de preparação da Cloudflare. Verifique se o backend foi atualizado e se o frontend está conectado à API correta.", errorCode: "CLOUDFLARE_STREAM_ROUTE_NOT_FOUND", correlationId };
    }
    return { ...result, correlationId };
  } catch (cause: unknown) {
    console.error("[cloudflare-stream]", { event: "prepare.connection_failed", ...diagnostic, durationMs: Date.now() - startedAt, errorType: cause instanceof Error && ["TypeError", "AbortError", "TimeoutError"].includes(cause.name) ? cause.name : "Error" });
    return { success: false, error: "Não foi possível conectar à API para preparar a transmissão. Tente novamente.", errorCode: "CLOUDFLARE_STREAM_CONNECTION_FAILED", correlationId };
  }
}

export async function managerStreamAction(auctionId: string, input: { provider: string; status: string; playbackUrl?: string; providerStreamId?: string; expectedVersion?: string }): Promise<ActionResult<EngineStream>> {
  try {
    const response = await engineRequest(`/auction-engine/manager/auctions/${encodeURIComponent(auctionId)}/stream`, { method: "PUT", headers: { "Content-Type": "application/json", "Idempotency-Key": randomUUID() }, body: JSON.stringify(input), cache: "no-store" });
    return parse(response, "Não foi possível atualizar a transmissão.");
  } catch { return { success: false, error: "Não foi possível conectar ao control room." }; }
}
