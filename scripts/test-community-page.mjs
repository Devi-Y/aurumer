import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const file = new URL("../miniprogram/pages/community/index.js", import.meta.url);
const localRequire = createRequire(file);
const community = localRequire("../../config/community");
function pageFixture({ qr = community.wechatQrImage, enabled = true } = {}) {
  let page; let result = { checkoutReady: true, order: null, verificationPending: false }; let adminResult = { allowed: false }; let calls = 0; const images = []; const copies = []; const routes = [];
  const config = { ...localRequire("../../config/community"), checkoutEnabled: enabled, wechatQrImage: qr };
  const service = { status: async () => { calls++; if (result instanceof Error) throw result; return result; }, purchase: async () => "test" };
  vm.runInNewContext(readFileSync(file, "utf8"), {
    Page: (p) => { page = p; page.data = { ...p.data }; page.setData = (v) => Object.assign(page.data, v); },
    require: (id) => id === "../../config/community" ? config : id === "../../services/community" ? service
      : id === "../../services/community-admin" ? { access: async () => { if (adminResult instanceof Error) throw adminResult; return adminResult; } }
      : id === "../../utils/nav" ? { goHome() {}, openPage: (url) => routes.push(url) } : localRequire(id),
    wx: { cloud: {}, previewImage: (params) => images.push(params), setClipboardData: (params) => copies.push(params.data), showToast() {} }, setTimeout() {}, clearTimeout() {},
  });
  return { page, images, copies, routes, setAdminResult: (v) => { adminResult = v; }, setResult: (v) => { result = v; }, calls: () => calls };
}
test("configured personal QR is a bundled JPEG and client checkout gate is enabled", () => {
  assert.match(community.wechatQrImage, /^\/assets\/offers\/[a-z0-9-]+\.jpg$/);
  const bytes = readFileSync(new URL(`../miniprogram${community.wechatQrImage}`, import.meta.url));
  assert.equal(bytes.subarray(0, 3).toString("hex"), "ffd8ff");
  assert.equal(community.checkoutEnabled, true);
});
test("checkout stays closed when no personal QR image is configured", async () => {
  const f = pageFixture({ qr: "" });
  await f.page.refreshStatus(); assert.equal(f.page.data.checkoutReady, false);
  f.setResult({ checkoutReady: true, order: { paid: true }, verificationPending: false });
  await f.page.refreshStatus(true); assert.equal(f.page.data.showQr, false);
});
test("only verified paid state automatically opens QR; errors hide it and returning refreshes", async () => {
  const template = readFileSync(new URL("../miniprogram/pages/community/index.wxml", import.meta.url), "utf8");
  assert.match(template, /showQr && order\.paid && !verificationPending/);
  assert.match(template, /src="\{\{qrImage\}\}"[^>]*show-menu-by-longpress/);
  const f = pageFixture();
  f.setResult({ checkoutReady: true, order: { paid: true }, verificationPending: false });
  await f.page.refreshStatus(true); assert.equal(f.page.data.showQr, true);
  assert.equal(f.page.data.qrImage, community.wechatQrImage);
  f.page.closePaidQr(); assert.equal(f.page.data.showQr, false);
  f.page.openPaidQr(); assert.equal(f.page.data.showQr, true);
  f.setResult(new Error("temporary failure")); await f.page.refreshStatus();
  assert.equal(f.page.data.verificationPending, true); f.page.openPaidQr(); assert.equal(f.page.data.showQr, false);
  f.setResult({ checkoutReady: true, order: { paid: true }, verificationPending: false });
  f.page.onShow(); f.page.onShow();
  await new Promise((r) => setImmediate(r));
  assert.equal(f.page.data.verificationPending, false); assert.equal(f.calls(), 3);
  f.page.openPaidQr(); assert.equal(f.page.data.showQr, true);
});
test("old cloud function without the group action does not show a false order error while checkout is closed", async () => {
  const f = pageFixture({ enabled: false });
  const oldBackend = new Error("未知的会员服务操作"); oldBackend.code = "UNKNOWN_ACTION";
  f.setResult(oldBackend); await f.page.refreshStatus();
  assert.equal(f.page.data.checkoutReady, false);
  assert.equal(f.page.data.verificationPending, false);
  f.setResult(new Error("network unavailable")); await f.page.refreshStatus();
  assert.equal(f.page.data.verificationPending, true);
});
test("user can copy only their own valid group order number", async () => {
  const f = pageFixture();
  f.page.copyOrderId(); assert.equal(f.copies.length, 0);
  f.setResult({ checkoutReady: true, order: { paid: true, orderId: "AC1234567890ABCDEF" }, verificationPending: false });
  await f.page.refreshStatus(); f.page.copyOrderId();
  assert.deepEqual(f.copies, ["AC1234567890ABCDEF"]);
  f.page.data.order.orderId = "owner_private"; f.page.copyOrderId();
  assert.equal(f.copies.length, 1);
});
test("verified members can see their recorded expiry date", async () => {
  const f = pageFixture();
  f.setResult({ checkoutReady: true, order: { paid: true, fulfillment: { endsAt: "2027-11-04T00:00:00.000Z" } }, verificationPending: false });
  await f.page.refreshStatus();
  assert.match(f.page.data.order.endsText, /2027-11-04 08:00/);
  const template = readFileSync(new URL("../miniprogram/pages/community/index.wxml", import.meta.url), "utf8");
  assert.match(template, /order\.paid && !verificationPending && order\.endsText/);
});
test("management entry stays hidden on denial or error and appears only after server authorization", async () => {
  const f = pageFixture();
  for (const state of [{ allowed: false }, new Error("network unavailable")]) {
    f.setAdminResult(state); await f.page.checkAdminAccess(); f.page.openAdmin();
    assert.equal(f.page.data.adminAllowed, false);
    assert.equal(f.routes.length, 0);
  }
  f.setAdminResult({ allowed: true }); await f.page.checkAdminAccess(); f.page.openAdmin();
  assert.equal(f.routes[0], "/pages/community-admin/index");
});
test("dual-channel payment routes direct v3 HTTP first, falls back to cloudPay, and degrades cleanly on 410 InsufficientBalance", async () => {
  const svcFile = new URL("../miniprogram/services/community.js", import.meta.url);
  const svcSrc = readFileSync(svcFile, "utf8");
  const loadService = (runtimeCfg, wxMock) => {
    const mod = { exports: {} };
    vm.runInNewContext(svcSrc, {
      module: mod,
      exports: mod.exports,
      require: (id) => (id === "../config/runtime" ? runtimeCfg : localRequire(id)),
      wx: wxMock,
    });
    return mod.exports;
  };

  // 1) 0元/月 HTTP v3 直连优先拉起 wx.requestPayment
  let paidParams = null;
  const httpSvc = loadService(
    { cloudEnv: "cloud1-test", memberFunction: "aurum-member", paymentApiUrl: "https://aurum.wenyue-sz.com/api/community-pay" },
    {
      login: ({ success }) => success({ code: "wx_code_1" }),
      getStorageSync: () => "",
      setStorageSync: () => {},
      request: ({ success }) => success({
        data: {
          ok: true,
          data: {
            orderId: "AC20261223DIRECT0001",
            payment: { kind: "wechat-jsapi", timeStamp: "1798000000", nonceStr: "n1", package: "prepay_id=wx_direct", signType: "RSA", paySign: "sig_v3" },
          },
        },
      }),
      requestPayment: (p) => { paidParams = p; p.success({}); },
    },
  );
  const directOrderId = await httpSvc.purchase("2026-10-27");
  assert.equal(directOrderId, "AC20261223DIRECT0001");
  assert.equal(paidParams.package, "prepay_id=wx_direct");

  // 2) HTTP v3 未配证书时自动无感回退云开发 aurum-member cloudPay 拉起 wx.requestPayment
  let cloudCalled = 0;
  let cloudPaidParams = null;
  const fallbackSvc = loadService(
    { cloudEnv: "cloud1-test", memberFunction: "aurum-member", paymentApiUrl: "https://aurum.wenyue-sz.com/api/community-pay" },
    {
      login: ({ success }) => success({ code: "wx_code_2" }),
      getStorageSync: () => "",
      setStorageSync: () => {},
      request: ({ success }) => success({ data: { ok: false, code: "PAY_NOT_CONFIGURED", message: "微信支付直连参数尚未配齐" } }),
      cloud: {
        callFunction: async () => {
          cloudCalled++;
          return {
            result: {
              ok: true,
              data: {
                orderId: "AC20261223CLOUD0002",
                payment: { kind: "wechat-jsapi", timeStamp: "1798000001", nonceStr: "n2", package: "prepay_id=wx_cloud", signType: "MD5", paySign: "sig_cloud" },
              },
            },
          };
        },
      },
      requestPayment: (p) => { cloudPaidParams = p; p.success({}); },
    },
  );
  const cloudOrderId = await fallbackSvc.purchase("2026-10-27");
  assert.equal(cloudCalled, 1);
  assert.equal(cloudOrderId, "AC20261223CLOUD0002");
  assert.equal(cloudPaidParams.package, "prepay_id=wx_cloud");

  // 3) 真机运行时若云开发到期返回 -501003 EXCEED_REQUEST_LIMIT 或 410 InsufficientBalance，准确识别通道异常并保留「立即微信支付」主按钮
  assert.equal(
    fallbackSvc.isChannelUnavailableError({
      errCode: -1,
      errMsg: "cloud.callFunction:fail Error: errCode: -501003 exceed request limit | errMsg: Request exceeded the limit EXCEED_REQUEST_LIMIT",
    }),
    true,
  );
  const template = readFileSync(new URL("../miniprogram/pages/community/index.wxml", import.meta.url), "utf8");
  assert.match(template, /立即微信支付 ¥\{\{priceCny\}\} 加入会员群/);
  const meTemplate = readFileSync(new URL("../miniprogram/pages/me/index.wxml", import.meta.url), "utf8");
  assert.match(meTemplate, /立即微信支付 ¥' \+ priceCny \+ ' 加入年度会员群/);
  assert.match(meTemplate, /换扫码直付 \/ 开通码/);

  // 4) 1:1 问岳 startMembershipPayment：支付成功后主动轮询查单确认，支付异常弹「换扫码支付」跳转 /pages/qr-pay/index（不再强弹个人转账码）
  let modalShown = null;
  let navigatedUrl = "";
  const wySvc = loadService(
    { cloudEnv: "cloud1-test", memberFunction: "aurum-member", paymentApiUrl: "https://wenyue-sz.com/aurum/api/community-pay" },
    {
      login: ({ success }) => success({ code: "wx_code_wy" }),
      getStorageSync: () => "",
      setStorageSync: () => {},
      request: ({ success }) => success({ statusCode: 404, data: {} }),
      cloud: {
        callFunction: async () => {
          const e = new Error("cloud.callFunction:fail Error: errCode: -501003 exceed request limit EXCEED_REQUEST_LIMIT");
          e.errCode = -1;
          throw e;
        },
      },
      showModal: (m) => {
        modalShown = m;
        m.success({ confirm: true });
      },
      navigateTo: ({ url }) => { navigatedUrl = url; },
    },
  );
  const failOut = await wySvc.startMembershipPayment({ entry: "me_annual", termsVersion: "2026-10-27", consultWechat: "yls8240" });
  assert.equal(failOut.ok, false);
  assert.equal(failOut.channelDown, true);
  assert.equal(modalShown.confirmText, "换扫码支付");
  assert.match(navigatedUrl, /^\/pages\/qr-pay\/index\?entry=me_annual/);
});
