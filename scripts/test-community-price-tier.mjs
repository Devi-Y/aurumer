import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";

const require = createRequire(import.meta.url);
const { stepPriceFen, isValidCommunityPriceFen, BASE_PRICE_FEN, STEP_PRICE_FEN, MAX_PRICE_FEN } = require("../cloudfunctions/aurum-member/community-purchase.js");

test("server step pricing starts at 298 yuan and increases by 100 yuan per paid order up to 29,800 yuan", () => {
  assert.equal(BASE_PRICE_FEN, 29800);
  assert.equal(STEP_PRICE_FEN, 10000);
  assert.equal(MAX_PRICE_FEN, 2980000);
  assert.equal(stepPriceFen(0), 29800);
  assert.equal(stepPriceFen(1), 39800);
  assert.equal(stepPriceFen(2), 49800);
  assert.equal(stepPriceFen(10), 129800);
  assert.equal(stepPriceFen(500), 2980000);
});

test("order validator accepts step-priced community orders and rejects unrelated tool pricing", () => {
  assert.equal(isValidCommunityPriceFen(29800), true);
  assert.equal(isValidCommunityPriceFen(39800), true);
  assert.equal(isValidCommunityPriceFen(49800), true);
  assert.equal(isValidCommunityPriceFen(2980000), true);
  assert.equal(isValidCommunityPriceFen(36500), true);
  assert.equal(isValidCommunityPriceFen(128800), false);
  assert.equal(isValidCommunityPriceFen(0), false);
  assert.equal(isValidCommunityPriceFen(2980001), false);
});
