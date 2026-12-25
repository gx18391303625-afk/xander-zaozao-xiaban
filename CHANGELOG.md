# 更新记录

## 2.12.0 — 2026-12-25

- 档案总览可传 `asOf` 查询当天已生效的成本和其他事实。未指定时沿用 UTC 日期。预录未来报价不会改变当期成本。待办、近期操作和实验仍显示当前记录。
- 成本表工具默认只预览。确认后显式传入 `dryRun=false` 才写入档案。导入成本表时拦截去空格后的重名列和错位行。报表预处理兼容 Python 3.9 的文件写入。
- 收支核算区分空白、实际零、估算和历史待核金额。核心成本缺失时只报小计。补货区分安全库存天数未填和明确为零，修正小数日销量导致的提前断货误报。
- 广告复核依据报表时间判断归因是否已齐。同一份旧文件不会因查看日期改变而自动成熟。旧文件没有足够时间证据时，请重新申请并下载。收取 SP 指定站点报告时核对原始站点。修复广告后贡献恰好达到利润底线时的误报。
- Listing 完整短语在每个字段内单独核对，跨字段仅计散词覆盖。补货说明统一美国站先装箱入仓范围。
- 升级后重新连接 Xander 服务，确认状态显示 2.12.0。原有四项总权限与逐项审批流程保持不变。

## 2.11.0 — 2026-11-17

- 用户授权收敛为广告、链接、FBA 货件、紫鸟四个总开关，统一 DSH、原网页和终端入口。广告整组包含 23 种操作，链接 6 种，FBA 与紫鸟各 1 种；原操作 ID 继续用于精确提案、执行门禁和审计，不再作为公开子开关。
- 保留苹果风格按钮；开启或关闭前展示完整授权范围。旧细分权限混合时明确显示“部分开启”并保留原状，由用户选择统一开或关；读取与升级不迁移、不自动扩权。用户确认后整组一次原子保存并记录包含成员和逐项变化的审计。
- 两端状态版本包含完整操作授权向量；原网页补齐严格布尔、四 ID 白名单、预期版本及冲突回读。两 Host 必须收到 `masters-v1` 协议标识，拒绝旧细开关页面单击整组授权。撤回六类折叠方案，取消一键全开入口，保留终端 all-off 安全停权。精确提案审批、费用单独批准和结果未知不重发的边界不变。
- 安装包排除技能回归生成的 `__pycache__` 与 `.pyc/.pyo`，保留 Python 源码；增加实际 npm 打包规则的隔离回归，避免将本机解释器缓存一起分发。
- 发布前验证：626 项 Node 与 413 项完整技能 Python 回归通过，独立安全／UX 源码审查无剩余 P0/P1；已观察到 Desktop 深色四总开关静态呈现，未代用户切换真实权限或执行亚马逊写入。升级后须完整重启 DSH／MCP，并重新打开原网页面板，避免旧进程／页面缓存；静态截图不代表已验证真实授权提交。

## 2.10.0 — 2026-11-16

- DSH 专属功能：最低 DSH 版本提高到 `^0.2.2-rc.3`，设置页已在 Desktop `0.2.2-rc.3` 验证。仍为同一多宿主包，Claude / Codex 保留原有 MCP 与终端面板入口，不加载 DSH 前端。
- DSH 新增「设置 → Xander」原生能力开关页：苹果系统风格滑动开关、分组卡片、搜索、深浅色主题和保存回读反馈。与原网页共用状态及审计；完整面板按需另开，不搬运业务页、不重置原有开关。
- 原生开关桥限制已认证的 owner 浏览器，检查 CSRF、严格布尔参数与旧版本冲突；无开关写工具或 session command，无一键全开。该门禁不宣称能防御同源脚本或同机任意代码；所有开关仍由用户本人决定。
- 完整网页入口适配 Desktop 外部浏览器打开，并保留弹窗受限时的普通链接；原面板监听失败改为可捕获的 Promise 拒绝，不再因异步抛错影响共享 DSH Host，端口冲突回退前清理旧监听器。
- 验证：592 项 Node 回归与全部技能 Python 回归通过；真实 Desktop 检查深浅色与搜索。未代用户改变任何真实开关或执行亚马逊写入。

