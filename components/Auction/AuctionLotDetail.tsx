import {
	ChevronLeft,
	ChevronRight,
	FileText,
} from "lucide-react";
import Link from "next/link";
import { AuctionLotBidPanel } from "@/components/Auction/AuctionLotBidPanel";
import { AuctionLotInformationSections } from "@/components/Auction/AuctionLotInformationSections";
import { AuctionLotMediaGallery } from "@/components/Auction/AuctionLotMediaGallery";
import type { EngineAuctionSnapshot } from "@/lib/auctions/engine-types";
import type { Auction, AuctionLot } from "@/lib/auctions/types";
import { formatCents } from "@/lib/auctions/admin-utils";
import { isPreBidOpen } from "@/lib/auctions/bid-window";
import { getAuctionEnquiryUrl } from "@/lib/auction-enquiries";
import { lotPath } from "@/lib/seo";

interface AuctionLotDetailProps {
	auction: Auction;
	lot: AuctionLot;
	previousLot?: AuctionLot;
	nextLot?: AuctionLot;
	engineSnapshot?: EngineAuctionSnapshot;
	previewPath?: string;
}

function getLotStatusLabel(status: string, mode?: Auction["mode"], live = false, preBid = false) {
	if (status === "SOLD") return "VENDIDO";
	if (status === "OPEN" && preBid) return "PRÉ-LEILÃO";
	if (status === "OPEN" && mode === "LIVE" && live) return "AO VIVO";
	return {
		OPEN: "ABERTO",
		PAUSED: "PAUSADO",
		CLOSING: "ENCERRANDO",
		SOLD: "VENDIDO",
		UNSOLD: "NÃO VENDIDO",
		CLOSED: "ENCERRADO",
		CANCELLED: "CANCELADO",
	}[status] ?? "AGUARDANDO ABERTURA";
}

