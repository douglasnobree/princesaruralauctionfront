import type {
	Auction,
	AuctionCategory,
	AuctionDetail,
	AuctionImage,
	AuctionLot,
	AuctionLotStatus,
	AuctionStatus,
} from "@/lib/auctions/types";
import { getApiOrigin, normalizeApiBaseUrl } from "@/lib/api/base-url";
import { getMarketplaceUrl } from "@/lib/config/urls";

const API_BASE_URL = normalizeApiBaseUrl(
	process.env.NEXT_PUBLIC_API_BASE_URL || process.env.NEXT_PUBLIC_API_URL,
);
const API_ORIGIN = getApiOrigin(API_BASE_URL);
const PLACEHOLDER_IMAGE = "/placeholder-image.svg";

export type AuctionListingFilter = "all" | "live" | "shopping" | "pre-lances" | "mercado";

const PUBLIC_AUCTION_STATUSES: ReadonlySet<AuctionStatus> = new Set([
	"PRE_LAUNCH",
	"COMING_SOON",
	"WAITING_OPENING",
	"OPEN",
]);

export function isPublicAuction(auction: Pick<Auction, "status">) {
	return PUBLIC_AUCTION_STATUSES.has(auction.status);
}

export function parseAuctionListingFilter(value?: string): AuctionListingFilter {
	if (value === "live" || value === "shopping" || value === "pre-lances" || value === "mercado") return value;
	return "all";
}

export function isAuctionInPreBidWindow(auction: Pick<Auction, "status" | "preBidStartsAt" | "preBidEndsAt">, now = Date.now()) {
	if (auction.status !== "PRE_LAUNCH" || !auction.preBidStartsAt || !auction.preBidEndsAt) return false;
	const start = new Date(auction.preBidStartsAt).getTime();
	const end = new Date(auction.preBidEndsAt).getTime();
	return Number.isFinite(start) && Number.isFinite(end) && now >= start && now < end;
}

export function filterAuctionsByListingFilter(
	auctions: Auction[],
	filter: AuctionListingFilter,
) {
	if (filter === "pre-lances") return auctions.filter((auction) => isAuctionInPreBidWindow(auction));
	if (filter === "live") return auctions.filter((auction) => auction.mode === "LIVE" && auction.status !== "PRE_LAUNCH");
	if (filter === "shopping") return auctions.filter((auction) => auction.mode === "TIMED" && auction.status !== "PRE_LAUNCH");
	if (filter === "mercado") return auctions.filter((auction) => auction.mode === "SHOPPING");

	return auctions;
}

type ApiAuctionImage = {
	id: string;
	filename: string;
	url?: string | null;
	altText?: string | null;
	sortOrder: number;
};

type ApiAuctionLot = {
	id: string;
	auctionId: string;
	auctionSlug?: string;
	number: number;
	slug: string;
	title: string;
	category: AuctionCategory;
	status: AuctionLotStatus;
	startingBidCents?: number | null;
	currentBidCents?: number | null;
	paymentDescription?: string | null;
	deliveryDescription?: string | null;
	details?: unknown;
	closesAt?: string | null;
	preBidEndsAt?: string | null;
	documentText?: string | null;
	youtubeUrl?: string | null;
	genealogyUrl?: string | null;
	images?: ApiAuctionImage[];
};

type ApiAuction = {
	id: string;
	title: string;
	slug: string;
	description?: string | null;
	regulationText?: string | null;
	paymentText?: string | null;
	deliveryText?: string | null;
	mode?: "SHOPPING" | "LIVE" | "TIMED";
	preBidStartsAt?: string | null;
	preBidEndsAt?: string | null;
	coverImage?: string | null;
	coverImageUrl?: string | null;
	desktopBannerUrl?: string | null;
	mobileBannerUrl?: string | null;
	startsAt: string;
	endsAt?: string | null;
	plannedLotCount?: number;
	lotCount: number;
	status: AuctionStatus;
	lots?: ApiAuctionLot[];
};

export class AuctionCatalogError extends Error {
	constructor(
		message = "Não foi possível carregar os leilões.",
		options?: ErrorOptions,
	) {
		super(message, options);
		this.name = "AuctionCatalogError";
	}
}

