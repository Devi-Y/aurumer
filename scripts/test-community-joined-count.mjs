import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { createCommunityPurchase } = require("../cloudfunctions/aurum-member/community-purchase.js");

function api(count) {
  const db = { collection: () => ({
    doc: () => ({ get: async () => { throw new Error("document does not exist"); } }),
    where: () => ({ count }),
  }) };
  return createCommunityPurchase({ cloud: {}, db, queryOrder: async () => ({}), paymentParams: (p) => p, values: {}, clock: () => Date.now() });
}

test("joined count and step price reflect real paid orders, never invented", async () => {
  const s0 = await api(async () => ({ total: 0 })).status("openid-x");
  assert.equal(s0.joinedCount, 0);
  assert.equal(s0.seatNumber, 1);
  assert.equal(s0.priceFen, 29800);
  assert.equal(s0.nextPriceFen, 39800);

  const s1 = await api(async () => ({ total: 1 })).status("openid-x");
  assert.equal(s1.joinedCount, 1);
  assert.equal(s1.seatNumber, 2);
  assert.equal(s1.priceFen, 39800);
  assert.equal(s1.nextPriceFen, 49800);

  const s23 = await api(async () => ({ total: 23 })).status("openid-x");
  assert.equal(s23.joinedCount, 23);
  assert.equal(s23.seatNumber, 24);
  assert.equal(s23.priceFen, 259800);

  assert.equal((await api(async () => { throw new Error("db down"); }).status("openid-x")).joinedCount, null);
  assert.equal((await api(async () => ({})).status("openid-x")).joinedCount, null);
});