export function AuctionLotDetail({
	auction,
	lot,
	previousLot,
	nextLot,
	engineSnapshot,
	previewPath,
}: AuctionLotDetailProps) {
	const auctionHref = previewPath ?? `/leiloes/${auction.slug}`;
	const previousLotHref = previousLot && `${auctionHref}/lotes/${encodeURIComponent(previousLot.slug)}`;
	const nextLotHref = nextLot && `${auctionHref}/lotes/${encodeURIComponent(nextLot.slug)}`;
	const engineLot = engineSnapshot?.lots.find(
		(item) => item.externalId === lot.id || item.externalId === lot.slug || item.id === lot.id,
	);
	const displayedLotStatus = engineLot?.status ?? lot.status;
	const isShopping = auction.mode === "SHOPPING";
	const purchaseContact = isShopping && !previewPath ? {
		signupHref: `/cadastro?intent=comprar&returnTo=${encodeURIComponent(lotPath(auction.slug, lot.slug))}`,
		whatsappHref: getAuctionEnquiryUrl(`Olá! Tenho interesse em comprar o lote ${String(lot.number).padStart(2, "0")} - ${lot.title}, do leilão ${auction.title}.`),
	} : undefined;
	const isLive = engineSnapshot?.auction.status === "RUNNING";
	const isPreBid = engineSnapshot ? isPreBidOpen(engineSnapshot.auction, Date.parse(engineSnapshot.serverTime)) : false;

	return (
		<div className="bg-muted/40 py-6 sm:py-10">
			<div className="container mx-auto max-w-[1240px] px-4 lg:px-6">
				<nav
					aria-label="Navegação estrutural"
					className="mb-5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground"
				>
					{!previewPath ? <>
					<Link href="/" className="inline-flex min-h-11 items-center hover:text-secondary">
						Início
					</Link>
					<ChevronRight className="size-4" />
					<Link href="/leiloes" className="inline-flex min-h-11 items-center hover:text-secondary">
						Leilões
					</Link>
					<ChevronRight className="size-4" />
					</> : null}
					<Link
						href={auctionHref}
						className="inline-flex min-h-11 items-center hover:text-secondary"
					>
						{auction.title}
					</Link>
					<ChevronRight className="size-4" />
					<span className="font-medium text-foreground">{lot.title}</span>
				</nav>

				<div className="mb-4 flex items-center justify-between border-y py-1 text-xs sm:text-sm font-medium">
					<div className="flex w-full items-center justify-between gap-2 text-muted-foreground">
						{previousLotHref ? (
							<Link href={previousLotHref} className="inline-flex min-h-11 items-center hover:text-secondary">
								<ChevronLeft className="mr-1 inline size-4" /> Lote anterior
							</Link>
						) : (
							<span className="opacity-50"><ChevronLeft className="mr-1 inline size-4" /> Lote anterior</span>
						)}
						<span className="text-foreground">
							LOTE {String(lot.number).padStart(2, "0")}
						</span>
						{nextLotHref ? (
							<Link href={nextLotHref} className="inline-flex min-h-11 items-center hover:text-secondary">
								Próximo lote <ChevronRight className="inline size-4" />
							</Link>
						) : (
							<span className="opacity-50">Próximo lote</span>
						)}
					</div>
				</div>

				<div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_441px] lg:items-start">
					<div className="min-w-0 lg:col-start-1"><AuctionLotMediaGallery key={lot.id} lot={lot} /></div>

					<aside className="overflow-hidden rounded-lg border bg-card shadow-xs lg:col-start-2 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-28">
						<div className="flex items-center justify-center bg-secondary px-4 py-3 text-sm font-bold uppercase tracking-wide text-secondary-foreground">
							<span>LOTE {String(lot.number).padStart(2, "0")} - {getLotStatusLabel(displayedLotStatus, auction.mode, isLive, isPreBid)}</span>
						</div>
						<div className="space-y-5 p-4 sm:p-6">
							<h1 className="text-2xl font-bold leading-[1.2]">{lot.title}</h1>

							{previewPath ? (
								<p className="rounded-lg bg-muted px-3 py-3 font-semibold">
									{isShopping ? "Preço fixo" : "Lance inicial"}: {formatCents(lot.startingBidCents)}
								</p>
							) : engineSnapshot && engineLot ? (
								<AuctionLotBidPanel
									key={lot.id}
									initialSnapshot={engineSnapshot}
									lotExternalId={engineLot.externalId}
									catalogClosesAt={lot.closesAt}
									purchaseContact={purchaseContact}
								/>
							) : (
								<div className="rounded-lg border border-dashed bg-muted/40 px-3 py-3 text-sm text-muted-foreground">
									{isShopping ? "A compra estará disponível assim que este lote for publicado no motor." : "Os lances estarão disponíveis assim que este lote for publicado no motor."}
								</div>
							)}

							<div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs sm:text-sm font-medium text-muted-foreground">
								{previousLotHref ? (
									<Link
										href={previousLotHref}
										className="inline-flex min-h-11 items-center hover:text-secondary"
									>
										<ChevronLeft className="size-4" /> Lote anterior
									</Link>
								) : (
									<span className="inline-flex items-center opacity-50">
										<ChevronLeft className="size-4" /> Lote anterior
									</span>
								)}
								<span className="shrink-0">
									LOTE {String(lot.number).padStart(2, "0")}
								</span>
								{nextLotHref ? (
									<Link
										href={nextLotHref}
										className="inline-flex min-h-11 items-center hover:text-secondary"
									>
										Próximo lote <ChevronRight className="size-4" />
									</Link>
								) : (
									<span className="inline-flex items-center opacity-50">
										Próximo lote <ChevronRight className="size-4" />
									</span>
								)}
							</div>
						</div>
					</aside>
					<div className="min-w-0 space-y-5 lg:col-start-1">

						{lot.details.length > 0 ? (
							<section className="rounded-xl bg-card p-5 shadow-xs sm:p-6">
								<h2 className="text-xl font-bold">
									Informações do{" "}
									{lot.category === "MACHINE" ? "equipamento" : "animal"}
								</h2>
								<dl className="mt-5 grid gap-x-8 gap-y-5 sm:grid-cols-2">
									{lot.details.map((detail) => (
										<div key={`${detail.label}-${detail.value}`}>
											<dt className="text-xs font-medium uppercase text-muted-foreground">
												{detail.label}
											</dt>
											<dd className="mt-1 font-semibold text-foreground">
												{detail.value}
											</dd>
										</div>
									))}
								</dl>
							</section>
						) : null}

						{lot.documentText ? (
							<section className="rounded-lg border bg-card p-5 sm:p-6">
								<h2 className="flex items-center gap-2 text-xl font-bold">
									<FileText className="size-5 text-secondary" />
									Documento do lote
								</h2>
								<p className="mt-4 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">
									{lot.documentText}
								</p>
							</section>
						) : null}

						<AuctionLotInformationSections auction={auction} lot={lot} />
					</div>

				</div>

				{!previewPath && !engineSnapshot ? <section className="mt-7 rounded-2xl border border-dashed bg-card p-6"><p className="font-semibold">{isShopping ? "Acompanhamento da compra" : "Acompanhamento de lances"}</p><p className="mt-1 text-sm leading-6 text-muted-foreground">Este lote ainda não está publicado no motor de leilões. Assim que a publicação for concluída, os valores e {isShopping ? "a compra" : "o formulário de lances"} aparecerão nesta página.</p></section> : null}
			</div>
		</div>
	);
}
