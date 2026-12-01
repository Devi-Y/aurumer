# 会员群付款（已开启公开收款）

社群商品 `community-365d` 单独使用 `community_orders` 集合，服务端固定 29800 分；旧 `member_orders` 和 `member_entitlements` 不接收群订单或群权益。付款查单仅表示已付款、待添加微信并由工作人员安排入群；365 天从实际入群日起算，不在付款时计时。

2026-11-04 群后台代码已部署至 `aurum-member`，受控测试模式与管理员白名单就绪，负责人已确认个人微信二维码可由另一个微信扫码添加。

2026-11-25 负责人确认将本期 298 元档期顺延至 `2026-12-31T23:59:59+08:00`（北京时间），到期后客户端及服务端均自动停单，不自动续费或跳价，并重新部署 `aurum-member` 生效。

2026-11-26 负责人确认小程序真机核验无误，正式开启公开收款：客户端 `miniprogram/config/community.js` 的 `checkoutEnabled` 置为 `true`；云端 `aurum-member` 环境变量调整为 `WANGCHAO_COMMUNITY_TEST_MODE=false`、`WANGCHAO_COMMUNITY_RELEASE_APPROVED=true`（同时保留 `WANGCHAO_COMMUNITY_CHECKOUT_ENABLED=true`、`WANGCHAO_COMMUNITY_DELIVERY_READY=true` 及管理员白名单）。如需紧急暂停群收款，只需将云端 `WANGCHAO_COMMUNITY_CHECKOUT_ENABLED` 设为 `false` 即可秒级熔断，无需发版。

`community-fulfillment.js` 为独立履约账本，管理员身份使用服务端 OpenID 哈希白名单，默认为空并拒绝访问；已绑定经用户确认的管理微信并验证开发者工具服务端授权，管理页和实际登记仍待手机和真实订单验收。用户页面仅在支付查单通过后显示登记的服务期限。

2026-11-04 已在云环境创建 `community_orders` 和 `community_fulfillments`，通过云端 ACL 查询确认均为 `ADMINONLY`。`aurum-member` 代码已部署并下载复核，无微信身份的伪造管理员请求被拒绝；实际支付查单和事务仍需验收。正式客户端 `checkoutEnabled` 保持 false。服务端 `WANGCHAO_COMMUNITY_TEST_MODE=true`、`WANGCHAO_COMMUNITY_CHECKOUT_ENABLED=true`、`WANGCHAO_COMMUNITY_DELIVERY_READY=true`，仅允许 `WANGCHAO_COMMUNITY_TEST_OPENID_HASHES` 中经负责人确认的单个账号；`WANGCHAO_COMMUNITY_RELEASE_APPROVED=false`。开发者工具该账号只读状态返回 `checkoutReady=true` 且无订单；其他账号受限目前只经本地测试，未做其他微信实测。本期 298 元有效至 2026-11-30 23:59:59（北京时间），过期后服务端不接受新单。上述配置仅为受控测试，真实验收完成前不能视为可对外收款。

2026-11-04 在独立副本验证后更新本地锁文件：`follow-redirects` 1.16.0→1.16.2、`qs` 6.15.3→6.17.1；SDK 加载及数据库查询构造烟测通过，审计从 6 高危/1 中危降至 5 高危/0 中危。剩余问题仍来自 `wx-server-sdk` 传递依赖；不能将烟测当作云支付或线上运行验收。

成功通知收到后服务端再次向微信查单；用户进入或返回群页以及点击刷新时也会查单。云端已核实群专属 `community-order-reconcile` 和原 `member-order-reconcile` 两个定时触发器存在；群任务每小时第 5、20、35、50 分执行。手动触发空集合返回成功，未涉及真实订单；分页、失败恢复和支付查询仍需云端验收。订单量大时完整扫描可能超过 15 分钟，不是实时到账保证。

查询失败时二维码隐藏，可刷新或联系客服。过期未付款订单的关单与复查逻辑已本地实现，由 `WANGCHAO_COMMUNITY_CLOSE_ORDER_ENABLED` 独立控制且默认关闭；微信非成功状态返回字段和实际关单权限仍需真实环境验证，不能宣称已实现可靠自助重试。下单结果不明且微信查不到订单仍需人工核对。退款查单进入人工复核，不能自动判断退款金额。订单需按隐私说明保管，日志和客服沟通勿暴露 OpenID、完整支付凭证或密钥。

2026-11-29 负责人确认：本期 298 元/年至 `2026-12-31T23:59:59+08:00`，之后统一 365 元/年（不再停单）。服务端 `community-purchase.js` 的 `priceFenAt` 按下单时间定价（29800 / 36500 分），订单核验、管理员与履约校验均接受这两档；已重新部署 `aurum-member`。客户端展示“距涨价至 ¥365”倒计时，不再展示原价/立省。

2026-12-01 负责人确认：会员群启用阶梯涨价与真实累计付费人数展示——原价 29,800 元/人/年，第 1 位入群享 0.1 折创始地板价 298 元/人/年；每成功下单付款 1 人，价格立刻上涨 100 元（298 元 → 398 元 → 498 元…以此类推，封顶 29,800 元/人/年）。服务端 `community-purchase.js` 的 `stepPriceFen(paidCount)` 实时统计 `community_orders` 中已核验 `paid` 单数定价，若存在跳档前的未付收银台单则自动关单并按最新阶梯价重建；订单核验、管理员查单与入群履约校验同步兼容全部阶梯价档位。
