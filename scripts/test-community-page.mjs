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
  assert.match(template, /立即微信支付 ¥\{\{priceCny\}\} 开通（1年）/);
  assert.doesNotMatch(template, /开通码|兑换码/);
  const meTemplate = readFileSync(new URL("../miniprogram/pages/me/index.wxml", import.meta.url), "utf8");
  assert.match(meTemplate, /立即微信支付 ¥' \+ priceCny \+ ' 加入年度会员群/);
  assert.match(meTemplate, /银行卡限额？换微信官方扫码直付/);
  assert.doesNotMatch(meTemplate, /开通码|兑换码/);
  assert.equal(community.originalPriceLabel, "工具费原价 ¥29,800/人/年");
  assert.match(community.priceLadderRuleText, /创始打折 ¥298 起 · 每下单1人立涨 ¥100 · 不自动续费/);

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

test("0.8.1 S-P0-3/P0-4: Me drawer syncs 96px Base64 avatar & #XXXXXX code, removes broken phone button, locks step price, and enforces iOS/review compliance", async () => {
  const meWxml = readFileSync(new URL("../miniprogram/pages/me/index.wxml", import.meta.url), "utf8");
  const meJsSrc = readFileSync(new URL("../miniprogram/pages/me/index.js", import.meta.url), "utf8");
  const commWxml = readFileSync(new URL("../miniprogram/pages/community/index.wxml", import.meta.url), "utf8");
  const qrWxml = readFileSync(new URL("../miniprogram/pages/qr-pay/index.wxml", import.meta.url), "utf8");
  const qrJsSrc = readFileSync(new URL("../miniprogram/pages/qr-pay/index.js", import.meta.url), "utf8");
  const offersSrc = readFileSync(new URL("../miniprogram/config/offers.js", import.meta.url), "utf8");
  const legalJsSrc = readFileSync(new URL("../miniprogram/pages/legal/index.js", import.meta.url), "utf8");

  // 1) 提审红线与死按钮彻底清零；0.8.9 原价锚点由 config/community.js 单一源绑定且严锁在 !consultOnlyMode 内
  assert.doesNotMatch(meWxml, /getPhoneNumber|微信带出|原价/);
  assert.doesNotMatch(commWxml, /原价/);
  assert.match(commWxml, /\{\{originalPriceLabel\}\}/);
  assert.match(commWxml, /\{\{priceLadderRuleText\}\}/);
  assert.match(meWxml, /\{\{originalPriceLabel\}\}/);
  assert.match(meWxml, /\{\{priceLadderRuleText\}\}/);
  assert.doesNotMatch(meJsSrc, /quick-stars|bindPhone|onGetPhoneNumber|generateLocalUidCode/);
  assert.doesNotMatch(qrWxml, /解决苹果端受限|苹果端/);
  assert.doesNotMatch(offersSrc, /yunti2\.net/i);
  assert.doesNotMatch(legalJsSrc, /1288/);
  assert.match(meWxml, /class="ps-panel"/);
  assert.match(meWxml, /席位核对中…/);

  // 2) 我的页：无缓存初态 seatReady=false，buyDirect 必须等待查价返回并弹窗确认新席位价（杜绝写298扣498）
  let mePage;
  let statusResolver;
  let payStartedWith = null;
  let savedProfilePayload = null;
  let confirmModalContent = "";
  const mockSvc = {
    isIosPlatform: () => false,
    getVisitorCode: () => "9F8E7D",
    formatVisitorCode: (c) => (c ? `#${String(c).replace(/^#/, "")}` : ""),
    ensureLogin: async () => ({ sessionToken: "tok_1", visitorCode: "9F8E7D", profile: { nick: "望岳老友", contact: "wy_user" } }),
    status: () => new Promise((resolve) => { statusResolver = resolve; }),
    saveProfile: async (p) => { savedProfilePayload = p; return { visitorCode: "9F8E7D" }; },
    startMembershipPayment: async (opts) => { payStartedWith = opts; return { ok: true, orderId: "AC20261228LOCK0001", confirmed: true }; },
  };
  vm.runInNewContext(meJsSrc, {
    Page: (p) => {
      mePage = p;
      mePage.data = { ...p.data };
      mePage.setData = (v) => Object.assign(mePage.data, v);
    },
    require: (id) => (id === "../../services/community" ? mockSvc : id === "../../utils/analytics" ? { track() {} } : localRequire(id)),
    wx: {
      getStorageSync: () => null,
      setStorageSync: () => {},
      showLoading() {},
      hideLoading() {},
      showToast() {},
      compressImage: ({ success }) => success({ tempFilePath: "wxfile://compressed_96.jpg" }),
      getFileSystemManager: () => ({ readFileSync: () => "QUJDREVGRw==" }),
      showModal: (m) => {
        confirmModalContent = m.content;
        m.success({ confirm: true });
      },
    },
    setInterval: () => 1,
    clearInterval() {},
    setTimeout() {},
    clearTimeout() {},
  });

  mePage.onLoad();
  assert.equal(mePage.data.seatReady, false);
  assert.equal(mePage.data.joinedCount, null);
  assert.equal(mePage.data.visitorCodeText, "#9F8E7D");

  // 用户在查价未返回前抢点 buyDirect
  const buyTask = mePage.buyDirect();
  assert.equal(payStartedWith, null, "must not launch payment before status resolves");
  statusResolver({ checkoutReady: true, paymentEnabled: true, joinedCount: 2, order: null });
  await buyTask;
  assert.equal(mePage.data.seatReady, true);
  assert.equal(mePage.data.seatNumber, 3);
  assert.equal(mePage.data.priceCny, 498);
  assert.match(confirmModalContent, /第 3 位创始席位.*¥498/);
  assert.ok(payStartedWith, "launches payment only after seat confirmation");

  // 头像 96px Base64 压缩与 Redis saveProfile 同步
  mePage.onChooseAvatar({ detail: { avatarUrl: "wxfile://tmp_avatar.jpg" } });
  await new Promise((r) => setImmediate(r));
  assert.equal(mePage.data.avatarUrl, "data:image/jpeg;base64,QUJDREVGRw==");
  assert.equal(savedProfilePayload.avatarUrl, "data:image/jpeg;base64,QUJDREVGRw==");

  // 3) 0.9.2：全平台（含 iOS）默认走正常微信支付；仅服务端应急开关 paymentEnabled=false 才进入 consultOnlyMode
  let iosMePage;
  const iosMockSvc = { ...mockSvc, isIosPlatform: () => true, status: async () => ({ checkoutReady: true, paymentEnabled: true, jsapiReady: true, nativeQrReady: true, joinedCount: 2, order: null }) };
  vm.runInNewContext(meJsSrc, {
    Page: (p) => { iosMePage = p; iosMePage.data = { ...p.data }; iosMePage.setData = (v) => Object.assign(iosMePage.data, v); },
    require: (id) => (id === "../../services/community" ? iosMockSvc : id === "../../utils/analytics" ? { track() {} } : localRequire(id)),
    wx: { getStorageSync: () => null, setStorageSync: () => {}, showLoading() {}, hideLoading() {}, showToast() {} },
    setInterval: () => 1, clearInterval() {}, setTimeout() {}, clearTimeout() {},
  });
  iosMePage.onLoad();
  await iosMePage.refreshGroupState(false);
  assert.equal(iosMePage.data.isIos, true);
  assert.equal(iosMePage.data.consultOnlyMode, false, "0.9.2: iOS must use normal WeChat Pay when paymentEnabled=true");
  assert.equal(iosMePage.data.checkoutReady, true);

  statusResolver = null;
  const reviewTask = mePage.refreshGroupState(false);
  statusResolver({ checkoutReady: true, paymentEnabled: false, joinedCount: 2, order: null });
  await reviewTask;
  assert.equal(mePage.data.consultOnlyMode, true);
  assert.equal(mePage.data.checkoutReady, false);

  // 4) qr-pay 扫码页：服务端返回 49800 分（第3位）时，席位号必须同步为 3，绝不穿帮显示第1位
  let qrPage;
  vm.runInNewContext(qrJsSrc, {
    Page: (p) => {
      qrPage = p;
      qrPage.data = { ...p.data };
      qrPage.setData = (v) => Object.assign(qrPage.data, v);
    },
    require: (id) => (id === "../../services/community"
      ? {
        isIosPlatform: () => false,
        getVisitorCode: () => "9F8E7D",
        formatVisitorCode: (c) => `#${c}`,
        status: async () => ({ paymentEnabled: true, joinedCount: 2 }),
        createNativeOrder: async () => ({
          orderId: "AC20261228NATIVE03",
          amountFen: 49800,
          joinedCount: 2,
          seatNumber: 3,
          visitorCode: "9F8E7D",
          checkout: { qrDataUrl: "data:image/png;base64,iVBORw0KGgo=" },
        }),
      }
      : id === "../../utils/analytics" ? { track() {} } : localRequire(id)),
    wx: { getStorageSync: () => null, setStorageSync: () => {} },
    setTimeout: () => 1,
    clearTimeout() {},
  });
  qrPage.onLoad({});
  await new Promise((r) => setImmediate(r));
  assert.equal(qrPage.data.seatReady, true);
  assert.equal(qrPage.data.seatNumber, 3);
  assert.equal(qrPage.data.priceCny, 498);
  assert.equal(qrPage.data.visitorCodeText, "#9F8E7D");
});