async function fetchApi<T>(path: string): Promise<T | undefined> {
	try {
		const response = await fetch(`${API_BASE_URL}${path}`, {
			cache: "no-store",
		});

		if (response.status === 404) return undefined;
		if (!response.ok) {
			throw new AuctionCatalogError(
				`A API de leilões retornou o status ${response.status}.`,
			);
		}

		return (await response.json()) as T;
	} catch (error) {
		if (error instanceof AuctionCatalogError) throw error;
		throw new AuctionCatalogError(undefined, { cause: error });
	}
}

function formatDate(value: string, includeYear = false) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "Data não informada";

	const formatted = new Intl.DateTimeFormat("pt-BR", {
		day: "numeric",
		month: "long",
		...(includeYear ? { year: "numeric" as const } : {}),
		timeZone: "America/Sao_Paulo",
	}).format(date);

	return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function formatTime(value: string) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "Horário não informado";

	return `${new Intl.DateTimeFormat("pt-BR", {
		hour: "2-digit",
		minute: "2-digit",
		hour12: false,
		timeZone: "America/Sao_Paulo",
	}).format(date)}h`;
}

function formatDateTime(value: string) {
	const date = new Date(value);
	if (Number.isNaN(date.getTime())) return "Data não informada";

	return new Intl.DateTimeFormat("pt-BR", {
		day: "numeric",
		month: "long",
		year: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		timeZone: "America/Sao_Paulo",
	}).format(date);
}

function resolveAsset(pathOrUrl?: string | null, fallbackPath?: string) {
	if (!pathOrUrl) return PLACEHOLDER_IMAGE;
	if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
	if (pathOrUrl.startsWith("/uploads/")) return `${API_ORIGIN}${pathOrUrl}`;
	if (
		pathOrUrl.startsWith("/BestSellers/") ||
		pathOrUrl.startsWith("/FeaturedProducts/")
	) {
		return `${getMarketplaceUrl()}${pathOrUrl}`;
	}
	if (pathOrUrl === PLACEHOLDER_IMAGE) return pathOrUrl;
	if (fallbackPath && !pathOrUrl.startsWith("/")) {
		return `${API_ORIGIN}${fallbackPath}${pathOrUrl}`;
	}

	return PLACEHOLDER_IMAGE;
}

function mapDetails(value: unknown): AuctionDetail[] {
	if (Array.isArray(value)) {
		return value.filter(
			(item): item is AuctionDetail =>
				Boolean(item) &&
				typeof item === "object" &&
				typeof (item as { label?: unknown }).label === "string" &&
				typeof (item as { value?: unknown }).value === "string",
		);
	}

	if (!value || typeof value !== "object") return [];

	return Object.entries(value).flatMap(([label, item]) =>
		typeof item === "string" ||
		typeof item === "number" ||
		typeof item === "boolean"
			? [{ label, value: String(item) }]
			: [],
	);
}

function mapImages(images: ApiAuctionImage[] | undefined): AuctionImage[] {
	return [...(images ?? [])]
		.sort((first, second) => first.sortOrder - second.sortOrder)
		.map((image) => ({
			id: image.id,
			url: resolveAsset(image.url || image.filename, "/uploads/auctions/lots/"),
			altText: image.altText,
			sortOrder: image.sortOrder,
		}));
}

function getClosingLabel(status: AuctionLotStatus, closesAt?: string | null) {
	if (status === "SOLD" || status === "CLOSED" || status === "CANCELLED") {
		return "Encerrado";
	}

	return closesAt ? formatDateTime(closesAt) : "Data não informada";
}

function mapLot(lot: ApiAuctionLot, auctionSlug?: string, mode?: Auction["mode"], preBidEndsAt?: string | null): AuctionLot {
	const images = mapImages(lot.images);

	return {
		id: lot.id,
		slug: lot.slug,
		number: lot.number,
		title: lot.title,
		auctionSlug: auctionSlug ?? lot.auctionSlug ?? "",
		category: lot.category,
		status: lot.status,
		startingBidCents: lot.startingBidCents ?? null,
		currentBidCents: lot.currentBidCents ?? null,
		mode,
		image: images[0]?.url ?? PLACEHOLDER_IMAGE,
		images,
		closesAt: lot.closesAt,
		preBidEndsAt: lot.preBidEndsAt ?? preBidEndsAt,
		closesAtLabel: getClosingLabel(lot.status, lot.closesAt),
		payment: lot.paymentDescription?.trim() || null,
		deliveryDescription: lot.deliveryDescription?.trim() || null,
		details: mapDetails(lot.details),
		documentText: lot.documentText?.trim() || null,
		youtubeUrl: lot.youtubeUrl?.trim() || null,
		genealogyUrl: lot.genealogyUrl
			? resolveAsset(lot.genealogyUrl, "/uploads/auctions/lots/")
			: null,
	};
}

