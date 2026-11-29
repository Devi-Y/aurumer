import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { priceFenAt, PROMOTION_END, VALID_PRICE_FEN, groupReady } = require("../cloudfunctions/aurum-member/community-purchase.js");

test("server charges 298 until the deadline and 365 afterwards", () => {
  assert.equal(priceFenAt(Date.parse("2026-11-29T12:00:00+08:00")), 29800);
  assert.equal(priceFenAt(PROMOTION_END), 29800);
  assert.equal(priceFenAt(PROMOTION_END + 1), 36500);
  assert.equal(priceFenAt(Date.parse("2027-06-01T00:00:00+08:00")), 36500);
  assert.deepEqual([...VALID_PRICE_FEN], [29800, 36500]);
});

test("checkout stays open after the old promotion end instead of silently stopping", () => {
  const values = {
    WANGCHAO_COMMUNITY_CHECKOUT_ENABLED: "true",
    WANGCHAO_COMMUNITY_DELIVERY_READY: "true",
    WANGCHAO_COMMUNITY_TEST_MODE: "false",
    WANGCHAO_COMMUNITY_RELEASE_APPROVED: "true",
  };
  // groupReady also depends on upstream payment env; this only asserts it never fails because of the old deadline.
  const before = groupReady(values, "o", PROMOTION_END - 1000);
  const after = groupReady(values, "o", PROMOTION_END + 1000);
  assert.equal(after, before);
});