- 版本号只认 `package.json`：新增 `scripts/sync-version.mjs`，`npm version patch|minor|major` 会自动同步 `plugin.json`、Claude/Codex 清单与 README、DSH 文档里的固定版本来源；`npm run check:version` 只检查。
- 发布前必须通过测试：新增 CI（推送 main 与 PR 时运行版本一致检查、`npm test`、技能 Python 回归测试 `npm run test:py`）；打标签发布时先跑同一套 CI，并核对标签与 `package.json` 版本一致，否则不发布。发布用的 npm 固定为 11.21.1，不再用 `latest`。
- 新增广告经济线一致性测试：MCP 快速计算器（`lib/calc.js`）与技能完整模型（`calculate_ad_economics.py`，策略包校验也用它）在同样输入下，盈亏平衡/目标 ACoS 与 CPC 必须一致，防止两边口径漂移。两者职责不同（快速单件线 vs. 含促销/Vine/库存的完整模型），都保留。
- README 安全说明改准确：默认“对话审批”靠 AI 遵守流程；开关与提案是本机文件，AI 若有终端/改文件权限，技术上能绕过。补充 Claude Code 禁止 AI 改数据目录的权限配置、Codex 沙箱建议，以及何时临时切到“面板审批”。默认审批方式不变。

## 2.9.2 — 2026-11-16

- 统一版本号：`package.json`、`plugin.json`、Claude 与 Codex 插件清单四处清单以及 DSH 接入文档、README 固定版本来源全部对齐到 2.9.2。npm 2.9.1 发布包里 `plugin.json` 仍是 2.9.0，本版修正该不一致。
- 新增 npm 自动发布：打 `v*` 标签即由 GitHub Actions 以 Trusted Publishing（OIDC，无 token）发布，并附带 SLSA provenance 与 GitHub Release 安装包、校验值。
- 固定版本来源更新为 `v2.9.2`；GitHub Release 附件改为随标签自动生成。功能与 2.9.0 / 2.9.1 一致，无行为改动。

## 2.9.1 — 2026-11-14

- 接入 npm 自动发布链路（Trusted Publishing + GitHub Actions），并首次由 CI 发布验证；仅发布流程变化，无功能改动。

## 2.9.0 — 2026-11-08

- 新增长期规则：记档案时 `kind=rule` 记用户定下的口径、偏好和红线（如“先排除站外促销订单再判断站内表现”），每次读档案都会全部带上，不再被大量进度流水挤掉；用户撤销时用 `action=done` 停用。
- 档案概览按类型拆开返回：`rules`、`openTodos`、`openNotes`（只含普通备注）、`recentDecisions`、`recentProgress`（只带最近 5 条）和 `memoryCounts`（各类总数，方便知道哪些没带上）。
- 新增 `xander_archive_notes`：按类型、SKU、关键词查更早的决策、进度、待办和规则，从新到旧，可翻页。
- 四处版本号（package.json、plugin.json、Claude 与 Codex 插件清单）和 DSH 文档对齐到 2.9.0。

## 2.8.1 — 2026-11-08

- 修复改图提案永远停在 `AWAITING_READBACK`：图片回读原来用原始 URL 字符串严格比对，而 Amazon 会把卖家提交的图片换成自家 CDN 地址（`m.media-amazon.com`），签名参数也会过期，两边的字符串天然不可能相等，提案于是既不成功也不失败地一直挂着（本机实测 7 份，最早 10-26）。
- 回读改为按“稳定图片标识”比对：`hostname + 解码后的 pathname`，忽略签名与缓存参数、忽略 `+` / `%2B` 等百分号编码差异，并在同一属性内按无序集合比较；提交的本身就是 Amazon 自家图片地址时不会被换托管，差异就是真差异，报 `MISMATCH`。
- 卖家自有地址（S3 等）被换托管后接口层无法证明：新增收尾状态 `IMAGE_CONTRIBUTION_SUBMITTED`（已受理、需零售页核验），不再无限等待；该状态可继续用 `xander_verify_change` 复查，也不阻塞同目标的后续提案。属性级 ERROR 仍按 `AWAITING_READBACK` 处理，不冒充收尾。
- `check()` 的“图片与当前贡献一致，不需要修改”同样改用标识比对，重复提交同一张图不会再生成提案。
- 状态词白话表、`docs/v2.3-features.md` 关键状态表补 `IMAGE_CONTRIBUTION_SUBMITTED`。
- 验证：`node --test test/*.test.js` 全绿（含新增 8 个用例：编码/签名归一、换托管收尾、同源差异判 MISMATCH、未知结果优先、聚合状态优先级）。未在真实账户上重新提交任何图片；存量 8 份待核验提案只核验不重发。

## 2.8.0 — 2026-11-07

2.7.0 未单独打标签发布，本版同时包含 2.7.0 的「亚马逊运营」DSH 预设。

