import assert from "node:assert/strict";
import test from "node:test";
import { getSafeAuctionReturnTo, isLotPurchaseSignup } from "../lib/auth/return-to.ts";

test("the lot purchase signup keeps its public return path", () => {
  const lot = "/leiloes/mercado-rural/lotes/lote-01";
  assert.equal(getSafeAuctionReturnTo(lot), lot);
  assert.equal(isLotPurchaseSignup("comprar", lot), true);
  assert.equal(isLotPurchaseSignup(undefined, lot), false);
  assert.equal(isLotPurchaseSignup("comprar", "/leiloes/mercado-rural"), false);
  assert.equal(isLotPurchaseSignup("comprar", "/leiloes/mercado-rural/lotes/../outro"), false);
});

test("the signup and login reject external and malformed return paths", () => {
  for (const value of [
    "https://external.example",
    "//external.example",
    "/origem/..//external.example",
    "/\\external.example",
    "/\t/external.example",
    "/leiloes\0",
    ["/leiloes", "/outro"],
  ]) {
    assert.equal(getSafeAuctionReturnTo(value), "/leiloes");
    assert.equal(isLotPurchaseSignup("comprar", value), false);
  }
});
