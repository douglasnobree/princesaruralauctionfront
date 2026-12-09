"use client";

import {
  CheckCircle2,
  Clock3,
  Download,
  Gavel,
  Loader2,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Square,
  Undo2,
} from "lucide-react";
import { useEffect, useEffectEvent, useRef, useState, useTransition } from "react";
import {
  createQuickParticipantAction,
  issueRealtimeTicketAction,
  managerAuctionCommandAction,
  managerFloorBidAction,
  managerLotCommandAction,
  managerCurrentLotAction,
  managerStreamAction,
  searchAuctionParticipantsAction,
} from "@/hooks/actions/auctionEngineActions";
import { managerRead } from "@/lib/auctions/manager-read";
import { formatEngineBrtInstant, getEngineQuickBidOptions } from "@/lib/auctions/engine-formatters";
import { getFloorBidAmount, mergeOperationSnapshot, type FloorBidValueDraft } from "@/lib/auctions/operation-state";
import { auctionAcceptsBids, isPreBidClosed, isShoppingPurchaseOpen } from "@/lib/auctions/bid-window";
import { useVisiblePoll } from "@/hooks/use-visible-poll";
import { AuctionPendingEligibilityBids } from "@/components/Management/AuctionPendingEligibilityBids";
import { AuctionParticipantsPanel } from "@/components/Management/AuctionParticipantsPanel";
import { AuctionBroadcastPanel } from "@/components/Management/AuctionBroadcastPanel";
import { AuctionBidHistory } from "@/components/Management/AuctionBidHistory";
import { AuctionCommunicationPanel } from "@/components/Management/AuctionCommunicationPanel";
import { AuctionDeadlineDialog, ReplaceAuctionSaleDialog } from "@/components/Management/AuctionRecoveryDialogs";
import { CloudflareStreamSetupPanel } from "@/components/Management/CloudflareStreamSetupPanel";
import { CLOUDFLARE_WEBRTC_PROVIDER, isCloudflareWebRtcPlaybackUrl } from "@/lib/auctions/cloudflare-stream";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import type { AuctionAdminLot } from "@/types/auction-admin";
import type { AuctionCapabilities } from "@/components/Management/capabilities";
import type {
  AuctionParticipantSearchResult,
  EngineAuctionSnapshot,
  EngineBidResult,
  EngineLot,
} from "@/lib/auctions/engine-types";
import { acquisitionSourceOptions, type AcquisitionSource } from "@/lib/auctions/acquisition-sources";

const auctionLabels: Record<string, string> = {
  DRAFT: "Rascunho",
  REVIEW: "Em revisão",
  SCHEDULED: "Pré-leilão aberto",
  RUNNING: "Em andamento",
  PAUSED: "Pausado",
  FINISHED: "Encerrado",
  CANCELLED: "Cancelado",
  ABORTED: "Abortado",
};
const lotLabels: Record<string, string> = {
  DRAFT: "Rascunho",
  QUEUED: "Na fila",
  OPEN: "Aberto",
  PAUSED: "Pausado",
  CLOSING: "Fechando",
  SOLD: "Vendido",
  UNSOLD: "Não vendido",
  CANCELLED: "Cancelado",
};
function auctionActionAllowed(
  status: string,
  action: "start" | "pause" | "resume" | "finish",
  mode: EngineAuctionSnapshot["auction"]["mode"],
) {
  if (action === "start") return mode === "LIVE" && status === "SCHEDULED";
  if (action === "pause") return mode === "LIVE" && status === "RUNNING";
  if (action === "resume") return mode === "LIVE" && status === "PAUSED";
  return mode === "LIVE"
    ? ["RUNNING", "PAUSED"].includes(status)
    : ["SCHEDULED", "RUNNING", "PAUSED"].includes(status);
}
function lotActionAllowed(
  status: string,
  action: "open" | "pause" | "resume" | "sell",
) {
  return action === "open"
    ? status === "QUEUED"
    : action === "pause"
      ? status === "OPEN"
      : action === "resume"
        ? status === "PAUSED"
        : ["OPEN", "PAUSED", "CLOSING"].includes(status);
}
function money(value: string | null, currency: string) {
  return value === null
    ? "Sem lance"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency }).format(
        Number(value) / 100,
      );
}
function isValidStreamUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}
function streamProviderLabel(provider: string) {
  return provider === CLOUDFLARE_WEBRTC_PROVIDER
    ? "Cloudflare WebRTC"
    : provider === "youtube"
    ? "YouTube Live"
    : provider === "hls"
      ? "HLS (.m3u8)"
      : provider === "direct"
        ? "Stream direto"
        : "Outro serviço";
}

