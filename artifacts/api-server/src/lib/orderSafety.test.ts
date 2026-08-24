import assert from "node:assert/strict";
import test from "node:test";

import { BybitError, isDefiniteBybitRejection } from "./bybitClient.js";
import { buildProtectedSpotIocLimitOrder } from "./orderSafety.js";

test("protected Spot entries use an IOC limit order accepted by Bybit TP/SL", () => {
  const request = buildProtectedSpotIocLimitOrder({
    symbol: "BTCUSDT",
    side: "Buy",
    quantity: "0.01",
    price: "64000.10",
    orderLinkId: "nx-tn-regression",
    takeProfit: "65000",
    stopLoss: "63000",
  });

  assert.equal(request.category, "spot");
  assert.equal(request.orderType, "Limit");
  assert.equal(request.timeInForce, "IOC");
  assert.equal(request.price, "64000.10");
  assert.equal("marketUnit" in request, false);
  assert.equal(request.takeProfit, "65000");
  assert.equal(request.stopLoss, "63000");
});

test("only explicit non-retryable Bybit responses are definite rejections", () => {
  assert.equal(isDefiniteBybitRejection(new BybitError("bad parameter", 10001, false, true)), true);
  assert.equal(isDefiniteBybitRejection(new BybitError("service unavailable", 503, true, true)), false);
  assert.equal(isDefiniteBybitRejection(new BybitError("local validation", "INVALID_DATA")), false);
  assert.equal(isDefiniteBybitRejection(new TypeError("network failed")), false);
});