- 记忆升级：`xander_archive_overview` 一次返回事实、未完成待办、最近决策（含已完成）、本店最近真正执行过的改动（原值→新值和理由，来自提案记录）、实验卡与到期待复盘提醒；支持只传 ASIN（按档案登记反查 SKU）。总协调技能要求开工前先说明“上次做到哪了”。
- `xander_change_log` 支持按店铺过滤。
- 新增只读 `xander_ads_report_rows`：把 collect 下载的日维度广告报表按活动/广告组/投放/搜索词/广告位/推广商品，在当前和基准窗口内本地汇总，直接生成 `xander_review_ad_performance` 的输入，不再靠 AI 手工抄数。缺失指标保持 null；按申请窗口判断覆盖、按 profile 时区判断归因成熟；v1 口径未核实时标 unknown，可用带来源的 `basisOverride` 明确。广告报表下载时会在旁边写一份 `.meta.json` 记录申请窗口。
- 技能文档瘦身：广告、Listing、竞品、关键词四个模块的 SKILL.md 从约 48KB 压到约 16KB（全部 7 个入口从 67.6KB 到 36.1KB），只保留路由表、中文底线和收尾。原正文逐字移到各模块 `references/core-rules.md`，在出正式方案/发布包/执行改动/声称 READY 前要求完整读取，规则未删改；全部链接已校验，无断链、无孤立参考。
- 更正 `ads.js` 注释：官方 `QueryTargetRequest.maxResults` 上限为 5000，列表仍保守每页取 1000（行为不变）。
- 修复失败/取消的报表在 12 小时内被同参数请求反复复用：卖家报表 `FATAL`/`CANCELLED`、广告报表 `FAILED` 在 collect 时会从复用索引中移除。`xander_spapi_report` 与 `xander_ads_report` 新增 `fresh=true`，刚改完竞价/价格或需要当前快照时可跳过复用。
- 修复广告 v1 报表在读不到账户站点映射时把所有行当“未知站点”丢掉、返回看似 0 行的结果；现在直接报错并提示用同一 reportId 重新 collect。
- 卖家报表按文件内容判断 JSON/TSV，`GET_SALES_AND_TRAFFIC_REPORT` 等不再被存成 `.tsv`。
- 修复 CSV 成本表预览（dryRun）也会写入产品表；产品登记移到正式导入的同一事务里。
- `xander_archive_note` 标记完成时核对店铺与编号，不存在的编号会报错，不再误报成功。
- 档案库连接设置 `busy_timeout`，多进程同时写入时等待而不是立即报 database is locked。

## 2.7.0 — 2026-11-06

- 新增 DSH 专属「亚马逊运营」agent 预设（行 id `preset-amazon`，预设 id `amazon`，界面显示「亚马逊运营」）。persona 里写死三件事：新会话第一个动作调用 `xander_status`；任何亚马逊话题——即使完全没提 Xander——先加载 `xander-operations` 技能、再按它的路由表加载模块技能、最后用 `xander_*` 取真实数据作答；改后台只走 `xander_prepare_change` → 用户对那一份提案明确批准 → `xander_execute_change` → 回读。
- 预设的插件条目与 shipped `preset-standard` 同名同序（21 条），所以选它不减少任何能力：subagent、subagent_fork、workflow、计划模式、goal、todo、schedule、web、plugin_manager 全在，差别只有 persona。
- 只新增一条预设声明：不挂载第二份 Xander Host 实例，不改工具、写入开关、审批方式、档案或已存提案；默认预设仍是 `standard`，是否选它由用户决定。已有会话不会切换预设，需新开会话才生效。
- 验证范围：DSH 回归测试通过；预设 YAML 结构与 `preset-standard` 的条目逐项对照已核对，`preset-amazon` 在 Desktop profile 中为 active。未在真实会话中验证触发效果，未改动任何 Amazon 账户。

## 2.6.0 — 2026-11-06

- 新增只读 `xander_review_ad_performance`：重算同口径报表指标，分解成熟点击归因窗口的 ACoS 变化，结合匹配贡献、利润底线、库存和销售窗口生成具体复核待办。输入来源仍由运营模块核实；工具不宣称因果、盈利增量或执行授权。
- 零/未知、未成熟归因、混合广告产品及观看归因分开处理；单行花费/零售销售额不冒充全广告 TACoS。清货日销仅作为明确零期末库存假设的情景。
- 修复经营诊断只能绑定一份样本的问题：每动作可有独立 `sampleCheck`，保留旧根级输入兼容，拒绝跨对象借用样本。
- 广告技能增加证据到具体行动的短路径，区分经营原因与广告原因、实际 CPC 与基础竞价、实验单位与共享详情页污染。精确标量变更不再强制完整策略包，仍沿现有审批和回读合同。
- 验证使用合成场景和隔离测试；不代表真实投放收益已改善。未修改广告写入开关、Amazon 账户或云端独立服务。

## 2.5.6 — 2026-11-05

