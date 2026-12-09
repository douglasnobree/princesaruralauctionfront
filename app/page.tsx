import { AuctionResponsiveBanner } from "@/components/Auction/AuctionResponsiveBanner";
import type { Metadata } from "next";
import { AuctionCard } from "@/components/Auction/AuctionCard";
import { AuctionEndedDialog } from "@/components/Auction/AuctionEndedDialog";
import { AuctionEmptyState } from "@/components/Auction/AuctionEmptyState";
import { AuctionHeroBanner } from "@/components/Auction/AuctionHeroBanner";
import Link from "next/link";
import { AuctionSellerCta } from "@/components/AuctionEnquiry/AuctionSellerCta";
import { publicPageMetadata, SITE_DESCRIPTION, SITE_NAME, SITE_TITLE } from "@/lib/seo";
import { JsonLd } from "@/components/Seo/JsonLd";
import { listingStructuredData, siteStructuredData } from "@/lib/seo/structured-data";
import {
	filterAuctionsByListingFilter,
	getAuctions,
	getAuctionPlatformBanners,
	parseAuctionListingFilter,
} from "@/lib/auctions/catalog";

export const dynamic = "force-dynamic";

type ListingSearchParams = Record<string, string | string[] | undefined>;

function firstValue(value: string | string[] | undefined) {
	return Array.isArray(value) ? value[0] : value;
}

export async function generateMetadata({ searchParams }: {
	searchParams?: Promise<ListingSearchParams>;
}): Promise<Metadata> {
	const params = await searchParams;
	const query = firstValue(params?.q)?.trim();
	const filter = firstValue(params?.tipo);
	const showEndedNotice = firstValue(params?.aviso) === "leilao-encerrado";
	return publicPageMetadata({
		title: { absolute: SITE_TITLE },
		description: SITE_DESCRIPTION,
		path: "/",
		noindex: Boolean(query || (filter && filter !== "all") || showEndedNotice),
	});
}

function getCatalogRenderTime() {
	return Date.now();
}

export default async function HomePage({
	searchParams,
}: {
	searchParams?: Promise<ListingSearchParams>;
}) {
	const [auctions, platformBanners] = await Promise.all([getAuctions(), getAuctionPlatformBanners()]);
	const params = await searchParams;
	const query = firstValue(params?.q)?.trim() ?? "";
	const filter = parseAuctionListingFilter(firstValue(params?.tipo));
	const filteredAuctions = filterAuctionsByListingFilter(auctions, filter);
	const normalizedQuery = query.toLocaleLowerCase("pt-BR");
	const visibleAuctions = normalizedQuery
		? filteredAuctions.filter((auction) =>
				[auction.title, auction.description]
					.filter(Boolean)
					.some((value) => value?.toLocaleLowerCase("pt-BR").includes(normalizedQuery)),
			)
		: filteredAuctions;
	const featuredAuction = visibleAuctions[0];
	const renderedAt = getCatalogRenderTime();
	const listingTitle =
		filter === "live" ? "Leilões ao vivo"
			: filter === "shopping" ? "Shopping"
				: filter === "pre-lances" ? "Pré-leilões"
					: filter === "mercado" ? "Mercado"
						: SITE_NAME;
	const emptyTitle =
		filter === "live" ? "Nenhum leilão ao vivo disponível"
			: filter === "shopping" ? "Nenhum Shopping disponível"
				: filter === "pre-lances" ? "Nenhum pré-leilão aberto"
					: filter === "mercado" ? "Nenhum Mercado disponível"
						: "Nenhum leilão agendado";
	const filters = [
		{ value: "all", label: "Todos" },
		{ value: "live", label: "Ao vivo" },
		{ value: "shopping", label: "Shopping" },
		{ value: "mercado", label: "Mercado" },
		{ value: "pre-lances", label: "Pré-leilões" },
	] as const;

	return (
		<div className="bg-muted/35 pb-10 pt-4 sm:pt-5">
			<JsonLd data={siteStructuredData()} />
			{firstValue(params?.aviso) === "leilao-encerrado" ? <AuctionEndedDialog /> : null}
			<JsonLd data={listingStructuredData(visibleAuctions)} />
			{platformBanners.desktopBannerUrl || platformBanners.mobileBannerUrl ? <div className="mx-auto max-w-6xl px-4 sm:px-6"><AuctionResponsiveBanner desktopUrl={platformBanners.desktopBannerUrl} mobileUrl={platformBanners.mobileBannerUrl} title="PR Leilões" altText="Banner da plataforma PR Leilões" /></div> : <AuctionHeroBanner
				image={featuredAuction?.image}
				title={featuredAuction?.title}
				desktopBannerUrl={featuredAuction?.desktopBannerUrl}
				mobileBannerUrl={featuredAuction?.mobileBannerUrl}
				slug={featuredAuction?.slug}
			/>}
			<section
				id="agenda"
				className="container mx-auto max-w-6xl scroll-mt-16 px-4 py-6 sm:py-11 lg:px-6"
				aria-labelledby="scheduled-auctions-title"
			>
				<header className="mb-7">
					<h1 id="scheduled-auctions-title" className="text-3xl font-bold">
						{listingTitle}
					</h1>
					<p className="mt-2 text-lg text-muted-foreground">
						{query
							? `Resultados para “${query}”`
							: filter === "live" ? "Acompanhe a disputa ao vivo e veja os pré-leilões no filtro próprio."
								: filter === "shopping" ? "Disputas por lance com encerramento programado por lote."
									: filter === "pre-lances" ? "Leilões dentro da janela oficial de pré-leilão."
										: filter === "mercado" ? "Compre lotes de preço fixo enquanto estiverem disponíveis."
											: "Confira a agenda de leilões rurais online, veja os lotes de animais e máquinas e participe com seus lances."}
					</p>
					<nav className="pr-auction-filters mt-5 flex flex-wrap gap-2" aria-label="Filtrar leilões">
						{filters.map((option) => {
							const selected = filter === option.value;
							const href = option.value === "all" ? "/" : `/?tipo=${option.value}`;
							return <Link key={option.value} href={href} aria-current={selected ? "page" : undefined} className={`inline-flex min-h-10 items-center rounded-full border px-4 text-sm font-semibold outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring md:rounded-none md:border-0 md:bg-transparent ${selected ? "border-secondary bg-secondary text-secondary-foreground md:text-foreground" : "bg-card text-muted-foreground hover:border-secondary/50 hover:text-foreground"}`}>{option.label}</Link>;
						})}
					</nav>
				</header>

				{visibleAuctions.length > 0 ? (
					<div className="grid gap-6 md:grid-cols-2">
						{visibleAuctions.map((auction) => (
							<AuctionCard key={auction.slug} auction={auction} renderedAt={renderedAt} />
						))}
					</div>
				) : (
					<AuctionEmptyState
						title={query ? "Nenhum leilão encontrado" : emptyTitle}
						description={
							query
								? "Tente buscar por outro nome ou remova o filtro para ver toda a agenda."
								: "Novos leilões aparecerão aqui assim que forem publicados."
						}
					/>
				)}
			</section>
			<div className="container mx-auto max-w-6xl px-4 pb-8 sm:px-6"><AuctionSellerCta /></div>
		</div>
	);
}
