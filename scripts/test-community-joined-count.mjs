import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { createCommunityPurchase } = require("../cloudfunctions/aurum-member/community-purchase.js");

function api(count) {
  const db = { collection: () => ({
    doc: () => ({ get: async () => { throw new Error("document does not exist"); } }),
    where: () => ({ count: count }),
  }) };
  return createCommunityPurchase({ cloud: {}, db, queryOrder: async () => ({}), paymentParams: (p) => p, values: {}, clock: () => Date.now() });
}

test("joined count is the real number of paid orders, never invented", async () => {
  assert.equal((await api(async () => ({ total: 23 })).status("openid-x")).joinedCount, 23);
  assert.equal((await api(async () => { throw new Error("db down"); }).status("openid-x")).joinedCount, null);
  assert.equal((await api(async () => ({})).status("openid-x")).joinedCount, null);
});