- Fix approved proposals failing integrity after a save/load round trip. `canonical()` renders `undefined` as `null` while `JSON.stringify` drops the key, so any item holding `undefined` (e.g. ziniao step fields `url`/`selector`/`text`) hashed differently once reloaded; every `ziniao.control` proposal was rejected with "提案内容完整性/哈希校验失败". The hash is now taken over the exact persisted JSON form.
- Add a `clickText` step action to `ziniao.control` for controls without a stable selector. Amazon Ads' budget-cap "保存" button has only a hashed class, and clicking the radio alone does not persist; the restore flow now clicks the radio and then the button by visible text.
- Live-verified 2026-11-05: console campaign-level restored at 15:07Z with 25% rollover untouched, after a save-button click. No change to campaign budgets, bids or SB/SD.
- Add regression tests for the hash round trip and for `clickText` validation.

## 2.5.5 — 2026-11-04

- Fix a reporting trap in `xander_ads_account_budget`: Profiles API has no budget-mode field, so after switching the console back to "使用广告活动级别预算" the stored `dailyBudget` is both stale and mode-blind (live case: after the console switched to campaign-level, GET kept returning 1 for about ten minutes and then settled on 21000000, the API maximum, i.e. no cap). The read now exposes `storedDailyBudget` and `budgetModeProven: false`, and labels the profile amount as a stored value rather than the effective cap.
- Keep `old`/readback semantics unchanged: the stored amount is still exactly what a positive-amount PUT overwrites, so proposals and stale-readback handling behave as before. No new write path, no cap removal, no change to campaign budgets, bids, rollover or SB/SD.
- Document that neither the amount nor a zero-vs-positive difference proves the console mode (zero is rejected), that a stale GET can trail the console by about ten minutes, and that mode must be verified on the console page.

## 2.5.4 — 2026-11-04

- Add narrowly scoped local reconciliation for successful SP account-budget writes independently observed in Ziniao and then rolled back to the original amount. Preserve the proposal hash and original execution history; append evidence and use a distinct terminal state rather than falsely reporting current API verification.
- Require both console observation references, explicit confirmation, recent rollback observation, unchanged profile identity and a fresh matching API read. Unknown/failed writes, dry runs and arbitrary values cannot unlock mutations. Original closed requests remain non-replayable.
- Ziniao read-only snapshots can wait for a SPA control and expose radio/checkbox/number state plus observation time; password/text inputs are excluded.
- Fix the stale pending-record deadlock without changing any Amazon advertising setting or weakening other unresolved-write guards.


## 2.5.3 — 2026-11-04

- Add read-only `xander_ads_account_budget` and separately gated `ads.sp.account.budget` for US/NA seller SP account positive budget amounts through the official Profiles API. Requests contain only profileId and dailyBudget; other ad settings are untouched.
- Reject zero locally after the US API rejected it (minimum USD1). Removing an account cap remains unsupported; do not substitute a large number or migrate a full dayparting schedule on that assumption.
- Preserve pending status when a successful write is followed by stale Profiles reads, block unresolved resubmission, and validate profile/seller/currency/region bindings before execution.
- Add 16 synthetic contract/proposal safety tests; live positive-amount write was independently confirmed on the console and returned to the original USD1 test state. No claim of an API-only cap-removal or scheduling solution.


## 2.5.2（2026-11-04）紫鸟 WebDriver 打开店铺失败修复

- 修复 `ziniao.control` 与 `xander_ziniao_snapshot` 一律失败于「无权限操作 错误码：102」的问题。根因是 `startBrowser` 同时传了 `browserOauth` 与 `browserId`，而紫鸟在两者并存时**优先使用 `browserId`**；`getBrowserList` 返回的 `browserOauth` 是加密店铺标识，被当作明文店铺 ID 传入后被判定为无效，紫鸟返回 102。现在只传 `browserOauth`。
- 实测：修复后 `startBrowser` 返回 `statusCode 0` 与 `debuggingPort`，可通过 CDP 正常导航并读取卖家后台页面。仅验证了读取与导航，未验证真实业务写入。
- 文档补充排障前提：紫鸟须以 `--run_type=web_driver --ipc_type=http --port=<端口>` 启动（macOS 用 `open -a ... --args`），启动前需关闭紫鸟主进程并清理 `instances/<userdir>/custom-lockfile`，否则客户端会因残留锁静默退出；本地端口每次重启可能变化，配置文件里的端口必须与启动参数一致。

## 2.5.1（2026-10-31）DSH 原生插件适配