export function AuctionOperationPanel({
  auctionId,
  initialSnapshot,
  initialError,
  capabilities,
  lots = [],
  onFinished,
  onReopened,
}: {
  auctionId: string;
  initialSnapshot: EngineAuctionSnapshot | null;
  initialError?: string;
  capabilities: AuctionCapabilities;
  lots?: AuctionAdminLot[];
  onFinished?: (auctionId: string) => void;
  onReopened?: (auctionId: string) => void;
}) {
  const [snapshot, setSnapshot] = useState(initialSnapshot);
  const snapshotRef = useRef(initialSnapshot);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();
  const [streamProvider, setStreamProvider] = useState(
    initialSnapshot?.stream?.provider || CLOUDFLARE_WEBRTC_PROVIDER,
  );
  const [streamUrl, setStreamUrl] = useState(
    initialSnapshot?.stream?.playbackUrl || "",
  );
  const [providerStreamId, setProviderStreamId] = useState(
    initialSnapshot?.stream?.providerStreamId || "",
  );
  const [streamSetupPending, setStreamSetupPending] = useState(false);
  const [tool, setTool] = useState<"bids" | "participants" | "broadcast" | "communication">("bids");
  const [selectedLot, setSelectedLot] = useState("");
  const [pendingBidRecovery, setPendingBidRecovery] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(initialError ?? null);
  const [refreshing, setRefreshing] = useState(false);
  const streamDirty = useRef(false);
  const requestVersion = useRef(0);
  const streamVersionRef = useRef(initialSnapshot?.stream?.version);
  function applySnapshot(data: EngineAuctionSnapshot) {
    const next = mergeOperationSnapshot(snapshotRef.current, data);
    if (next.auction.status === "FINISHED" && snapshotRef.current?.auction.status !== "FINISHED") {
      onFinished?.(auctionId);
    }
    if (next.auction.status === "RUNNING" && snapshotRef.current?.auction.status !== "RUNNING") onReopened?.(auctionId);
    snapshotRef.current = next;
    setSnapshot(next);
    return next;
  }
  async function refresh(successMessage?: string, signal?: AbortSignal) {
    const request = ++requestVersion.current;
    try {
      const data = await managerRead<EngineAuctionSnapshot>(`auctions/${encodeURIComponent(auctionId)}/snapshot`, signal);
      if (signal?.aborted) return null;
      if (request !== requestVersion.current) return mergeOperationSnapshot(snapshotRef.current, data);
      const next = applySnapshot(data);
      if (!streamDirty.current && streamVersionRef.current !== next.stream?.version) {
        setStreamProvider(next.stream?.provider || CLOUDFLARE_WEBRTC_PROVIDER);
        setStreamUrl(next.stream?.playbackUrl || "");
        setProviderStreamId(next.stream?.providerStreamId || "");
      }
      streamVersionRef.current = next.stream?.version;
      setSyncError(null);
      if (successMessage) setMessage(successMessage);
      return next;
    } catch (cause) {
      if (!signal?.aborted && request === requestVersion.current) setSyncError(cause instanceof Error ? cause.message : "Não foi possível atualizar o estado.");
      return null;
    } finally { if (!signal?.aborted) setRefreshing(false); }
  }
  useVisiblePoll(async (signal) => { if (snapshot && !isPending && !refreshing && !pendingBidRecovery) await refresh(undefined, signal); }, 2500);
  const hasSnapshot = Boolean(snapshot);
  const refreshFromRealtime = useEffectEvent(() => {
    if (!document.hidden && !pendingBidRecovery) void refresh();
  });
  useEffect(() => {
    if (!hasSnapshot) return;
    let stopped = false;
    let socket: WebSocket | undefined;
    let retryTimer: ReturnType<typeof setTimeout>;
    let retries = 0;
    function retry() {
      if (!stopped) retryTimer = setTimeout(() => void connect(), Math.min(10000, 1200 * 2 ** retries++));
    }
    async function connect() {
      try {
        const result = await issueRealtimeTicketAction(auctionId);
        if (stopped) return;
        if (!result.success || !result.data) { retry(); return; }
        const wsBase = process.env.NEXT_PUBLIC_AUCTION_ENGINE_WS_URL || "ws://localhost:4100/ws";
        socket = new WebSocket(`${wsBase}?ticket=${encodeURIComponent(result.data.ticket)}&auctionId=${encodeURIComponent(result.data.auctionId)}`);
        socket.onopen = () => { retries = 0; };
        socket.onmessage = (event) => {
          if (stopped) return;
          try {
            const data = JSON.parse(event.data as string) as { type?: string };
            if (["snapshot", "event", "replayed", "resync_required"].includes(data.type ?? "")) refreshFromRealtime();
          } catch { /* Polling continues if a realtime message is invalid. */ }
        };
        socket.onclose = retry;
      } catch { retry(); }
    }
    void connect();
    return () => { stopped = true; clearTimeout(retryTimer); socket?.close(); };
  }, [auctionId, hasSnapshot]);
  function run(action: () => Promise<{ success: boolean; error?: string }>, confirmation?: string, successMessage = "Comando registrado.") {
    if (confirmation && !window.confirm(confirmation)) return;
    startTransition(async () => {
      setError(null);
      setMessage(null);
      ++requestVersion.current;
      const result = await action();
      if (!result.success) {
        setError(result.error || "Comando não executado.");
        await refresh();
        return;
      }
      setMessage(successMessage);
      await refresh();
    });
  }
  if (!snapshot)
    return (
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
        <h2 className="font-semibold">Operação ainda não disponível</h2>
        <p className="mt-1 leading-6">
          {syncError || error ||
            "Use Publicar ou Preparar operação no início desta página para liberar a operação do leilão."}
        </p>
        <button type="button" disabled={refreshing} onClick={() => { setRefreshing(true); void refresh(); }} className="mt-3 min-h-11 underline">{refreshing ? "Atualizando…" : "Tentar novamente"}</button>
      </section>
    );
  const auction = snapshot.auction;
  const downloadLots = () => {
    const content = [...snapshot.lots]
      .sort((a, b) => a.lotNumber - b.lotNumber)
      .map((lot) => `Lote ${lot.lotNumber}:\r\n${lot.title}\r\n\r\n`)
      .join("");
    const blob = new Blob(["\uFEFF", content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `Lotes do Leilão ${auction.title}.txt`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const canOperate = capabilities.canManageStatus && !syncError;
  const serverTime = Date.parse(snapshot.serverTime);
  const accepting = auction.mode === "SHOPPING"
    ? isShoppingPurchaseOpen(auction, serverTime)
    : auctionAcceptsBids(auction, serverTime) && !isPreBidClosed(auction, serverTime);
  const ended = auction.status === "FINISHED" || Boolean(auction.endsAt && serverTime >= Date.parse(auction.endsAt) && auction.mode !== "TIMED");
  const canReopen = capabilities.canManageStatus && (accepting || ended || (auction.mode !== "SHOPPING" && auction.status === "PAUSED"));
  const canExtend = capabilities.canManageStatus && ["RUNNING", "PAUSED", "SCHEDULED", "FINISHED"].includes(auction.status) &&
    (!auction.startsAt || Date.parse(auction.startsAt) <= serverTime) && snapshot.lots.some((lot) => ["OPEN", "PAUSED", "QUEUED"].includes(lot.status));
  const currentEnd = auction.endsAt ? Date.parse(auction.endsAt) : 0;
  const deadlineBase = ended ? serverTime : Math.max(serverTime, currentEnd || 0);
  const defaultEnd = Number.isFinite(deadlineBase) ? new Date(deadlineBase + 30 * 60 * 1000).toISOString() : undefined;
  const canBid = capabilities.canManageBids;
  function setStream(status: "LIVE" | "ENDED") {
    const current = status === "ENDED" ? snapshot?.stream : null;
    const provider = current?.provider || streamProvider.trim().toLowerCase() || "custom";
    const playbackUrl = current?.playbackUrl || streamUrl.trim();
    if (status === "LIVE" && provider === CLOUDFLARE_WEBRTC_PROVIDER && !isCloudflareWebRtcPlaybackUrl(playbackUrl)) {
      setError("Informe a URL de reprodução da Cloudflare terminada em /webRTC/play. O endereço de publicação do OBS deve ficar apenas com o operador.");
      return;
    }
    if (
      status === "LIVE" &&
      provider !== "mock" &&
      !isValidStreamUrl(playbackUrl)
    ) {
      setError(
        "Informe uma URL HTTPS da transmissão antes de colocar o sinal ao vivo.",
      );
      return;
    }
    run(async () => {
      const result = await managerStreamAction(auctionId, {
        provider,
        status,
        ...(playbackUrl ? { playbackUrl } : {}),
        ...(current?.providerStreamId || providerStreamId.trim()
          ? { providerStreamId: current?.providerStreamId || providerStreamId.trim() }
          : {}),
        expectedVersion: snapshot?.stream?.version ?? "0",
        ...(provider === "mock" && !playbackUrl
          ? { playbackUrl: `https://mock-stream.invalid/${auction.externalId}` }
          : {}),
      });
      if (result.success) streamDirty.current = false;
      return result;
    });
  }
  const historyLot = snapshot.lots.find((lot) => lot.externalId === selectedLot) ?? snapshot.lots.find((lot) => lot.status === "OPEN") ?? snapshot.lots[0];
  const isMarket = auction.mode === "SHOPPING";
  const isLive = auction.mode === "LIVE";
  const availableTools = [
    { value: "bids", label: "Lances e habilitações", visible: !isMarket && (capabilities.canViewBids || canOperate) },
    { value: "participants", label: "Participantes", visible: canOperate },
    { value: "broadcast", label: "Transmissão / OBS", visible: isLive },
    { value: "communication", label: "Comunicação", visible: capabilities.canNotifyParticipants },
  ] as const;
  const visibleTools = availableTools.filter((item) => item.visible);
  const activeTool = visibleTools.some((item) => item.value === tool) ? tool : visibleTools[0]?.value;
  function applyFloorBidResult(lotExternalId: string, result: EngineBidResult) {
    ++requestVersion.current;
    const current = snapshotRef.current;
    if (current) {
      applySnapshot({
        ...current,
        lots: current.lots.map((lot) => lot.externalId !== lotExternalId || BigInt(lot.version) > BigInt(result.version) ? lot : {
          ...lot,
          currentPriceCents: result.currentPriceCents,
          currentIncrementCents: result.currentIncrementCents ?? lot.currentIncrementCents,
          nextBidCents: result.nextBidCents,
          currentBidderAlias: result.currentBidderAlias,
          currentBidderName: result.currentBidderName === undefined ? lot.currentBidderName : result.currentBidderName,
          lotSequence: result.lotSequence,
          version: result.version,
          endsAt: result.endsAt,
          status: result.lotStatus ?? (result.sold ? "SOLD" : lot.status),
        }),
      });
    }
    void refresh();
  }
  return (
    <section className="space-y-5" aria-labelledby="operation-title" aria-busy={isPending}>
      <div className="flex flex-col gap-3 border-b border-[#e9efeb] pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="operation-title" className="text-xl font-bold">
            {isLive ? "Operação ao vivo" : isMarket ? "Operação do Mercado" : "Operação do Shopping"}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
            {isMarket ? "Acompanhe os lotes à venda e as habilitações dos compradores." : "Controle lotes, registre lances e acompanhe participantes nesta página."}
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full bg-white px-3 py-2 text-sm font-semibold shadow-sm">
          <span
            className={`size-2 rounded-full ${auction.status === "FINISHED" ? "bg-slate-400" : "bg-emerald-500"}`}
            aria-hidden="true"
          />
          {auction.status === "SCHEDULED" && !auction.preBidEnabled ? "Programado" : (auctionLabels[auction.status] ?? auction.status)}
        </span>
      </div>
      <section className="rounded-2xl border border-[#dfe8e2] bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap gap-2" aria-label="Comandos do leilão">
          {canExtend ? <AuctionDeadlineDialog
            label={ended ? "Reabrir leilão" : "Prorrogar leilão"}
            title={ended ? "Reabrir leilão" : "Prorrogar leilão"}
            description={auction.mode === "SHOPPING" ? "Escolha até quando os lotes disponíveis poderão ser comprados." : "Os lotes em disputa com prazo menor passam a usar a nova data. Os resultados já registrados permanecem no histórico."}
            confirmation={ended ? "Reabrir leilão" : "Salvar novo prazo"}
            defaultEnd={defaultEnd} needsDate disabled={!canOperate || isPending || pendingBidRecovery} version={auction.version}
            onConfirm={(version, endsAt) => run(() => managerAuctionCommandAction(auctionId, "extend", version, endsAt), undefined, "Novo prazo registrado.")}
          /> : null}
          {isLive ? <><CommandButton
            label="Iniciar ao vivo"
            icon={<Play className="size-4" />}
            disabled={
              !canOperate ||
              isPending ||
              pendingBidRecovery ||
              !auctionActionAllowed(auction.status, "start", auction.mode)
            }
            onClick={() =>
              run(() =>
                managerAuctionCommandAction(
                  auctionId,
                  "start",
                  auction.version,
                ),
              )
            }
          />
          <CommandButton
            label="Pausar"
            icon={<Pause className="size-4" />}
            disabled={
              !canOperate ||
              isPending ||
              pendingBidRecovery ||
              !auctionActionAllowed(auction.status, "pause", auction.mode)
            }
            onClick={() =>
              run(() =>
                managerAuctionCommandAction(
                  auctionId,
                  "pause",
                  auction.version,
                ),
              )
            }
          />
          <CommandButton
            label="Retomar"
            icon={<Undo2 className="size-4" />}
            disabled={
              !canOperate ||
              isPending ||
              pendingBidRecovery ||
              !auctionActionAllowed(auction.status, "resume", auction.mode)
            }
            onClick={() =>
              run(() =>
                managerAuctionCommandAction(
                  auctionId,
                  "resume",
                  auction.version,
                ),
              )
            }
          /></> : null}
          <CommandButton
            danger
            label="Encerrar leilão"
            icon={<Square className="size-4" />}
            disabled={
              !canOperate ||
              isPending ||
              pendingBidRecovery ||
              !auctionActionAllowed(auction.status, "finish", auction.mode)
            }
            onClick={() =>
              run(() =>
                managerAuctionCommandAction(
                  auctionId,
                  "finish",
                  auction.version,
                ),
                isMarket ? "Encerrar o Mercado agora? Os demais lotes serão encerrados sem venda." : isLive ? "Encerrar este leilão? Confira os lotes e lances antes de confirmar." : "Encerrar o Shopping agora? Os lotes restantes serão finalizados e os lances válidos definirão os arremates.",
              )
            }
          />
          <button
            type="button"
            onClick={() => { setRefreshing(true); void refresh("Estado atualizado."); }}
            disabled={isPending || refreshing || pendingBidRecovery}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#dfe8e2] px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
          >
            <RefreshCw className={`size-4 ${refreshing ? "animate-spin" : ""}`} aria-hidden="true" />
            Atualizar estado
          </button>
          <button
            type="button"
            onClick={downloadLots}
            disabled={snapshot.lots.length === 0}
            className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#dfe8e2] px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f08a24] disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden="true" />
            Baixar lotes (.txt)
          </button>
        </div>
        {auction.endsAt && !ended ? <p className="mt-3 text-xs text-slate-600">Prazo atual em {formatEngineBrtInstant(auction.endsAt)}</p> : null}
        {auction.mode === "TIMED" && auction.status !== "FINISHED" ? <p className="mt-3 text-xs text-slate-600">Cada lote fecha no horário configurado. Para antecipar o fechamento dos lotes restantes, use Encerrar leilão.</p> : null}
      </section>
      {isPending ? <p role="status" className="flex items-center gap-2 text-sm font-semibold text-secondary"><Loader2 className="size-4 animate-spin" />Executando comando…</p> : null}
      {syncError ? <p role="alert" className="rounded-lg bg-amber-50 p-4 text-sm text-amber-900">Atualização interrompida. {syncError} Os valores exibidos podem estar desatualizados.</p> : null}
      {message ? (
        <p
          role="status"
          className="inline-flex items-center gap-2 rounded-lg bg-[#e8f4ee] px-4 py-3 text-sm font-semibold text-[#075b3e]"
        >
          <CheckCircle2 className="size-4" aria-hidden="true" />
          {message}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800"
        >
          {error}
        </p>
      ) : null}
      <section
        className="overflow-hidden rounded-2xl border border-[#dfe8e2] bg-white shadow-sm"
        aria-labelledby="engine-lots-title"
      >
        <div className="border-b border-[#e9efeb] px-4 py-4 sm:px-5">
          <h3 id="engine-lots-title" className="font-semibold">
            Controle dos lotes
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            {isMarket ? "Selecione um lote para consultar o preço fixo e a situação da venda." : "Acompanhe o valor e a liderança de cada lote. Selecione um lote para consultar seus lances."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-3 border-b px-4 py-3 sm:px-5">
          <label className="min-w-0 flex-1 basis-full text-xs font-semibold sm:basis-64" htmlFor="operation-lot">Selecionar lote
            <select id="operation-lot" className="admin-field" value={historyLot?.externalId ?? ""} onChange={(event) => setSelectedLot(event.target.value)} disabled={pendingBidRecovery}>
              {[...snapshot.lots].sort((a, b) => a.lotNumber - b.lotNumber).map((lot) => <option key={lot.externalId} value={lot.externalId}>Lote {lot.lotNumber} — {lot.title} · {lotLabels[lot.status] ?? lot.status}</option>)}
            </select>
          </label>
          {historyLot && capabilities.canManageLots && auction.mode === "LIVE" ? <button type="button" disabled={isPending || Boolean(syncError) || pendingBidRecovery} onClick={() => run(() => managerCurrentLotAction(auctionId, historyLot.externalId, auction.version))} className="min-h-11 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40">Destacar na transmissão</button> : null}
          <span className="pb-3 text-xs text-muted-foreground">{snapshot.lots.filter((lot) => lot.status === "SOLD").length} vendido(s) · {snapshot.lots.length} lote(s)</span>
        </div>
        {historyLot ? <EngineLotRow key={historyLot.id} auctionId={auctionId} currency={auction.currency} lot={historyLot} isMarket={isMarket}
          canOperate={canOperate} canReopen={canReopen} ended={ended} defaultEnd={defaultEnd} canAdjustSale={capabilities.canManageStatus}
          onSelect={!isMarket && (capabilities.canViewBids || canOperate) ? () => { setSelectedLot(historyLot.externalId); setTool("bids"); document.getElementById("operation-tools")?.scrollIntoView({ behavior: "smooth", block: "start" }); } : undefined} selected
          isPending={isPending || pendingBidRecovery} run={run} /> : <p className="p-5 text-sm text-muted-foreground">Nenhum lote disponível. Cadastre e publique os lotes para começar.</p>}

      </section>
      {canBid && auction.mode !== "SHOPPING" ? (
        <FloorBidPanel
          auctionId={auctionId}
          snapshot={snapshot}
          selectedLot={historyLot}
          disabled={isPending || Boolean(syncError)}
          onResult={applyFloorBidResult}
          onRefresh={refresh}
          onRecoveryPendingChange={setPendingBidRecovery}
        />
      ) : auction.mode !== "SHOPPING" ? (
        <p className="rounded-xl border border-[#dfe8e2] bg-white px-4 py-3 text-sm text-slate-600">
          Seu perfil pode acompanhar a operação, mas não possui permissão para
          registrar lances assistidos.
        </p>
      ) : null}
      {activeTool ? <section id="operation-tools" className="scroll-mt-24 space-y-4">
        <nav aria-label="Ferramentas da operação" className="flex flex-wrap gap-2 border-b pb-3">
          {visibleTools.map((item) => <button type="button" key={item.value} aria-pressed={activeTool === item.value} onClick={() => setTool(item.value)} className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${activeTool === item.value ? "bg-secondary text-secondary-foreground" : "bg-muted text-muted-foreground"}`}>{item.label}</button>)}
        </nav>
        <div key={activeTool} className="management-panel-enter">
          {activeTool === "bids" ? <div className="space-y-4">{historyLot && capabilities.canViewBids ? <AuctionBidHistory key={`${historyLot.externalId}:${historyLot.startsAt ?? ""}`} auctionId={auctionId} lot={historyLot} canManage={canBid && !syncError && !pendingBidRecovery} onChanged={() => void refresh()} /> : null}{canOperate ? <AuctionPendingEligibilityBids auctionId={auctionId} canManageParticipants={canOperate && !pendingBidRecovery} /> : null}</div> : null}
          {activeTool === "participants" ? <AuctionParticipantsPanel auctionId={auctionId} lots={lots} capabilities={capabilities} isMarket={auction.mode === "SHOPPING"} /> : null}
          {activeTool === "broadcast" ? <div className="space-y-4">      {auction.mode === "LIVE" ? (
        <details className="rounded-2xl border border-[#dfe8e2] bg-white p-4 shadow-sm sm:p-5">
          <summary className="min-h-11 cursor-pointer font-semibold">Fonte da transmissão · {snapshot.stream?.status === "LIVE" ? "Ao vivo" : "Configurar"}</summary>
          <div className="mt-4 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Radio className="size-4 text-[#08734e]" aria-hidden="true" />
                <h3 className="font-semibold">Fonte da transmissão</h3>
              </div>
              <p className="mt-1 text-sm text-slate-600">
                Conecte a transmissão da Cloudflare WebRTC, do YouTube ou de
                outra fonte de vídeo. O público assiste ao sinal configurado aqui.
              </p>
              {streamProvider === CLOUDFLARE_WEBRTC_PROVIDER ? (
                <CloudflareStreamSetupPanel auctionId={auctionId} canManage={canOperate} onBusyChange={setStreamSetupPending}
                  onPrepared={async (input) => {
                    setStreamProvider(CLOUDFLARE_WEBRTC_PROVIDER);
                    setStreamUrl(input.playbackUrl);
                    setProviderStreamId(input.id);
                    streamDirty.current = false;
                    await refresh();
                  }} />
              ) : null}
              <div className="mt-4 grid gap-3 md:grid-cols-[12rem_minmax(0,1fr)_14rem]">
                <label className="text-xs font-semibold text-slate-700">
                  Serviço
                  <select
                    value={streamProvider}
                    onChange={(event) => {
                      streamDirty.current = true;
                      const next = event.target.value;
                      setStreamProvider(next);
                      setStreamUrl("");
                      setProviderStreamId("");
                    }}
                    disabled={!canOperate || isPending || streamSetupPending}
                    className="mt-1 h-10 w-full rounded-lg border border-[#dfe8e2] bg-white px-3 text-sm font-medium text-slate-900 outline-none focus-visible:ring-2 focus-visible:ring-[#f08a24]"
                  >
                    <option value={CLOUDFLARE_WEBRTC_PROVIDER}>Cloudflare WebRTC</option>
                    <option value="youtube">YouTube Live</option>
                    <option value="hls">HLS (.m3u8)</option>
                    <option value="direct">Stream direto</option>
                    <option value="custom">Outro serviço</option>
                    <option value="mock">Mock (somente ensaio)</option>
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  {streamProvider === CLOUDFLARE_WEBRTC_PROVIDER ? "URL de reprodução (WHEP)" : "URL pública da transmissão"}
                  <input
                    value={streamUrl}
                    onChange={(event) => { streamDirty.current = true; setStreamUrl(event.target.value); }}
                    disabled={!canOperate || isPending || streamSetupPending}
                    placeholder={
                      streamProvider === CLOUDFLARE_WEBRTC_PROVIDER
                        ? "https://customer-....cloudflarestream.com/.../webRTC/play"
                        : streamProvider === "youtube"
                        ? "https://www.youtube.com/live/..."
                        : "https://cdn.exemplo.com/live.m3u8"
                    }
                    className="mt-1 h-10 w-full rounded-lg border border-[#dfe8e2] bg-white px-3 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-[#f08a24]"
                    inputMode="url"
                    type="url"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-700">
                  ID no serviço
                  <input
                    value={providerStreamId}
                    onChange={(event) => { streamDirty.current = true; setProviderStreamId(event.target.value); }}
                    disabled={!canOperate || isPending || streamSetupPending}
                    placeholder="Opcional"
                    className="mt-1 h-10 w-full rounded-lg border border-[#dfe8e2] bg-white px-3 text-sm font-medium text-slate-900 outline-none placeholder:text-slate-400 focus-visible:ring-2 focus-visible:ring-[#f08a24]"
                  />
                </label>
              </div>
              <p className="mt-2 text-xs text-slate-500">
                {streamProvider === CLOUDFLARE_WEBRTC_PROVIDER
                  ? "Use a URL de reprodução terminada em /webRTC/play. O endereço do OBS termina em /webRTC/publish e não deve ser colocado neste campo."
                  : "Em produção, use HTTPS. Para YouTube, informe a URL da live; para outras plataformas, informe a URL de reprodução compatível."}
              </p>
            </div>
            <div className="flex shrink-0 flex-col gap-3 lg:min-w-44">
              <p className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700">
                <span
                  className={`size-2.5 rounded-full ${snapshot.stream?.status === "LIVE" ? "bg-emerald-500" : "bg-slate-300"}`}
                  aria-hidden="true"
                />
                {snapshot.stream?.status === "LIVE"
                  ? "Ao vivo"
                  : snapshot.stream?.status === "ENDED"
                    ? "Encerrado"
                    : "Aguardando"}
              </p>
              <p className="text-xs text-slate-500">
                {streamProviderLabel(streamProvider)}
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setStream("LIVE")}
                  disabled={
                    !canOperate ||
                    isPending || streamSetupPending
                  }
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-[#08734e] px-3 text-sm font-semibold text-white hover:bg-[#075b3e] disabled:opacity-50"
                >
                  <Play className="size-4" aria-hidden="true" />
                  {snapshot.stream?.status === "LIVE" ? "Atualizar transmissão" : "Colocar ao vivo"}
                </button>
                <button
                  type="button"
                  onClick={() => setStream("ENDED")}
                  disabled={
                    !canOperate ||
                    isPending || streamSetupPending ||
                    snapshot.stream?.status !== "LIVE"
                  }
                  className="inline-flex min-h-10 items-center justify-center gap-2 rounded-lg border border-[#dfe8e2] px-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  <Square className="size-4" aria-hidden="true" />
                  Encerrar sinal
                </button>
              </div>
            </div>
          </div>
        </details>
      ) : null}
<AuctionBroadcastPanel auctionId={auctionId} canManage={canOperate} /></div> : null}
          {activeTool === "communication" ? <AuctionCommunicationPanel auctionId={auctionId} canNotify /> : null}
        </div>
      </section> : null}
    </section>
  );
}

function CommandButton({
  label,
  icon,
  danger,
  disabled,
  onClick,
}: {
  label: string;
  icon: React.ReactNode;
  danger?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`inline-flex min-h-10 items-center gap-2 rounded-lg px-3 text-sm font-semibold text-white disabled:opacity-50 ${danger ? "bg-red-700 hover:bg-red-800" : "bg-[#0d3427] hover:bg-[#075b3e]"}`}
    >
      {icon}
      {label}
    </button>
  );
}
function EngineLotRow({
  auctionId,
  currency,
  lot,
  isMarket,
  canOperate,
  canReopen,
  ended,
  defaultEnd,
  canAdjustSale,
  onSelect,
  selected,
  isPending,
  run,
}: {
  auctionId: string;
  currency: string;
  lot: EngineLot;
  isMarket: boolean;
  canOperate: boolean;
  canReopen: boolean;
  ended: boolean;
  defaultEnd?: string;
  canAdjustSale: boolean;
  onSelect?: () => void;
  selected: boolean;
  isPending: boolean;
  run: (action: () => Promise<{ success: boolean; error?: string }>, confirmation?: string, successMessage?: string) => void;
}) {
  const recordedResult = ["SOLD", "UNSOLD"].includes(lot.status);
  const closedWithAvailableLot = ended && ["OPEN", "PAUSED", "QUEUED"].includes(lot.status);
  return (
    <article className={`p-4 transition-colors duration-200 sm:p-5 ${selected ? "bg-secondary/5" : ""}`}>
      <div className="grid gap-4 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)] lg:items-center">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-bold text-slate-500">
              LOTE {String(lot.lotNumber).padStart(2, "0")}
            </span>
            <span
              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${lot.status === "OPEN" ? "bg-[#e8f4ee] text-[#075b3e]" : lot.status === "SOLD" || lot.status === "UNSOLD" ? "bg-slate-100 text-slate-700" : "bg-amber-50 text-amber-800"}`}
            >
              {lotLabels[lot.status] ?? lot.status}
            </span>
          </div>
          <h4 className="mt-2 truncate font-bold">{lot.title}</h4>
          {!isMarket && lot.status === "OPEN" ? <p className="mt-1 text-xs text-slate-600">Próximo lance: {money(lot.nextBidCents, currency)}</p> : null}
          {!isMarket && lot.status === "OPEN" && lot.endsAt ? <p className="mt-1 text-xs text-slate-600">Encerra em {formatEngineBrtInstant(lot.endsAt)}</p> : null}
        </div>
        <div>
          <p className="text-xs text-slate-500">{lot.status === "SOLD" ? "Valor da venda" : isMarket ? "Preço fixo" : "Preço oficial"}</p>
          <p key={lot.currentPriceCents} className="management-value-change mt-1 text-lg font-bold tabular-nums">
            {money(lot.winningAmountCents ?? (isMarket ? lot.fixedPriceCents ?? lot.startingBidCents : lot.currentPriceCents), currency)}
          </p>
        </div>
        <div>
          <p className="text-xs text-slate-500">{isMarket ? "Comprador" : lot.status === "SOLD" ? "Arrematante" : "Liderança"}</p>
          <p className="mt-1 truncate font-semibold">
            {lot.winnerName || lot.currentBidderName || lot.currentBidderAlias || (isMarket ? "Sem compra" : "Sem lances")}
          </p>
        </div>
        <div className="flex flex-wrap gap-2 sm:col-span-3">
          {canReopen && (recordedResult || closedWithAvailableLot) ? <AuctionDeadlineDialog
            label="Retornar lote" title={`Retornar o lote ${lot.lotNumber}?`} confirmation="Confirmar retorno"
            description={isMarket ? "O lote voltará à venda pelo preço fixo. Compras anteriores ficam no histórico." : "O lote voltará ao valor inicial. Lances anteriores ficam registrados como anulados, e arremates anteriores ficam no histórico."}
            needsDate={ended} defaultEnd={defaultEnd} disabled={!canOperate || isPending} version={lot.version}
            onConfirm={(version, endsAt) => run(() => managerLotCommandAction(auctionId, lot.externalId, "reopen", version, { endsAt }), undefined, isMarket ? "Lote disponível para compra novamente." : "Lote aberto para novos lances.")}
          /> : null}
          {canAdjustSale && (recordedResult || closedWithAvailableLot) ? <ReplaceAuctionSaleDialog lot={lot} disabled={!canOperate || isPending}
            onConfirm={(version, input) => run(() => managerLotCommandAction(auctionId, lot.externalId, "replace-sale", version, input), undefined, "Venda registrada no resultado do lote.")}
          /> : null}
          {onSelect ? <button type="button" onClick={onSelect} className="min-h-11 rounded-lg border px-3 text-xs font-semibold">Ver lances</button> : null}
          {!isMarket ? <button type="button" disabled={!canOperate || isPending || ["SOLD", "UNSOLD", "CANCELLED"].includes(lot.status)} onClick={() => run(() => managerLotCommandAction(auctionId, lot.externalId, "announce", lot.version))} className="min-h-11 rounded-lg border px-3 text-xs font-semibold disabled:opacity-40">Anunciar lote</button> : null}
          <button type="button" disabled={!canOperate || isPending || !["DRAFT", "QUEUED", "OPEN", "PAUSED"].includes(lot.status)} onClick={() => run(() => managerLotCommandAction(auctionId, lot.externalId, "withdraw", lot.version), `Retirar o lote ${lot.lotNumber} deste leilão?`)} className="min-h-11 rounded-lg border px-3 text-xs font-semibold text-red-700 disabled:opacity-40">Retirar lote</button>
          <button
            type="button"
            onClick={() =>
              run(() =>
                managerLotCommandAction(
                  auctionId,
                  lot.externalId,
                  "open",
                  lot.version,
                ),
              )
            }
            disabled={
              !canOperate || isPending || !lotActionAllowed(lot.status, "open")
            }
            className="inline-flex min-h-9 items-center rounded-lg border border-[#dfe8e2] px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Abrir
          </button>
          <button
            type="button"
            onClick={() =>
              run(() =>
                managerLotCommandAction(
                  auctionId,
                  lot.externalId,
                  "pause",
                  lot.version,
                ),
              )
            }
            disabled={
              !canOperate || isPending || !lotActionAllowed(lot.status, "pause")
            }
            className="inline-flex min-h-9 items-center rounded-lg border border-[#dfe8e2] px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
          >
            Pausar
          </button>
          <button
            type="button"
            onClick={() =>
              run(() =>
                managerLotCommandAction(
                  auctionId,
                  lot.externalId,
                  "resume",
                  lot.version,
                ),
              )
            }
            disabled={
              !canOperate ||
              isPending ||
              !lotActionAllowed(lot.status, "resume")
            }
            className="inline-flex min-h-9 items-center rounded-lg bg-[#e8f4ee] px-3 text-xs font-semibold text-[#075b3e] hover:bg-[#d5ecdf] disabled:opacity-40"
          >
            Retomar
          </button>
          <button
            type="button"
            onClick={() =>
              run(() =>
                managerLotCommandAction(
                  auctionId,
                  lot.externalId,
                  "sell",
                  lot.version,
                ),
                lot.currentPriceCents && !isMarket ? `Encerrar o lote ${lot.lotNumber} por ${money(lot.currentPriceCents, currency)}?` : `Encerrar o lote ${lot.lotNumber} sem venda?`,
              )
            }
            disabled={
              !canOperate || isPending || !lotActionAllowed(lot.status, "sell")
            }
            className="inline-flex min-h-9 items-center rounded-lg bg-red-700 px-3 text-xs font-semibold text-white hover:bg-red-800 disabled:opacity-40"
          >
            {lot.currentPriceCents && !isMarket ? "Vender" : "Encerrar sem venda"}
          </button>
        </div>
      </div>
    </article>
  );
}

type FloorBidAttempt = {
  idempotencyKey: string;
  lotExternalId: string;
  lotNumber: number;
  lotTitle: string;
  input: {
    participantId: string;
    amountCents: string;
    origin: "FLOOR" | "PHONE";
    acquisitionSource: AcquisitionSource;
    expectedVersion: string;
  };
};
type FloorBidFeedback = {
  lotExternalId: string;
  kind: "accepted" | "pending" | "error" | "unconfirmed";
  title: string;
  detail: string;
};

function FloorBidPanel({
  auctionId,
  snapshot,
  selectedLot,
  disabled,
  onResult,
  onRefresh,
  onRecoveryPendingChange,
}: {
  auctionId: string;
  snapshot: EngineAuctionSnapshot;
  selectedLot?: EngineLot;
  disabled: boolean;
  onResult: (lotExternalId: string, result: EngineBidResult) => void;
  onRefresh: () => Promise<EngineAuctionSnapshot | null>;
  onRecoveryPendingChange: (pending: boolean) => void;
}) {
  const [query, setQuery] = useState("");
  const [participants, setParticipants] = useState<AuctionParticipantSearchResult[]>([]);
  const [selected, setSelected] = useState<AuctionParticipantSearchResult | null>(null);
  const [searchState, setSearchState] = useState<"idle" | "loading" | "results" | "empty" | "error">("idle");
  const [searchError, setSearchError] = useState("");
  const [activeParticipantIndex, setActiveParticipantIndex] = useState(-1);
  const [bidValueDraft, setBidValueDraft] = useState<FloorBidValueDraft | null>(null);
  const [origin, setOrigin] = useState<"FLOOR" | "PHONE">("FLOOR");
  const [acquisitionSource, setAcquisitionSource] = useState<AcquisitionSource>("UNKNOWN");
  const [feedback, setFeedback] = useState<FloorBidFeedback | null>(null);
  const [unknownAttempt, setUnknownAttempt] = useState<FloorBidAttempt | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickDocument, setQuickDocument] = useState("");
  const [quickPhone, setQuickPhone] = useState("");
  const [quickWhatsappOptIn, setQuickWhatsappOptIn] = useState(false);
  const [quickNotice, setQuickNotice] = useState<{ type: "error" | "success"; message: string } | null>(null);
  const [pending, startTransition] = useTransition();
  const searchVersion = useRef(0);
  const submissionInFlight = useRef(false);
  const quickBidOptions = selectedLot ? getEngineQuickBidOptions(selectedLot) : [];
  const currentIncrementCents = selectedLot
    ? selectedLot.currentIncrementCents ?? selectedLot.incrementCents
    : null;
  const amountCents = getFloorBidAmount(selectedLot, bidValueDraft);
  const formLocked = disabled || pending || Boolean(unknownAttempt);
  const dropdownOpen = !selected && query.trim().length >= 2 && searchState !== "idle";

  useEffect(() => {
    const term = query.trim();
    if (selected || term.length < 2) return;
    const version = ++searchVersion.current;
    const timeout = window.setTimeout(async () => {
      const result = await searchAuctionParticipantsAction(term);
      if (searchVersion.current !== version) return;
      if (!result.success) {
        setParticipants([]);
        setSearchError(result.error || "Não foi possível pesquisar participantes. Tente novamente enquanto digita.");
        setSearchState("error");
        return;
      }
      const matches = result.data ?? [];
      setParticipants(matches);
      setSearchError("");
      setActiveParticipantIndex(-1);
      setSearchState(matches.length ? "results" : "empty");
    }, 250);
    return () => {
      window.clearTimeout(timeout);
      searchVersion.current += 1;
    };
  }, [query, selected]);

  function chooseParticipant(participant: AuctionParticipantSearchResult) {
    setSelected(participant);
    setBidValueDraft(null);
    setQuery(participant.displayName.trim());
    setParticipants([]);
    setSearchState("idle");
    setSearchError("");
    setActiveParticipantIndex(-1);
    setFeedback(null);
    void onRefresh();
  }

  function createQuickParticipant() {
    setQuickNotice(null);
    startTransition(async () => {
      const result = await createQuickParticipantAction({
        name: quickName,
        document: quickDocument,
        phone: quickPhone,
        whatsappOptIn: quickWhatsappOptIn,
      });
      if (!result.success || !result.data) {
        setQuickNotice({ type: "error", message: result.error || "Não foi possível cadastrar o participante rápido." });
        return;
      }
      const displayName = result.data.displayName?.trim() || quickName.trim();
      chooseParticipant({ ...result.data, displayName });
      setQuickName("");
      setQuickDocument("");
      setQuickPhone("");
      setQuickWhatsappOptIn(false);
      setQuickOpen(false);
      setQuickNotice({
        type: "success",
        message: result.data.participantType === "QUICK"
          ? "Cadastro rápido criado e selecionado."
          : "Usuário cadastrado selecionado.",
      });
    });
  }

  async function sendAttempt(attempt: FloorBidAttempt) {
    const result = await managerFloorBidAction(
      auctionId,
      attempt.lotExternalId,
      attempt.input,
      attempt.idempotencyKey,
    );
    if (!result.success) {
      if (result.outcomeUnknown) {
        setUnknownAttempt(attempt);
        onRecoveryPendingChange(true);
        setFeedback({
          lotExternalId: attempt.lotExternalId,
          kind: "unconfirmed",
          title: "Resultado do lance ainda não confirmado",
          detail: "Lote " + attempt.lotNumber + " — " + attempt.lotTitle + ". " +
            (result.error ? result.error + " " : "") +
            "O comando pode ter sido processado. Reenvie esta mesma tentativa para consultar a resposta; a mesma chave impede registrar o lance duas vezes.",
        });
        return;
      }
      setUnknownAttempt(null);
      onRecoveryPendingChange(false);
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "error",
        title: "Lance não aceito",
        detail: (result.error || "O motor recusou o lance.") +
          " Confira o próximo valor indicado e tente novamente.",
      });
      void onRefresh();
      return;
    }

    if (
      !result.data ||
      !["ACCEPTED", "PENDING_ELIGIBILITY", "PENDING_APPROVAL", "REJECTED"].includes(result.data.status) ||
      !/^\d+$/.test(result.data.nextBidCents) ||
      typeof result.data.version !== "string" ||
      typeof result.data.lotSequence !== "string" ||
      !(result.data.currentPriceCents === null || typeof result.data.currentPriceCents === "string") ||
      !(result.data.currentBidderAlias === null || typeof result.data.currentBidderAlias === "string") ||
      !(result.data.endsAt === null || typeof result.data.endsAt === "string")
    ) {
      setUnknownAttempt(attempt);
      onRecoveryPendingChange(true);
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "unconfirmed",
        title: "Resultado do lance ainda não confirmado",
        detail: "O motor respondeu sem os dados do lance. Reenvie esta mesma tentativa para consultar a resposta sem duplicar o comando.",
      });
      return;
    }

    setUnknownAttempt(null);
    onRecoveryPendingChange(false);
    setBidValueDraft(null);
    onResult(attempt.lotExternalId, result.data);

    if (result.data.status === "ACCEPTED") {
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "accepted",
        title: "Lance aceito pelo motor",
        detail: "Preço oficial: " + money(result.data.currentPriceCents, snapshot.auction.currency) +
          " · Próximo lance: " + money(result.data.nextBidCents, snapshot.auction.currency) + ".",
      });
    } else if (result.data.status === "PENDING_ELIGIBILITY") {
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "pending",
        title: "Lance pendente de validação",
        detail: "A habilitação do participante ainda precisa ser confirmada. Este valor não altera o preço oficial enquanto estiver pendente.",
      });
    } else if (result.data.status === "PENDING_APPROVAL") {
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "pending",
        title: "Lance aguardando análise",
        detail: "O lance foi recebido e aguarda aprovação. Este valor ainda não altera o preço oficial.",
      });
    } else {
      setFeedback({
        lotExternalId: attempt.lotExternalId,
        kind: "error",
        title: "Lance não aceito",
        detail: "O motor recusou o lance. Próximo valor indicado: " +
          money(result.data.nextBidCents, snapshot.auction.currency) +
          ". Ajuste o valor antes de tentar novamente.",
      });
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submissionInFlight.current || unknownAttempt) return;
    const lot = selectedLot;
    if (disabled || !lot || lot.status !== "OPEN" || !selected) {
      setFeedback({
        lotExternalId: lot?.externalId ?? "",
        kind: "error",
        title: "Não foi possível registrar o lance",
        detail: !selected ? "Escolha um participante para continuar." :
          !lot ? "Selecione um lote na tela de operações." :
          "O lote selecionado não está aberto para receber lances.",
      });
      return;
    }
    setFeedback(null);
    submissionInFlight.current = true;
    startTransition(async () => {
      try {
        const latest = await onRefresh();
        const latestLot = latest?.lots.find((item) => item.externalId === lot.externalId);
        if (!latest || !latestLot || latestLot.status !== "OPEN") {
          setFeedback({
            lotExternalId: lot.externalId,
            kind: "error",
            title: "Não foi possível registrar o lance",
            detail: !latest ? "Não foi possível atualizar o valor do lance. Atualize o estado e tente novamente." : "O lote selecionado não está aberto para receber lances.",
          });
          return;
        }
        const attempt: FloorBidAttempt = {
          idempotencyKey: globalThis.crypto.randomUUID(),
          lotExternalId: latestLot.externalId,
          lotNumber: latestLot.lotNumber,
          lotTitle: latestLot.title,
          input: {
            participantId: selected.id,
            amountCents: getFloorBidAmount(latestLot, bidValueDraft),
            origin,
            acquisitionSource,
            expectedVersion: latestLot.version,
          },
        };
        await sendAttempt(attempt);
      } finally {
        submissionInFlight.current = false;
      }
    });
  }

  function retryUnconfirmedAttempt() {
    if (!unknownAttempt || submissionInFlight.current) return;
    submissionInFlight.current = true;
    startTransition(async () => {
      try {
        await sendAttempt(unknownAttempt);
      } finally {
        submissionInFlight.current = false;
      }
    });
  }

  const visibleFeedback = feedback?.lotExternalId === selectedLot?.externalId ? feedback : null;
  const feedbackClass = visibleFeedback?.kind === "accepted"
    ? "border-emerald-200 bg-[#e8f4ee] text-[#075b3e]"
    : visibleFeedback?.kind === "pending"
      ? "border-amber-200 bg-amber-50 text-amber-900"
      : visibleFeedback?.kind === "unconfirmed"
        ? "border-orange-200 bg-orange-50 text-orange-900"
        : "border-red-200 bg-red-50 text-red-800";

  return (
    <section className="rounded-2xl border border-[#dfe8e2] bg-white p-4 shadow-sm sm:p-5">
      <div className="flex items-center gap-2">
        <Gavel className="size-5 text-[#08734e]" aria-hidden="true" />
        <div>
          <h3 className="font-semibold">Lance de piso ou telefone</h3>
          <p className="mt-1 text-xs text-slate-500">
            Selecione o participante e confira o valor antes de registrar o lance.
          </p>
        </div>
      </div>
      <form
        onSubmit={submit}
        className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3 lg:items-end"
      >
        <div className="rounded-lg border border-[#dfe8e2] bg-[#f3f9f5] p-3 md:col-span-2 xl:col-span-3">
          {selectedLot ? (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-slate-900">
                  Lote {selectedLot.lotNumber} — {selectedLot.title}
                </p>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">
                  {lotLabels[selectedLot.status] ?? selectedLot.status}
                </span>
              </div>
              <p key={`${selectedLot.id}:${selectedLot.currentPriceCents}`} className="pr-bid-change mt-1 text-xs text-slate-600">
                Preço oficial: {money(selectedLot.currentPriceCents, snapshot.auction.currency)}
                {" · "}Próximo lance sugerido: {money(selectedLot.nextBidCents, snapshot.auction.currency)}
              </p>
              {selectedLot.status !== "OPEN" ? (
                <p className="mt-2 text-xs font-medium text-amber-900">
                  Este lote não está aberto para receber lances.
                </p>
              ) : null}
            </>
          ) : (
            <p className="text-sm text-slate-600">Selecione um lote aberto no controle dos lotes.</p>
          )}
        </div>

        <Field label="Participante" id="floor-participant">
          <div className="relative">
            <input
              id="floor-participant"
              role="combobox"
              aria-autocomplete="list"
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              aria-controls={searchState === "results" ? "floor-participant-options" : undefined}
              aria-activedescendant={
                searchState === "results" && activeParticipantIndex >= 0
                  ? "floor-participant-option-" + activeParticipantIndex
                  : undefined
              }
              aria-busy={searchState === "loading"}
              value={selected?.displayName ?? query}
              onChange={(event) => {
                const value = event.target.value;
                setSelected(null);
                setQuery(value);
                setParticipants([]);
                setSearchError("");
                setActiveParticipantIndex(-1);
                setSearchState(value.trim().length >= 2 ? "loading" : "idle");
                setFeedback(null);
              }}
              onKeyDown={(event) => {
                if (searchState !== "results" || participants.length === 0) return;
                if (event.key === "ArrowDown") {
                  event.preventDefault();
                  setActiveParticipantIndex((current) =>
                    current < 0 ? 0 : Math.min(current + 1, participants.length - 1),
                  );
                } else if (event.key === "ArrowUp") {
                  event.preventDefault();
                  setActiveParticipantIndex((current) =>
                    current <= 0 ? participants.length - 1 : current - 1,
                  );
                } else if (event.key === "Enter" && activeParticipantIndex >= 0) {
                  event.preventDefault();
                  chooseParticipant(participants[activeParticipantIndex]);
                } else if (event.key === "Escape") {
                  setParticipants([]);
                  setSearchState("idle");
                  setActiveParticipantIndex(-1);
                }
              }}
              placeholder="Nome, e-mail ou documento"
              autoComplete="off"
              disabled={formLocked}
              className="admin-field"
            />
            {dropdownOpen ? (
              <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-lg border border-[#dfe8e2] bg-white shadow-lg">
                {searchState === "loading" ? (
                  <p role="status" className="px-3 py-3 text-xs font-medium text-slate-600">
                    Pesquisando participantes…
                  </p>
                ) : null}
                {searchState === "empty" ? (
                  <p role="status" className="px-3 py-3 text-xs text-slate-600">
                    Nenhum participante encontrado.
                  </p>
                ) : null}
                {searchState === "error" ? (
                  <p role="status" className="px-3 py-3 text-xs text-red-700">
                    {searchError}
                  </p>
                ) : null}
                {searchState === "results" ? (
                  <div
                    id="floor-participant-options"
                    role="listbox"
                    aria-label="Resultados da busca de participantes"
                    className="max-h-64 overflow-y-auto py-1"
                  >
                    {participants.map((participant, index) => {
                      const description = participant.participantType === "QUICK"
                        ? "Cadastro rápido · " + (participant.maskedDocument || "documento não informado")
                        : participant.email || "Usuário cadastrado";
                      return (
                        <div
                          id={"floor-participant-option-" + index}
                          key={participant.id}
                          role="option"
                          aria-selected={activeParticipantIndex === index}
                          onPointerDown={(event) => event.preventDefault()}
                          onClick={() => chooseParticipant(participant)}
                          className={
                            "cursor-pointer px-3 py-2.5 text-xs hover:bg-[#f3f9f5] " +
                            (activeParticipantIndex === index ? "bg-[#f3f9f5]" : "")
                          }
                        >
                          <span className="block font-semibold text-slate-900">{participant.displayName}</span>
                          <span className="mt-0.5 block text-slate-500">{description}</span>
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
          {selected ? (
            <p className="mt-2 text-xs font-medium text-[#075b3e]" role="status">
              Participante selecionado: {selected.displayName}
            </p>
          ) : null}
          {quickNotice && (!quickOpen || quickNotice.type === "success") ? (
            <p
              role={quickNotice.type === "error" ? "alert" : "status"}
              className={"mt-2 text-xs " + (quickNotice.type === "error" ? "text-red-700" : "text-[#075b3e]")}
            >
              {quickNotice.message}
            </p>
          ) : null}
          <Dialog
            open={quickOpen}
            onOpenChange={(open) => {
              setQuickOpen(open);
              if (open) setQuickNotice(null);
            }}
          >
            <DialogTrigger asChild>
              <button
                type="button"
                disabled={formLocked}
                className="mt-2 inline-flex min-h-10 items-center rounded-lg border border-dashed border-[#08734e]/50 px-3 text-xs font-semibold text-[#075b3e] hover:bg-[#e8f4ee] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f08a24] disabled:opacity-50"
              >
                Cadastrar participante rápido
              </button>
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Cadastrar participante rápido</DialogTitle>
                <DialogDescription>
                  O cadastro não cria uma conta. O telefone é opcional; autorize mensagens somente com o consentimento do participante.
                </DialogDescription>
              </DialogHeader>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  createQuickParticipant();
                }}
                className="space-y-4"
              >
                <label className="block text-sm font-medium text-slate-700" htmlFor="quick-participant-name">
                  Nome
                  <input
                    id="quick-participant-name"
                    value={quickName}
                    onChange={(event) => setQuickName(event.target.value)}
                    minLength={2}
                    maxLength={120}
                    autoComplete="name"
                    required
                    disabled={formLocked}
                    className="admin-field mt-1"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700" htmlFor="quick-participant-document">
                  CPF ou CNPJ
                  <input
                    id="quick-participant-document"
                    value={quickDocument}
                    onChange={(event) => setQuickDocument(event.target.value)}
                    inputMode="numeric"
                    minLength={11}
                    maxLength={18}
                    autoComplete="off"
                    required
                    disabled={formLocked}
                    className="admin-field mt-1"
                  />
                </label>
                <label className="block text-sm font-medium text-slate-700" htmlFor="quick-participant-phone">
                  WhatsApp (opcional)
                  <input
                    id="quick-participant-phone"
                    value={quickPhone}
                    onChange={(event) => setQuickPhone(event.target.value)}
                    inputMode="tel"
                    maxLength={30}
                    autoComplete="tel"
                    placeholder="(11) 99999-9999"
                    disabled={formLocked}
                    className="admin-field mt-1"
                  />
                </label>
                <label className="flex items-start gap-2 text-sm leading-5 text-slate-700">
                  <input
                    id="quick-participant-whatsapp-opt-in"
                    type="checkbox"
                    className="mt-1"
                    checked={quickWhatsappOptIn}
                    onChange={(event) => setQuickWhatsappOptIn(event.target.checked)}
                    disabled={formLocked || !quickPhone.trim()}
                  />
                  <span>O participante autorizou receber mensagens deste leilão pelo WhatsApp.</span>
                </label>
                {quickNotice?.type === "error" ? (
                  <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
                    {quickNotice.message}
                  </p>
                ) : null}
                <DialogFooter>
                  <DialogClose asChild>
                    <button
                      type="button"
                      disabled={pending}
                      className="inline-flex min-h-11 items-center justify-center rounded-lg border border-[#dfe8e2] px-4 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                    >
                      Cancelar
                    </button>
                  </DialogClose>
                  <button
                    type="submit"
                    disabled={formLocked || quickName.trim().length < 2 || ![11, 14].includes(quickDocument.replace(/\D/g, "").length)}
                    className="inline-flex min-h-11 items-center justify-center rounded-lg bg-[#08734e] px-4 text-sm font-semibold text-white hover:bg-[#075b3e] disabled:opacity-50"
                  >
                    {pending ? "Salvando…" : "Criar e selecionar"}
                  </button>
                </DialogFooter>
              </form>
            </DialogContent>
          </Dialog>
        </Field>

        <Field label="Valor do próximo lance" id="floor-amount">
          <select
            id="floor-amount"
            value={amountCents}
            onChange={(event) => {
              if (selectedLot && currentIncrementCents !== null) {
                setBidValueDraft({
                  lotExternalId: selectedLot.externalId,
                  nextBidCents: selectedLot.nextBidCents,
                  incrementCents: currentIncrementCents,
                  value: event.target.value,
                });
              }
              setFeedback(null);
            }}
            aria-describedby="floor-amount-hint"
            disabled={formLocked || !selectedLot || selectedLot.status !== "OPEN"}
            className="admin-field"
          >
            {quickBidOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {money(option.value, snapshot.auction.currency)}
              </option>
            ))}
          </select>
          <p id="floor-amount-hint" className="mt-1 text-xs font-normal text-slate-500">
            Valores calculados pelo incremento vigente do motor. A primeira opção é o próximo lance mínimo.
          </p>
        </Field>
        <Field label="Origem" id="floor-origin">
          <select
            id="floor-origin"
            value={origin}
            onChange={(event) => setOrigin(event.target.value as "FLOOR" | "PHONE")}
            disabled={formLocked}
            className="admin-field"
          >
            <option value="FLOOR">Piso</option>
            <option value="PHONE">Telefone</option>
          </select>
        </Field>
        <Field label="Origem do participante" id="acquisition-source">
          <select
            id="acquisition-source"
            value={acquisitionSource}
            onChange={(event) => setAcquisitionSource(event.target.value as AcquisitionSource)}
            disabled={formLocked}
            className="admin-field"
          >
            {acquisitionSourceOptions.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </Field>
        <button
          type="submit"
          disabled={formLocked || !selected || selectedLot?.status !== "OPEN" || !amountCents}
          className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#08734e] px-4 text-sm font-semibold text-white hover:bg-[#075b3e] disabled:opacity-50"
        >
          {pending ? "Enviando…" : "Registrar lance"}
        </button>
      </form>

      <div
        aria-live={visibleFeedback?.kind === "error" || visibleFeedback?.kind === "unconfirmed" ? "assertive" : "polite"}
        aria-atomic="true"
      >
        {visibleFeedback ? (
          <div
            role={visibleFeedback.kind === "error" || visibleFeedback.kind === "unconfirmed" ? "alert" : "status"}
            className={"mt-4 flex items-start gap-3 rounded-lg border px-4 py-3 text-sm " + feedbackClass}
          >
            {visibleFeedback.kind === "accepted" ? (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : visibleFeedback.kind === "pending" ? (
              <Clock3 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : visibleFeedback.kind === "unconfirmed" ? (
              <RefreshCw className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            ) : (
              <Gavel className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            )}
            <div className="min-w-0">
              <p className="font-semibold">{visibleFeedback.title}</p>
              <p className="mt-1 leading-5">{visibleFeedback.detail}</p>
              {visibleFeedback.kind === "unconfirmed" ? (
                <button
                  type="button"
                  onClick={retryUnconfirmedAttempt}
                  disabled={pending}
                  className="mt-3 inline-flex min-h-10 items-center rounded-lg bg-orange-900 px-3 text-xs font-semibold text-white hover:bg-orange-800 disabled:opacity-50"
                >
                  {pending ? "Confirmando…" : "Confirmar resultado do mesmo lance"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}function Field({
  label,
  id,
  children,
}: {
  label: string;
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="text-xs font-semibold text-slate-700">
      <label htmlFor={id}>{label}</label>
      {children}
    </div>
  );
}