export function mapAuction(auction: ApiAuction): Auction {
	const lots = (auction.lots ?? []).map((lot) => mapLot(lot, auction.slug, auction.mode, auction.preBidEndsAt));
	const desktopBannerUrl = auction.desktopBannerUrl ? resolveAsset(auction.desktopBannerUrl, "/uploads/auctions/banners/") : null;
	const mobileBannerUrl = auction.mobileBannerUrl ? resolveAsset(auction.mobileBannerUrl, "/uploads/auctions/banners/") : null;
	const coverImage = [auction.coverImageUrl, auction.coverImage].find(
		(value) =>
			value &&
			(resolveAsset(value, "/uploads/auctions/covers/") !== PLACEHOLDER_IMAGE ||
				value.startsWith("/uploads/") ||
				/^https?:\/\//i.test(value)),
	);

	return {
		id: auction.id,
		slug: auction.slug,
		title: auction.title,
		mode: auction.mode,
		description: auction.description,
		regulationText: auction.regulationText?.trim() || null,
		paymentText: auction.paymentText?.trim() || null,
		deliveryText: auction.deliveryText?.trim() || null,
		startsAt: auction.startsAt,
		endsAt: auction.endsAt,
		preBidStartsAt: auction.preBidStartsAt,
		preBidEndsAt: auction.preBidEndsAt,
		date: formatDate(auction.startsAt),
		time: formatTime(auction.startsAt),
		lotCount: auction.lotCount,
		status: auction.status,
		image: desktopBannerUrl || mobileBannerUrl || resolveAsset(
			coverImage || lots[0]?.image,
			"/uploads/auctions/covers/",
		),
		posterUrl: coverImage ? resolveAsset(coverImage, "/uploads/auctions/covers/") : null,
		desktopBannerUrl,
		mobileBannerUrl,
		genealogyCatalogUrl: `${API_BASE_URL}/auctions/public/${encodeURIComponent(auction.slug)}/genealogy-catalog`,
		lots,
	};
}

export async function getAuctions(): Promise<Auction[]> {
	const response = await fetchApi<ApiAuction[]>("/auctions/public");
	if (!response) throw new AuctionCatalogError("O catálogo público de leilões não foi encontrado.");
	return response.map(mapAuction).filter(isPublicAuction);
}

export async function getAuctionBySlug(
	slug: string,
): Promise<Auction | undefined> {
	const response = await fetchApi<ApiAuction>(
		`/auctions/public/${encodeURIComponent(slug)}`,
	);

	const auction = response ? mapAuction(response) : undefined;
	return auction && isPublicAuction(auction) ? auction : undefined;
}

export async function getAuctionLotBySlug(
	auctionSlug: string,
	lotSlug: string,
): Promise<AuctionLot | undefined> {
	const response = await fetchApi<ApiAuctionLot>(
		`/auctions/public/${encodeURIComponent(auctionSlug)}/lots/${encodeURIComponent(lotSlug)}`,
	);

	return response ? mapLot(response, auctionSlug) : undefined;
}

export async function getAuctionPlatformBanners() {
  try {
    const banners = await fetchApi<import("@/types/auction-admin").AuctionPlatformBanners>("/auction-platform/banners");
    return {
      desktopBannerUrl: banners?.desktopBannerUrl ? resolveAsset(banners.desktopBannerUrl, "/uploads/auctions/platform-banners/") : null,
      mobileBannerUrl: banners?.mobileBannerUrl ? resolveAsset(banners.mobileBannerUrl, "/uploads/auctions/platform-banners/") : null,
    };
  } catch { return { desktopBannerUrl: null, mobileBannerUrl: null }; }
}