- 同一根包新增 DeepSeek Harness（DSH）bundle、原生 Host 入口、名称/说明/图标导出；固定版本来源见 [DSH 接入指南](<docs/dsh.md>)。保留 Claude / Codex 原有 MCP 与安装入口，不另起 Xander MCP 子进程。
- 直接复用 33 个 `xander_*` handler 和 7 个包内技能，保留原模型侧名称、描述、参数与审批安全链；所有工具按互斥执行，停止时等待已开始的调用收敛，不把取消当成撤回或自动重发的理由。
- 单实例 Host 挂载避免多个预设争用数据库；停用时先注销工具、等待调用结束，再关闭本地数据库。库导入不再覆盖宿主的全局警告处理函数，SQLite 警告过滤仅留在独立 MCP 入口。
- 补充本地/公开版本安装、凭证存在性检查、技能同名覆盖、更新卸载、市场审核与真实业务验证边界；修正“所有数据绝不离开本机”的过度表述。
- 包含 main 分支已有的 2.5 经营诊断与行动复盘能力，见 [2.5 功能说明](<docs/v2.5-features.md>)。安装不会开启权限或重置既有开关、审批方式、演练模式、配置与档案。
- 新增 11 项 DSH 回归，覆盖 MCP 兼容文本投影、取消/排空、导入副作用、注册回滚、单实例保护、资源及版本同步；发布前对精确提交运行完整测试与隔离打包验证。验证不代表已执行真实 Amazon 业务写入，也不代表已获市场收录。

## 2.4.4（2026-10-28）报表复用与本机同步校验

- 报表缓存按最终请求内容、账户、区域和站点区分，覆盖 v1 自定义字段与 v3 预设/配置；重新绑定广告 profile 时重新解析广告主账户，旧缓存不会冒充新口径。
- 复用结果保留原请求的字段、站点和提示，并明确原回执状态需要通过 collect 更新；无效配置先校验，不由旧缓存掩盖。
- 新增可选本机同步脚本：跟随 Git 配置的上游，仅快进更新；刷新 Codex 插件目录后安装并核对文件，记录失败原因及上次成功信息。
- 同步器保留正在运行的 MCP/宿主进程，将文件安装与会话重载分开记录；配置、安装和网络失败通过本机状态与去重通知提示。部署方法见 [本机插件同步](docs/plugin-sync.md)。

## 2.4.3（2026-10-28）报表复用缓存键修复

- 修复 v1 报表 12 小时复用缓存键：原键只记录 `preset` 名称，不含预设实际解析出的字段。预设字段一改（例如 2.4.1 给 `campaigns_summary` 补 `date.value`），升级后 12 小时内仍会复用到旧口径的报表，看起来像新数据。现在键里带上解析后的字段列表。
- 新增回归测试：同参数确实复用；预设字段变化后必须重新申请，不能复用。
- 全量 349 项测试通过。

## 2.4.2（2026-10-28）同步广告报表汇总说明

- 修正技能文档对 `campaigns_summary` 的描述：返回按天、按活动的行，期间总计需要调用方聚合；广告技能入口同步提示。
- 明确账户/站点、广告产品、活动和币种分组，核对日期覆盖和统计口径，避免重复计算重叠报表；期间比率由汇总后的分子、分母重算。
- 本次仅更新技能文档与版本元数据，报表接口实现沿用 2.4.1。

## 2.4.1（2026-10-28）广告 v1 报表预设字段修复

- 修复 v1 报表申请被亚马逊拒绝（400006）：`fields` 里带了 `advertiserAccount.entityId` 就必须同时带 `advertiserAccount.id`。三个预设（`campaigns`、`ad_groups`、`campaigns_summary`）已补齐；自定义 `fields` 只写 entityId 时也会自动补上，不再需要调用方自己记住这条约束。
- 修复 `campaigns_summary` 缺时间维度导致的 400016：亚马逊要求 `fields` 恰好包含一个 `date.*` 维度，该预设已加入 `date.value`。**语义变化**：它现在返回按天的行，期间汇总需要调用方自行聚合。
- 新增回归测试，锁定「entityId 与 advertiserAccount.id 成对出现」和「每个预设恰好一个时间维度」两条约束。
- 验证：真实 Ads API 上 `campaigns` 与 `campaigns_summary` 均成功申请报表；全量 348 项测试通过。

## 2.4.0 — 美国站 FBA 入仓流程

- 新增 FBA 专用只读工具：计划、商品、装箱/分仓/运输方案、货件、箱子/托盘、窗口及异步操作；核对站点、归属与完整分页。
- 实现美国站先装箱流程的 11 类异步动作，以及审批后的箱唛/提单获取。每份提案只做一个动作，默认单独开关，不随一键全开。
- 分仓费用、运输报价/承运商、货件分配、箱规和托盘逐项批准、提交一次、独立回读；合作承运扣费确认与候选报价分开。
- 创建及流程超时/408/409/5xx/缺回执保留防重，卖家绑定变化拒绝执行；短时 PDF 地址不写日志，文件私有保存与校验，下载失败不自动生成第二次。
- 修正“FBA v0 全下线”的文档：主要流程用 2024-03-20，labels/billOfLading 保留专用 v0 端点；API 箱唛下载不宣称 READY_TO_SHIP 或实际发运。
- 官方字段按固定 OpenAPI 校验，合成回归覆盖流程、异步恢复、费用变化和文档；真实账户仅做读取验证，没有创建货件或确认费用。

