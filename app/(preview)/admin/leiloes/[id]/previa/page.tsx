import { AuctionLiveExperience } from "@/components/Auction/AuctionLiveExperience";
import { getDraftAuctionPreview } from "@/lib/auctions/draft-preview";

export default async function AuctionPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const auction = await getDraftAuctionPreview(id);

  return (
    <AuctionLiveExperience
      {...auction}
      externalAuctionId={id}
      catalogLots={auction.lots}
      genealogyCatalogUrl={undefined}
      previewPath={`/admin/leiloes/${encodeURIComponent(id)}/previa`}
    />
  );
}
