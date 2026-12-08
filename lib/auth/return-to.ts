const internalOrigin = "https://local.invalid";

export function getSafeAuctionReturnTo(value: unknown) {
  if (
    typeof value !== "string" ||
    !value.startsWith("/") ||
    value.startsWith("//") ||
    /[\\\r\n\t]/.test(value) ||
    value.includes("\0")
  ) {
    return "/leiloes";
  }
  const { origin, pathname } = new URL(value, internalOrigin);
  return origin === internalOrigin && !pathname.startsWith("//") ? value : "/leiloes";
}

export function isLotPurchaseSignup(intent: unknown, returnTo: string) {
  if (intent !== "comprar") return false;
  const { pathname } = new URL(getSafeAuctionReturnTo(returnTo), internalOrigin);
  return /^\/leiloes\/[^/]+\/lotes\/[^/]+\/?$/.test(pathname);
}