## 2.3.9（2026-10-27）A+ 视频校验与内容回读

- 按官方组件类型识别普通图片与 Premium 视频；图片仍须有效 `uploadDestinationId`，视频须有效 `videoMediaId` / `imageMediaId`。兼容现有视频文档省略裁剪或回读 `imageCropSpecification: null`，保留 Amazon 官方内容与 ASIN 校验。
- A+ 回读仅对已知可选字段的缺失/null，以及上述视频裁剪例外进行等价比较。媒体引用、文字、裁剪数值、模块和数组顺序、未知字段及完整 ASIN 集合仍严格核对；保留原始 JSON、已批准请求和提案哈希。
- 校验响应必须包含有效 errors 数组；官方错误、送审警告、无 ASIN 关联、已经 SUBMITTED / APPROVED 的文档继续阻止送审。未改动开关审批、执行一次或未知结果只核验流程。
- 新增脱敏模拟回归，并使用本机保存的历史回读做离线复现；没有更新、关联或重新提交任何真实 A+。

## 2.3.8（2026-10-26）SP 活动单字段改名

- 新增独立、默认关闭的 `ads.sp.campaign.name` 开关，支持已开启或暂停的美国单站点 SP 活动改名，沿用精确提案、面板审批、执行一次和独立回读流程。
- 实时检查 US / USD profile、区域、活动 ID、广告类型和站点范围；批准后旧名称、绑定或活动状态变化时阻止提交。名称采用本地 1–256 字符保护上限，拒绝空名称、控制字符及混入其他字段的请求。
- 写入 body 仅包含 `campaignId` 和 `name`，保留其他设置；严格分类单项回执，结果不明时按 profile 和活动 ID 阻止跨提案重发，HTTP 408/409 不误判明确失败。新增匿名回归覆盖暂停保留、单字段请求、授权、旧值变化和故障恢复。
- 未修改广告策略技能；安装不会自动开启新开关或批准改名提案。

## 2.3.7（2026-10-26）面板资源容错与组合预算回读

- 面板启动时保存同版本页面快照；运行期间即使安装目录被清理，页面和已加载的服务仍可继续使用。页面从启动起就缺失时返回友好的 503 提示，恢复资源后可重试；非法请求 URL 不再导致进程退出。
- 修正取消组合预算上限后的回读：仅对 `NO_CAP` 清除的 `amount/startDate/endDate`，兼容 Amazon 省略字段或返回 null。残留金额/日期、币种、policy、其他批准字段及活动影响范围仍须核对，不放宽通用空值比较。
- 已提交提案只需调用 `xander_verify_change` 重新核验，不重新执行。保留原提交回执，由核验流程记录结果。
- 新增独立临时面板故障回归和匿名组合回读样例；升级不自动重启正在审批的面板。页面快照保护在从本版重新启动后生效，旧进程需在当前操作完成后再换版。

## 2.3.6（2026-10-26）修复版本识别

- 保留 2.3.5 的投资组合分页修复；修正 2.3.5 发布后 MCP、CLI 和面板仍报告旧版本的问题。
- 运行时统一从 `package.json` 读取版本，增加 MCP 握手、状态及兼容清单的一致性断言，避免重复维护版本常量造成漂移。

## 2.3.5（2026-10-26）投资组合查询分页修复

- 修复投资组合编辑（包括取消累计预算上限 `NO_CAP`）因 SB 查询每页请求 1000 条而被 Amazon 拒绝的问题：SB 每页最多 100，SP 保留每页最多 1000，SD 保留每页 100。
- 活动、广告组和广告查询共用按广告类型限制页长的参数构造；普通列表及 SP 创建、广告位回读复用同一入口，保留筛选条件、小页长查询和分页令牌。
- 组合预算提案继续完整核验 SP/SB/SD 范围；后续页失败、分页循环或结果不完整时拒绝提案，不忽略广告类型，也不改变活动归属。
- 增加合成数据回归，覆盖 SB 100 条跨页、SP 1000 条跨页、SD 跨页及续页失败。广告策略技能、用户开关、限制、审批方式和凭据不变。

## 2.3.4（2026-10-26）竞品证据记录检查

- 新增统一的本地证据检查入口，按需检查评论、报价和时间线；未检查部分明确列出，局部缺证不阻断无关分析，检查通过不替代研究完成或账户授权。
- 评论按站点与原评 ID 去重，分开宿主页面和评论所属变体，区分登录受限、解析失败与真实空样本；保留后续正常编辑，发现身份冲突，不把 AI 摘要/A+ 证言算成原评。
- 报价保留普通价、Prime 价、参考价、优惠资格和套装单位；阻止重复扣券与自动叠加。每只展示价不能逆推精确套价或直接核算整套优惠，整套均摊价保留未舍入值和用途说明。
- 时间线分别记录实际变更、首次观察和后续窗口；检查身份、口径、时序及来源依赖，阻止不同型号拼接历史或以完整日期代替效果/因果验证。
- 将相关技能和参考中的重复要求集中到一份检查契约；保留旧评分门槛及窄任务范围。新增匿名化回归样例，包含 24 次评论展示去重为 8 条、目标变体样本为 0 的案例。
- 全部 589 项回归通过（新增 99 项），另用本次研究元数据回放验证。新增功能是本地记录检查，无新 MCP 写入能力。

## 2.3.3（2026-10-26）季节品共同决策与复盘

- 将市场需求、链接验证、库存与现金约束接到同一次运营决策：放大条件须同时满足，停止条件优先，未知数据不得当作通过。
- 测试计划检查剩余有效销售窗口与可判读时间；季末处理同时检查库存消化速度、允许残量、回款及价格/促销变动后的经济线。
- 总协调、广告、补货与利润按需引用同一套复盘要求，复用已有阶段、证据和决策规则；补充多件装广告承受力及 CPC 计费解释。
- 本版更新技能判断与复盘要求；未新增自动阶段识别、自动条件求值或后台调价投放功能，现有写入授权流程保持不变。

## 2.3.2（2026-10-25）广告约束、计算与执行复核

- 独立分析和单独经济线计算仍须保留已有经营上下文、利润底线及词库资格；阶段释放核对真实阶段与证据，显式未知字段不能悄悄丢失。
- 快速广告经济线修复分摊成本提前舍入造成的 CPC 偏高；拒绝非法数字、矛盾成本声明及超出收入的退款损失，单独填写的风险缓冲也纳入计算，利润底线耗尽广告空间时明确阻断。
- 关键词完整分页查重、稳定身份防重、完整回读；兼容旧版被误记为失败的缺 ID 回执。账户 profile 改绑后阻止旧提案跨账户执行或核验。
- SP 多步创建遇到不完整或含糊回执时停止，未知结果不能重发；缺少关键设置不能误报回读一致。关键词批准表显示实际启用状态。
- SP 竞价策略按实际执行器能力校验，已有 RULE_BASED 保留合法兼容；修正冻结选品的交回路径、组合操作范围及新建状态说明。
- 新品受控学习流程继续保留；分时预算不等于分时竞价，本版没有新增自动分时 bid 排程。原店铺连接、档案、审批方式、开关和演练设置保持不变。
- 最终 490 项回归通过，较 2.3.1 新增 54 项；另有 1,004 个经济案例、7,028 个结果字段与 Python Decimal 对照一致。业务写入仅使用合成接口验证。

## 2.3.1（2026-10-23）Item Highlights 完整支持

- Listing 亮点映射 `title_differentiation`，接通读取、准备、真实 PTD 与 VALIDATION_PREVIEW、审批执行和独立回读。
- 仅修改已批准的站点与语言，保留其他属性实例；完整快照和语言加入提案哈希，执行前检查并发变化，兼容已有提案。
- 相同内容不生成提案；预校验拒绝、演练、提交接受与接口回读分别报告；演练不会发送正式 PATCH。
- 补齐 Codex 兼容 MCP 入口；保持插件身份、现有开关、审批、连接和凭据。
- 新增 32 项 Listing 回归测试，覆盖真实政策错误、schema 边界、面板审批、演练、模拟提交及不明结果回读。

## 2.3.0（2026-10-23）六项运营能力与可恢复审批

- SP 新建活动、广告组、广告商品（默认暂停）；竞价策略和广告位加价，保留未修改设置。
- SP 预算规则创建/修改/活动关联/解除；投资组合创建/预算编辑/活动归属。使用各自官方专用接口。
- Listing 主图/附图按实时 Product Type Definitions 校验，执行前再次预览；分别报告贡献接受与回读，不冒充零售页面更新。
- A+ 创建/编辑、完整 ASIN 关联、资格校验和提交审核。草稿、审核、批准和发布记录分别报告，审核查询缓存跨重启保留。
- 优惠券/促销的本地准备、校验、人工或宿主电脑操控交接；接入官方 Promotions v2025-12-01 的三个只读操作。没有公开写接口，面板明确“需网页提交”，不依赖紫鸟。
- 新增开关默认关闭；保留现有连接、设置、钥匙串、档案库和备份。逐步持久化回执，跨提案创建去重、店铺执行锁、哈希重验、进程中断恢复；未知结果不重发，暂读旧值不判失败。
- 新增官方合约、部分成功、丢失回执、并发、哈希变化和交接无写入等测试。未执行真实 Amazon 新增业务写入。范围与示例见 [使用说明](docs/v2.3-features.md)。

## 2.2.0（2026-10-23）逻辑体检后的修复

**选品冻结**：选品之后做成独立插件。Listing、关键词、广告、补货不再要求选品阶段的 ID，缺了不报错、不让 AI 编造；其他上游 ID 缺失仍要写明原因。

**算得更准**
- 快速计算器重写：广告经济线支持含税站点（利润率按不含税净额）、退款损失、风险缓冲、金额与比例底线取严，CPC 向下取整；可选成本没给会标“偏乐观”。补货改为逐日推演：到货前卖不出的量不再被重复补回，窗口中途到货也逐天检查。利润桥把退款列为核心项，“额外付费”不再重复扣。
- 广告经济线 Python 计算器：拼错的字段名直接报错并提示正确写法（以前会被悄悄当 0）；新增“只算经济线”模式，不再被缺库存数据卡住；“确认不适用”的成本不再算进假设为 0 的清单；中文内容不再被误判为占位符。

**数据不混**
- 全球广告账户的 v1 报表按站点拆开，只保留你问的那个站，其他站点另存文件，避免英镑欧元相加。
- 改 Listing 时，语言标签按站点自动取（英国 en_GB、德国 de_DE、日本 ja_JP……），不再默认 en_US。
- 大份卖家报表边下载边解压写盘，不会撑爆内存；下载中断不会留下半截文件。

**结论更稳**
- 竞品机会排序：没写依据或证据 ID 的只能“待验证”；置信度低最高“辅助”、未知最高“待验证”；先按决策档位再按分数排序。
- Listing 接收上游词库时，角色被拦截却标了可用的词直接报冲突。
- 同词点击率/转化率对标只归竞品模块，广告模块只接收结论。
- 词库前台验证默认轻量（核心词+争议词，只看首页）；没浏览器时记为缺口而不是中断。
- 新增状态词白话对照，所有英文状态都配一句中文解释。
- 利润日常预估改为插件通用流程。

## 2.1.0（2026-10-23）全部换成最新接口

- 广告管理 SP/SB 迁到 **Amazon Ads API v1 统一接口**（`/adsApi/v1/query|update|create/...`），按官方 OpenAPI 规范：统一 POST、`Amazon-Ads-ClientId` 头、竞价 `bid.bid` / `bid.defaultBid`、预算 `budgets[].budgetValue.monetaryBudgetValue.monetaryBudget.value`；关键词、否定词、商品投放统一为 targets。
- 新增 SB 投放竞价、开/停；新增活动级否定关键词。旧操作名（如 `ads.sp.keyword.bid` + keywordId）自动转换。
- 广告报表改用 **Reporting API v1**（自动查找并缓存广告主账户 ID）；搜索词/投放/推广商品报表的 v1 字段官方未公开，暂自动用 v3 并标注 2027-06-30 关停日期。
- SP-API 订单改用 **Orders v2026-01-01**、财务改用 **Finances v2024-06-19**、入库改用 **Inbound v2024-03-20**；已弃用接口和报表类型直接拒绝并提示新路径。
- 体检新增 v1 统一接口实测；测试增至 40 项。

## 2.0.0（2026-10-23）开源版

- 从私有远程插件改为**完全本地**运行：没有服务商、没有中转服务器，令牌存系统钥匙串。
- 新增接入向导 `xander setup`、体检 `xander doctor`。
- 新增写入开关面板 `xander panel`：逐项开关、一键全开/全关、紫鸟单独开关、安全上限、面板审批、演练模式。
- 新增本地店铺档案库（SQLite）：成本、箱规、交期、认证、决策和待办，带历史版本；可选加密备份到自己的 S3。
- 写入流程：精确提案（哈希 + 有效期）→ 用户批准 → 只执行一次 → 自动回读；执行前重读原值，结果未知不重发。
- 7 个技能精简重写：去掉重复的工具路由段落，修正 `xander_status` / `xander_live_status` 前后矛盾，统一工具名；保留 1.9.0 全部方法论参考文件与脚本。
- 同时适配 Claude Code（`.claude-plugin`）和 Codex（`plugin.json` + `mcp.json` + `.codex-plugin`）。
- 零第三方依赖。
