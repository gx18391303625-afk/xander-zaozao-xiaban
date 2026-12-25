// 暴露给 AI 的全部工具。原则：
// 1. 读数据、算数、写本地档案可以直接用；
// 2. 改亚马逊的东西只能走 prepare → 用户批准 → execute → verify；
// 3. 开关只能看不能拨（拨开关的工具故意不提供）。
import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, getStore } from '../lib/config.js';
import { p, homeDir, ensureHome } from '../lib/paths.js';
import { backendLabel, getSecret } from '../lib/secrets.js';
import { spapi, getListing, requestReport, collectReport } from '../lib/spapi.js';
import { createFbaReader, FBA_READ_RESOURCES } from '../lib/fba-inbound-api.js';
import { listProfiles, listEntities, requestAdsReport, collectAdsReport, ENTITIES, V1_PRESETS, V3_PRESETS, V3_REPORT_SUNSET } from '../lib/ads.js';
import { checkSpapiPath, checkReportType } from '../lib/deprecations.js';
import * as archive from '../lib/archive.js';
import * as calc from '../lib/calc.js';
import { listSwitches } from '../lib/switches.js';
import { prepareChange, executeChange, verifyChange, reconcileAccountBudgetRollback, listProposals, changeLog, recordPromotionReceipt, recentChanges } from '../lib/proposals.js';
import { listExperiments } from '../lib/decision-journal.js';
import { readPromotions } from '../lib/promotions.js';
import { getListingImageRequirements, listAplusDocuments, validateAplusContent, getAplusStatus } from '../lib/ops-content.js';
import { ACCOUNT_BUDGET_OP } from '../lib/ops-ads-account-budget.js';
import { OPS } from '../lib/ops.js';
import * as ziniao from '../lib/ziniao.js';
import { isOn } from '../lib/switches.js';
import { accessToken } from '../lib/lwa.js';
import { marketplaceById, marketplace as mpOf } from '../lib/regions.js';
import { buildDecisionTools } from './decision-tools.js';
import { AD_PERFORMANCE_SCHEMA, reviewAdPerformance } from '../lib/ad-performance.js';
import { adReportRows } from '../lib/ad-report-rows.js';

const MAX_INLINE = 60_000;

// 结果太大时存成文件，只回传路径和开头部分，避免撑爆对话
function out(obj, label = 'result') {
  const text = JSON.stringify(obj, null, 2);
  if (text.length <= MAX_INLINE) return text;
  ensureHome();
  const f = p('exports', `${label}-${Date.now()}.json`);
  fs.writeFileSync(f, text, { mode: 0o600 });
  return JSON.stringify({
    savedTo: f, bytes: text.length,
    note: '数据较大，完整内容已保存到本地文件。请用代码读取该文件计算，不要只看下面的开头部分下结论。',
    head: text.slice(0, 8000),
  }, null, 2);
}

const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const str = (d) => ({ type: 'string', description: d });
const num = (d) => ({ type: 'number', description: d });
const nonnegativeMoney = (d) => ({ ...num(d), minimum: 0 });
const positiveMoney = (d) => ({ ...num(d), exclusiveMinimum: 0 });
const percent = (d) => ({ ...num(d), minimum: 0, maximum: 100 });
const bool = (d) => ({ type: 'boolean', description: d });
const store = str('店铺别名（只接了一个店铺时可省略）');
const mkt = str('站点代码，如 US、UK、DE、JP（省略则用店铺默认站点）');
const READ = { readOnlyHint: true, openWorldHint: true };
const LOCAL_READ = { readOnlyHint: true, openWorldHint: false };
const LOCAL_WRITE = { readOnlyHint: false, destructiveHint: false, openWorldHint: false };

export function buildTools(version) {
  return [
    // ---------------- 状态 ----------------
    {
      name: 'xander_status',
      description: '查看本插件状态：已接入的店铺、各连接是否配置、开关哪些打开、设置、数据目录。每次会话开始先调用一次；check=true 时会实际联网测试令牌。',
      inputSchema: S({ check: bool('是否联网测试每个连接（会花几秒）') }),
      annotations: LOCAL_READ,
      async handler({ check }) {
        const cfg = loadConfig();
        const stores = {};
        for (const [alias, s] of Object.entries(cfg.stores)) {
          const sp = !!getSecret(`spapi:${alias}`);
          const ad = !!getSecret(`ads:${alias}`);
          const row = { region: s.region, sellerId: s.sellerId || null, marketplaces: s.marketplaces, defaultMarketplace: s.defaultMarketplace,
            sellerApi: sp ? '已配置' : '未接入', adsApi: ad ? '已配置' : '未接入', adsProfiles: s.ads?.profiles || {} };
          if (check) {
            if (sp) row.sellerApiCheck = await accessToken(getSecret(`spapi:${alias}`), s.region).then(() => 'OK').catch((e) => e.message);
            if (ad) row.adsApiCheck = await accessToken(getSecret(`ads:${alias}`), s.region).then(() => 'OK').catch((e) => e.message);
          }
          stores[alias] = row;
        }
        const sw = listSwitches();
        return out({
          version, dataDir: homeDir(), secretStore: backendLabel(), stores,
          switchesOn: sw.items.filter((x) => x.on === true).map((x) => `${x.id}（${x.label}）`),
          switchesPartial: sw.items.filter((x) => x.partial).map((x) => ({ id: x.id, label: x.label, enabledOperations: x.enabledOperations, totalOperations: x.totalOperations, note: '部分旧授权保留，不代表全部关闭或整组已授权。' })),
          safetyLimits: sw.limits, settings: cfg.settings,
          ziniao: { configured: !!cfg.ziniao?.enabled, controlSwitchOn: isOn('ziniao.control') },
          cloudBackup: cfg.sync?.enabled ? `S3：${cfg.sync.bucket}` : '未开启',
          sellerSprite: '卖家精灵 MCP 由用户在宿主（Claude/Codex）里单独连接；若工具列表里有它的工具即可使用。',
          hint: Object.keys(stores).length ? null : '还没接入店铺：请引导用户在终端运行 `xander setup`（见 xander-operations/references/setup-guide.md）。',
        });
      },
    },

    // ---------------- 卖家接口（只读） ----------------
    {
      name: 'xander_fba_inbound',
      description: '专用只读查询 FBA 入库计划、商品、箱子、装箱/分仓/运输选项、货件、托盘、送达时段和异步操作状态（Fulfillment Inbound v2024-03-20，需 Amazon Fulfillment 角色）。按店铺区域和所选站点校验计划、货件归属；自动分页，complete=false 不能作为完整范围用于写入审批。选项须已生成，此工具不会替你生成或确认。标签和提单通过 fba.inbound 的 generateLabels/billOfLading 审批操作取得：标签文档生成不证明 READY_TO_SHIP 或实际发运。',
      inputSchema: S({
        store, resource: { type: 'string', enum: FBA_READ_RESOURCES }, marketplace: mkt,
        inboundPlanId: str('除 plans/operation 外必填；官方 38 字符计划 ID'),
        shipmentId: str('shipment/shipmentItems/shipmentBoxes/deliveryWindowOptions 必填；transportationOptions 可选'),
        packingGroupId: str('packingGroupItems/packingGroupBoxes 必填'),
        operationId: str('operation 必填；36–38 字符异步 operationId'),
        filters: S({
          pageSize: { type: 'integer', minimum: 1, maximum: 1000, description: '默认10；plans最大30；packing/placement/transport最大20；packingGroup和deliveryWindow最大100；其余列表最大1000' },
          paginationToken: { type: 'string', minLength: 1, maxLength: 1024, description: '上次返回的 nextPaginationToken；从中途开始的结果不标记为完整快照' },
          status: { type: 'string', enum: ['ACTIVE', 'VOIDED', 'SHIPPED'], description: '仅plans' },
          sortBy: { type: 'string', enum: ['LAST_UPDATED_TIME', 'CREATION_TIME'], description: '仅plans' },
          sortOrder: { type: 'string', enum: ['ASC', 'DESC'], description: '仅plans' },
          placementOptionId: str('仅transportationOptions；须属于所选计划'),
          shipmentId: str('仅transportationOptions；须属于所选计划，不能与顶层shipmentId冲突'),
        }),
        maxPages: { type: 'integer', minimum: 1, maximum: 100, description: '自动读取页数上限，默认20；达到上限仍有令牌时返回complete=false' },
      }, ['resource']),
      annotations: READ,
      async handler({ store: alias, ...args }) {
        return out(await createFbaReader().read(getStore(alias), args), 'fba-inbound');
      },
    },
    {
      name: 'xander_spapi_get',
      description: '只读调用亚马逊卖家接口（SP-API）的 GET 路径（只用最新版本）：库存 /fba/inventory/v1/summaries、订单 /orders/2026-01-01/orders、财务 /finances/2024-06-19/transactions、目录 /catalog/2022-04-01/items/{asin}、入库 /inbound/fba/2024-03-20/inboundPlans、站点 /sellers/v1/marketplaceParticipations。已弃用的旧版本（orders/v0、finances/v0 等）会被拒绝并提示新路径。站点参数会自动补上。分页按返回的 nextToken / paginationToken 继续调用。',
      inputSchema: S({ store, path: str('以 / 开头的接口路径'), query: { type: 'object', description: '查询参数', additionalProperties: true }, marketplace: mkt }, ['path']),
      annotations: READ,
      async handler({ store: alias, path: apiPath, query = {}, marketplace }) {
        if (!apiPath?.startsWith('/')) throw new Error('path 必须以 / 开头');
        checkSpapiPath(apiPath);
        const s = getStore(alias);
        const q = { ...query };
        const code = marketplace || s.defaultMarketplace;
        // 常用接口自动补上站点参数
        if (code && !q.marketplaceIds && !q.MarketplaceIds) {
          if (apiPath.startsWith('/fba/inventory')) {
            q.granularityType ||= 'Marketplace'; q.granularityId ||= mpOf(code).id; q.marketplaceIds = mpOf(code).id;
          } else if (/^\/finances\/2024-06-19\/transactions/.test(apiPath)) {
            q.marketplaceId ||= mpOf(code).id;
          } else if (/^\/(orders|catalog|listings|sales|products\/pricing|finances\/2024-06-19\/(balances|summary))/.test(apiPath)) {
            q.marketplaceIds = mpOf(code).id;
          }
        }
        const data = await spapi(s.alias, 'GET', apiPath, { query: q });
        return out({ path: apiPath, query: q, fetchedAt: new Date().toISOString(), data }, 'spapi');
      },
    },
    {
      name: 'xander_listing_get',
      description: '只读获取一个 SKU 的 Listing（标题、Item Highlights 亮点、五点、属性、问题、报价、配送渠道库存）。亮点原值在 attributes.title_differentiation，与标题 item_name 分开；属性保留 marketplace_id 和 language_tag，可独立读取而不生成改动提案。',
      inputSchema: S({ store, sku: str('卖家 SKU'), marketplace: mkt }, ['sku']),
      annotations: READ,
      async handler({ store: alias, sku, marketplace }) {
        return out(await getListing(getStore(alias).alias, sku, marketplace), 'listing');
      },
    },
    {
      name: 'xander_spapi_report',
      description: '卖家报表（异步）。action=request 申请（12 小时内同参数自动复用，避免限流），action=collect 查询并下载到本地文件。常用 reportType：GET_SALES_AND_TRAFFIC_REPORT、GET_FBA_MYI_UNSUPPRESSED_INVENTORY_DATA、GET_FLAT_FILE_ALL_ORDERS_DATA_BY_ORDER_DATE_GENERAL、GET_MERCHANT_LISTINGS_ALL_DATA、GET_BRAND_ANALYTICS_SEARCH_QUERY_PERFORMANCE_REPORT；结算报表用 GET_V2_SETTLEMENT_REPORT_DATA_FLAT_FILE_V2（系统定期生成，先用 /reports/2021-06-30/reports?reportTypes=… 列出再 collect）。已弃用的报表类型会被拒绝。生成中不等于没数据，不要当 0。',
      inputSchema: S({
        store, action: { type: 'string', enum: ['request', 'collect'] }, reportType: str('报表类型'),
        marketplaces: { type: 'array', items: { type: 'string' }, description: '站点代码数组' },
        dataStartTime: str('ISO 时间，如 2026-10-01T00:00:00Z'), dataEndTime: str('ISO 时间'),
        reportOptions: { type: 'object', additionalProperties: true, description: '报表选项（如 SQP 的 reportPeriod、asin）' },
        reportId: str('collect 时必填'),
        fresh: bool('true=不复用 12 小时内的旧报表，重新申请（刚改完价格/库存、或需要当前快照时用）'),
      }, ['action']),
      annotations: READ,
      argumentHint: '时间范围参数名是 dataStartTime / dataEndTime（ISO 时间，如 2026-10-01T00:00:00Z）。',
      async handler({ fresh, ...a }) {
        if (a.action === 'request') {
          const wrong = ['startDate', 'endDate', 'start', 'end', 'startTime', 'endTime'].filter((k) => a[k] !== undefined);
          if (wrong.length) throw new Error(`不认识的时间参数：${wrong.join('、')}。请改用 dataStartTime / dataEndTime（ISO 时间，如 2026-10-01T00:00:00Z）。`);
          if (!a.reportType) throw new Error('request 需要 reportType');
          checkReportType(a.reportType);
          return out(await requestReport(a.store, { ...a, reuseHours: fresh ? 0 : 12 }));
        }
        if (!a.reportId) throw new Error('collect 需要 reportId');
        return out(await collectReport(a.store, a.reportId), 'report');
      },
    },

    // ---------------- 广告接口（只读） ----------------
    {
      name: 'xander_ads_account_budget',
      description: '只读查询 seller SP 账户每日预算的存储值 dailyBudget。切回“使用广告活动级别预算”后该数值仍会保留（例如 1），不代表当前生效上限；模式必须以控制台页面核验。缺失不当0。写入仅走 ads.sp.account.budget 精确提案。',
      inputSchema: S({ store, marketplace: mkt }),
      annotations: READ,
      async handler({ store: alias, marketplace }) {
        const r = await ACCOUNT_BUDGET_OP.read(getStore(alias), { marketplace });
        return out({ ...r, fetchedAt: new Date().toISOString(), note: '仅 SP，不含 SB/SD；storedDailyBudget 是 profile 存储值，budgetModeProven=false 表示接口无法证明当前模式，须从控制台核验。' });
      },
    },
    {
      name: 'xander_ads_profiles',
      description: '列出广告账户下的 profile（每个站点一个），用于核对店铺绑定是否正确。',
      inputSchema: S({ store }),
      annotations: READ,
      async handler({ store: alias }) {
        const s = getStore(alias);
        const list = await listProfiles(s.alias);
        return out(list.map((x) => ({ profileId: x.profileId, countryCode: x.countryCode, currency: x.currencyCode, type: x.accountInfo?.type, name: x.accountInfo?.name, marketplace: marketplaceById(x.accountInfo?.marketplaceStringId)?.code })));
      },
    },
    {
      name: 'xander_ads_list',
      description: `读取广告对象列表（自动翻页）。SP/SB 用 Amazon Ads API v1 统一接口，SD 暂用原接口。entity 可选：${Object.keys(ENTITIES).join('、')}（v1 里关键词、否定词、商品投放、自动投放都属于“targets”；sp.keywords / sp.negativeKeywords 是自动加好筛选的快捷方式）。filters 原样传给亚马逊，例如 {"stateFilter":{"include":["ENABLED","PAUSED"]}}、{"campaignIdFilter":{"include":["123"]}}、{"targetTypeFilter":{"include":["PRODUCT"]}}；SD 用 {"stateFilter":"enabled,paused"}。v1 的竞价在 bid.bid（投放）或 bid.defaultBid（广告组），预算在 budgets[0].budgetValue.monetaryBudgetValue.monetaryBudget.value。`,
      inputSchema: S({ store, entity: { type: 'string', enum: Object.keys(ENTITIES) }, marketplace: mkt, filters: { type: 'object', additionalProperties: true }, maxPages: num('最多翻几页，默认 20') }, ['entity']),
      annotations: READ,
      async handler({ store: alias, entity, marketplace, filters, maxPages }) {
        const s = getStore(alias);
        const r = await listEntities(s.alias, entity, { marketplace, filters, maxPages });
        return out({ ...r, note: r.complete ? null : '没翻完所有页（达到 maxPages），数据不完整。' }, `ads-${entity}`);
      },
    },
    {
      name: 'xander_ads_report',
      description: `广告报表（异步）。默认用 Reporting API v1：preset 可选 ${Object.keys(V1_PRESETS).join('、')}，或自己传 fields（如 campaign.id、adGroup.id、date.value、adProduct.value、budgetCurrency.value、metric.clicks、metric.totalCost、metric.sales 等）；v1 报表覆盖 SP/SB/SD，结果里用 adProduct.value 区分。搜索词、投放、推广商品三类报表的 v1 字段官方尚未公开，preset=${Object.keys(V3_PRESETS).join('、')} 暂自动用 v3（${V3_REPORT_SUNSET} 关停）。action=request 申请（12 小时内同参数自动复用），action=collect 下载到本地文件。生成中不等于 0；SD 没有搜索词报表。`,
      inputSchema: S({
        store, action: { type: 'string', enum: ['request', 'collect'] }, marketplace: mkt,
        preset: { type: 'string', enum: [...Object.keys(V1_PRESETS), ...Object.keys(V3_PRESETS)] },
        fields: { type: 'array', items: { type: 'string' }, description: 'v1 自定字段（不用 preset 时）' },
        startDate: str('YYYY-MM-DD'), endDate: str('YYYY-MM-DD'),
        reportId: str('collect 时必填'),
        fresh: bool('true=不复用 12 小时内的旧报表，重新申请（刚改完竞价/预算、或窗口包含今天时用）'),
      }, ['action']),
      annotations: READ,
      async handler(a) {
        const s = getStore(a.store);
        if (a.action === 'request') {
          if (!a.startDate || !a.endDate) throw new Error('需要 startDate 和 endDate');
          if (!a.preset && !a.fields?.length) throw new Error('需要 preset 或 fields');
          return out(await requestAdsReport(s.alias, { marketplace: a.marketplace, startDate: a.startDate, endDate: a.endDate, preset: a.preset, fields: a.fields, reuseHours: a.fresh ? 0 : 12 }));
        }
        if (!a.reportId) throw new Error('collect 需要 reportId');
        return out(await collectAdsReport(s.alias, a.reportId, { marketplace: a.marketplace }), 'ads-report');
      },
    },

    {
      name: 'xander_ads_report_rows',
      description: '把 xander_ads_report collect 下载的日维度报表文件，按对象（活动/广告组/投放/搜索词/广告位/推广商品）在当前窗口和可选基准窗口内本地汇总，直接生成 xander_review_ad_performance 的输入（reviewInput），不用手工抄数。按当前窗口花费从高到低取前 limit 个对象，其余只给数量和合计花费。缺的指标保持 null，口径（广告产品、7天归因、销售范围）随行标明，按申请窗口判断覆盖范围，按报表截至时间或原始申请时间及广告时区判断归因成熟度。旧文件缺时间依据时提示重新取数。只读本地文件，不联网、不改账户。',
      inputSchema: S({
        file: str('collect 返回的 file（.json）'),
        entityType: { type: 'string', enum: ['campaign', 'ad_group', 'target', 'search_term', 'placement', 'advertised_product'], description: 'v1 报表只支持 campaign/ad_group；投放、搜索词、广告位、推广商品用对应 v3 预设下载的文件' },
        current: S({ startDate: str('YYYY-MM-DD'), endDate: str('YYYY-MM-DD') }, ['startDate', 'endDate']),
        baseline: S({ startDate: str('YYYY-MM-DD'), endDate: str('YYYY-MM-DD') }, ['startDate', 'endDate']),
        timezone: str('广告 profile 的时区（xander_ads_profiles 里的 timezone），如 America/Los_Angeles'),
        objective: { type: 'string', enum: ['sales', 'discovery', 'awareness'], description: '默认 sales' },
        adProduct: { type: 'string', enum: ['SP', 'SB', 'SD'], description: '只看某一种广告' },
        campaignIds: { type: 'array', items: { type: 'string' }, description: '只看这些活动' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: '最多返回多少个对象，默认 50' },
        currency: str('报表行没有币种时才需要，如 USD'),
        basisOverride: S({ salesScope: { type: 'string', enum: ['PROMOTED', 'HALO', 'COMBINED'] }, attributionWindow: str('如 14d click'), source: str('口径依据（必填），如官方文档链接') }, ['source']),
      }, ['file', 'entityType', 'current', 'timezone']),
      annotations: LOCAL_READ,
      async handler(a) { return out(adReportRows(a), 'ads-report-rows'); },
    },

    // ---------------- 经营诊断 / 行动与实验复盘（仅本地） ----------------
    {
      name: 'xander_review_ad_performance',
      description: '只读重算所供广告报表，拆解可比成熟窗口的ACoS变化（CPC/CVR/客单价），结合匹配贡献、利润底线、库存销售窗口及预算受限证据生成具体人工复核待办。输入由AI从报表整理，同一店站币种及实体粒度，每对象一行；不平均比率、不合并SP/SB/SD排名、不将零订单自动否词。经济/零售/库存数据须属于该行对象与当前窗口；contributionBeforeAds为该行归因销售对应的广告前贡献总额，非单件值或全店利润。未知数字传null/省略，模拟标simulation。工具不独立认证来源、不会联网取数、写店铺、生成精确竞价或批准行动。完整schema见输入；技能有最小示例。',
      inputSchema: AD_PERFORMANCE_SCHEMA, annotations: LOCAL_READ,
      async handler(a) { return out(reviewAdPerformance(a), 'ad-performance'); },
    },
    ...buildDecisionTools(),

    // ---------------- 档案库（本地） ----------------
    {
      name: 'xander_archive_overview',
      description: '读取店铺记忆（一次拿全）：店铺/产品在 factsAsOf 当天有效的成本、箱规、交期等事实，rules（用户定下的长期规则，回答和操作必须遵守，冲突时先问用户），openTodos、openNotes，recentDecisions（最近的决策，含已完成），recentProgress（最近 5 条进度），memoryCounts（各类总数；更早的进度和决策用 xander_archive_notes 查），最近真正执行过的改动（来自提案记录，含原值→新值和理由），以及本地实验卡与到期待复盘项。不传 sku/asin 看全店；传 sku 或 asin 看单品（asin 会按档案登记反查 SKU）。做利润、补货、广告、Listing 前先读这里：已有的不要再问用户，上次的决策和改动要接着用。',
      inputSchema: S({
        store, sku: str('可选'), asin: str('可选；没有 SKU 时用 ASIN 查'),
        asOf: str('按生效日期读取事实，YYYY-MM-DD。默认取 UTC 今天。历史核算请传站点业务日，仅影响事实与事实计数，待办、操作记录和实验仍显示当前状态。'),
      }),
      annotations: LOCAL_READ,
      async handler({ store: alias, sku, asin, asOf }) {
        const s = getStore(alias);
        let target = sku || null;
        const gaps = [];
        if (!target && asin) {
          const skus = archive.skusForAsin(s.alias, asin);
          if (skus.length === 1) target = skus[0];
          else if (skus.length > 1) return out({ store: s.alias, asin, candidates: skus, note: `ASIN ${asin} 在档案里对应多个 SKU，请指定其中一个 sku 再查。` });
          else gaps.push(`档案里还没有登记 ASIN ${asin} 对应的 SKU；可用 xander_archive_product 登记后再查单品事实。`);
        }
        const base = archive.overview(s.alias, target, { asOf });
        const experiments = [];
        const today = new Date().toISOString().slice(0, 10);
        for (const marketplace of s.marketplaces || []) {
          try {
            for (const e of listExperiments({ store: s.alias, marketplace, ...(target ? { sku: target } : {}), ...(!target && asin ? { asin } : {}), limit: 10 })) {
              const last = e.latestReview;
              experiments.push({ id: e.id, marketplace, sku: e.scope?.sku ?? null, asin: e.scope?.asin ?? null, actionId: e.actionId,
                hypothesis: e.hypothesis, primaryVariable: e.primaryVariable, earliestReviewDate: e.earliestReviewDate, proposalId: e.proposalId ?? null,
                reviewCount: e.reviewCount, latestReview: last ? { createdAt: last.createdAt, status: last.status, decision: last.decision ?? null } : null,
                dueForReview: e.earliestReviewDate <= today && (!last || last.decision === 'continue_observing') });
            }
          } catch (err) { gaps.push(`${marketplace} 站实验卡读取失败：${err.message}`); }
        }
        return out({
          ...base,
          ...(asin ? { asin } : {}),
          recentChanges: recentChanges(s.alias, { sku: target, asin: asin || base.product?.asin, limit: 10 }),
          experiments,
          ...(experiments.some((e) => e.dueForReview) ? { reminder: '有实验卡已到最早复盘日期且还没有结论：先问用户要不要现在复盘（取同口径新数据，用 xander_experiment_review 记录），不要自动改账户。' } : {}),
          memoryNotes: [
            'recentChanges 来自本机提案记录，只说明当时提交和回读状态；当前值以接口重新读取为准。广告对象通常无法直接对应到某个 SKU，aboutThisProduct=false 不代表与该产品无关。',
            'dueForReview 按 UTC 日期粗算，只是提醒，不是已安排的监控。',
            ...(base.memoryCounts.progress > 5 || base.memoryCounts.decisions > 10 ? ['更早的进度和决策没有全部带上（见 memoryCounts），需要时用 xander_archive_notes 按关键词或类型查。'] : []),
            ...(base.rules.length ? ['先读 rules：这是用户定下的长期规则，本次回答和操作必须遵守；与新要求冲突时先问用户。'] : []),
            ...gaps,
          ],
          standardFields: target ? undefined : archive.STANDARD_FIELDS,
        });
      },
    },
    {
      name: 'xander_archive_set_fact',
      description: `往档案里记一条事实（只能记用户明确确认过的）。推荐字段：${Object.keys(archive.STANDARD_FIELDS).join('、')}。旧值不会被删除，会自动进入历史。必须写清 source；必须 userConfirmed=true。`,
      inputSchema: S({
        store, sku: str('产品级事实填 SKU；店铺级事实不填'), field: str('字段名'), value: str('值（统一用字符串）'),
        unit: str('单位，如 件、天、kg'), currency: str('币种，如 CNY、USD'), effective_from: str('生效日期 YYYY-MM-DD，默认 UTC 今天。未来值到期前不替代当期事实'),
        source: str('来源，如“用户口述 2026-10-22”“工厂报价单 PI-123”'), note: str('备注'),
        userConfirmed: bool('用户已经明确确认这条信息'),
      }, ['field', 'value', 'source', 'userConfirmed']),
      annotations: LOCAL_WRITE,
      async handler(a) {
        if (a.userConfirmed !== true) throw new Error('只能记录用户明确确认过的信息。先跟用户核对再记。');
        const s = getStore(a.store);
        return archive.setFact(s.alias, a);
      },
    },
    {
      name: 'xander_archive_product',
      description: '在档案里登记/更新一个产品（SKU 与 ASIN、标题、变体的对应关系）。',
      inputSchema: S({ store, sku: str('SKU'), asin: str('ASIN'), parent_asin: str('父 ASIN'), title: str('简称'), variant: str('颜色/尺寸等'), marketplace: mkt, note: str('备注') }, ['sku']),
      annotations: LOCAL_WRITE,
      async handler(a) {
        const s = getStore(a.store);
        return archive.upsertProduct(s.alias, a);
      },
    },
    {
      name: 'xander_archive_history',
      description: '查某个字段（或某个产品全部字段）的历史值，例如采购价什么时候从多少改成多少。',
      inputSchema: S({ store, sku: str('可选'), field: str('可选') }),
      annotations: LOCAL_READ,
      async handler({ store: alias, sku, field }) {
        const s = getStore(alias);
        return out(archive.history(s.alias, sku || null, field || null));
      },
    },
    {
      name: 'xander_archive_note',
      description: '记录决策、待办、进度或长期规则（action=add），或把某条标记完成/停用（action=done）。kind=rule 只用于用户明确说过的长期口径、偏好或红线（如“以后都…”“必须…”“不要…”），先向用户复述确认再记，写清规则内容和来源日期；每次读档案都会全部带上。用户撤销规则时用 action=done 停用。进度（progress）只是流水，开场只带最近 5 条。',
      inputSchema: S({ store, action: { type: 'string', enum: ['add', 'done'] }, sku: str('可选'), kind: { type: 'string', enum: ['note', 'decision', 'todo', 'progress', 'rule'] }, text: str('内容'), id: { type: 'integer', minimum: 1, description: 'done 时的待办编号' } }, ['action']),
      annotations: LOCAL_WRITE,
      async handler(a) {
        const s = getStore(a.store);
        if (a.action === 'done') return archive.completeNote(s.alias, a.id);
        return archive.addNote(s.alias, a);
      },
    },
    {
      name: 'xander_archive_notes',
      description: '按类型、SKU、关键词查历史记忆（决策、进度、待办、规则、备注），从新到旧，可翻页。用户问“上次怎么做的/之前定过什么”而概览里没有时用它。',
      inputSchema: S({ store, kind: { type: 'string', enum: ['note', 'decision', 'todo', 'progress', 'rule'] }, sku: str('可选'), q: str('关键词，按文字包含匹配'), includeDone: bool('默认 true'), limit: { type: 'integer', minimum: 1, maximum: 100 }, beforeId: { type: 'integer', minimum: 1, description: '翻页：上次返回的 nextBeforeId' } }),
      annotations: LOCAL_READ,
      async handler(a) {
        const s = getStore(a.store);
        return out(archive.searchNotes(s.alias, a));
      },
    },
    {
      name: 'xander_archive_import_csv',
      description: '从用户的 CSV 成本表批量导入档案。支持长表（sku,field,value,...）或宽表（sku,purchase_cost,first_leg_cost,...）。默认为预览。经用户确认后，显式传 dryRun=false 正式导入。',
      inputSchema: S({ store, file: str('CSV 文件的完整路径'), source: str('来源说明'), dryRun: bool('默认 true，只预览不写入。确认后显式传 false 写入。') }, ['file']),
      annotations: LOCAL_WRITE,
      async handler(a) {
        const s = getStore(a.store);
        if (!fs.existsSync(a.file)) throw new Error(`找不到文件：${a.file}`);
        return archive.importCsv(s.alias, path.resolve(a.file), { defaultSource: a.source, dryRun: a.dryRun !== false });
      },
    },

    // ---------------- 计算器 ----------------
    {
      name: 'xander_calc_ad_economics',
      description: '算单件订单广告经济线：广告前贡献利润、盈亏平衡 ACoS/CPC、目标 ACoS/CPC。保留分摊成本精度，只在展示时四舍五入，CPC 向下取整到分。输入百分比用0–100（15表示15%），ACoS也输出百分数。金额不得为负，售价/归因销售额须为正；退款收入损失不能超过税前收入。含税站点给 vatPct，利润率底线按不含税净销售额算；金额与比例底线取更严格者，再加风险缓冲。可选成本未知按0假设并标 PROVISIONAL；确认不适用可列入 notApplicable，不能同时传同名数值。缺核心输入为 INCOMPLETE；缺CVR仍可算ACoS但CPC为null，须看metricStatus。未给归因销售额时分母以售价代用并标明。结果不含库存/固定推广投入，不是写入或学习亏损授权；完整模型用技能里的 calculate_ad_economics.py。',
      inputSchema: S({
        price: positiveMoney('售价（含税站点填含税价）'), referralFeePct: percent('佣金比例，如 15'), fbaFee: nonnegativeMoney('FBA 配送费'), purchaseCost: nonnegativeMoney('采购成本（同币种）'),
        firstLegCost: nonnegativeMoney('头程（同币种）'), otherUnitCost: nonnegativeMoney('其他单件成本（包装、贴标、质检、关税、仓储等）'),
        returnsCostPerUnit: nonnegativeMoney('退货非收入损耗/件'), refundLossPerUnit: nonnegativeMoney('预计退款收入损失/件'),
        notApplicable: { type: 'array', items: { type: 'string', enum: ['otherUnitCost', 'returnsCostPerUnit', 'refundLossPerUnit'] }, description: '卖家确认不适用的可选成本；同名字段不能同时出现，确认0成本时可直接填0' },
        vatPct: percent('含税站点的增值税率，如 20（美国不填，未给时不扣VAT）'), attributedSalesPerOrder: positiveMoney('同一推广商品、同一单件订单口径的每单广告归因销售额；未给时用售价代用，不能用跨商品/halo总销售额'),
        targetProfitPerUnit: nonnegativeMoney('每件最低利润'), targetMarginPct: percent('最低利润率%（按不含税净销售额）'), riskBufferPerUnit: nonnegativeMoney('额外风险缓冲/件'),
        cvrPct: percent('广告转化率百分数（10表示10%）；缺失不给CPC，0表示明确的零转化情景'),
      }),
      annotations: LOCAL_READ,
      async handler(a) { return calc.adEconomics(a); },
    },
    {
      name: 'xander_calc_replenishment',
      description: '算补货（逐日推演）：续航天数、断货日、新货到之前的失销量，以及按情景（默认 0.8/1/1.2 倍需求）让窗口内每天都不跌破安全库存的最小补货件数和整箱数。缺安全库存天数时只给续航，明确零天才按零计算。在途必须给 availableInDays（第几天结束时入库，次日可卖），没有就不计入。新货到之前卖不出去的量不会被算进补货量。',
      inputSchema: S({
        rows: { type: 'array', items: { type: 'object', additionalProperties: true, description: '{sku, dailySales(件/天), sellable, inbound:[{qty, availableInDays}], leadTimeDays(新货第几天起可售), coverDays(新货要覆盖几天), safetyDays(窗口内每天至少留几天库存), casePack, moq, unitCost}' } },
        scenarios: { type: 'array', items: { type: 'number' } },
      }, ['rows']),
      annotations: LOCAL_READ,
      async handler(a) { return calc.replenishment(a); },
    },
    {
      name: 'xander_calc_profit',
      description: '利润桥：逐项列收入/费用/广告/售出成本/退款，标记 INCLUDED/NETTED/EXTRA_PAID/ESTIMATED/UNKNOWN/USER_EXCLUDED。核心项是收入、平台/配送费、广告、售出成本、退款；某项确实为 0 也要填 amount=0 表示已确认。缺核心项时只给“已知收支小计”，不叫利润。历史未核实项按未知处理，已确认的成本估计和观察费用样本仍标为估算。',
      inputSchema: S({
        currency: str('币种'),
        items: { type: 'array', items: { type: 'object', additionalProperties: true, description: '{name, amount(正数；adjustment 按原符号), category: revenue|fee|ads|cogs|refund|adjustment|other, status}' } },
      }, ['items']),
      annotations: LOCAL_READ,
      async handler(a) { return calc.profitBridge(a); },
    },

    // ---------------- 内容和促销的资格/状态查询（不提交业务改动） ----------------
    {
      name: 'xander_content_check',
      description: '图片/A+ 官方要求与状态查询。imageRequirements 读取该SKU实时商品类型定义；listAplus 分页列文档；validateAplus 校验内容和可选ASIN资格（不创建或提交）；aplusStatus 返回审核及发布记录，记录不含版本时不能宣称本次修订已发布。',
      inputSchema: S({ store, marketplace: mkt, action: { type: 'string', enum: ['imageRequirements', 'listAplus', 'validateAplus', 'aplusStatus'] }, sku: str('SKU'), contentReferenceKey: str('A+文档ID'), contentDocument: { type: 'object', additionalProperties: true }, asinSet: { type: 'array', items: { type: 'string' } } }, ['action']),
      annotations: READ,
      async handler(a) {
        const s = getStore(a.store);
        const fn = { imageRequirements: getListingImageRequirements, listAplus: listAplusDocuments, validateAplus: validateAplusContent, aplusStatus: getAplusStatus }[a.action];
        if (!fn) throw new Error('不支持的action');
        return out(await fn(s, a), 'content-check');
      },
    },
    {
      name: 'xander_promotions',
      description: '官方 Promotions v2025-12-01 只读查询：search 搜索（分页 nextToken 传 query.paginationToken）；get 详情/问题/版本；selection 商品明细（query.revisionId 必填，使用详情中 selection.revisionId；可 includedData:[ISSUES]）。官方暂无促销创建或修改接口，不能用它提交优惠券。',
      inputSchema: S({ store, marketplace: mkt, action: { type: 'string', enum: ['search', 'get', 'selection'] }, promotionId: str('促销ID'), selectionId: str('商品选择ID'), query: { type: 'object', additionalProperties: true } }),
      annotations: READ,
      async handler(a) { return out(await readPromotions(getStore(a.store), a), 'promotions'); },
    },
    {
      name: 'xander_record_promotion_receipt',
      description: '网页操作后，把操作者提供的 promotionId 关联到已批准并生成交接包的促销提案，随后只读查询官方状态。不会提交/重提促销，不把回执输入当作成功证明。',
      inputSchema: S({ proposalId: str('提案编号'), hash: str('提案哈希'), itemIndex: num('提案内的零起始项序号，默认0'), promotionId: str('平台返回的promotionId') }, ['proposalId', 'hash', 'promotionId']),
      annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      async handler(a) { return out(await recordPromotionReceipt(a)); },
    },

    // ---------------- 写入：开关、提案、执行、回读 ----------------
    {
      name: 'xander_switches',
      description: '查看广告、链接、FBA 货件、紫鸟四个总权限（只读），新安装默认全关。旧细分授权不自动扩大，partial 表示部分开启而非关闭；operations 是精确提案的操作说明，不是子开关。只有用户本人能在 xander panel 或 DSH「设置 → Xander」确认整组授权，AI 不得代开。',
      inputSchema: S({}),
      annotations: LOCAL_READ,
      async handler() {
        const sw = listSwitches();
        return out({
          ...sw,
          operations: OPS.map((o) => ({ op: o.id, label: o.label, params: o.params, capability: o.capability || 'api', requirements: o.requirements, limitation: o.limitation })),
          howToTurnOn: '请用户在 xander panel 或 DSH「设置 → Xander」确认广告、链接、FBA 货件、紫鸟的整组范围后自行授权；partial 旧状态须选择统一开或统一关。开启总权限不批准任何具体执行。',
        });
      },
    },
    {
      name: 'xander_prepare_change',
      description: '为亚马逊改动生成本地精确提案，不正式提交亚马逊：读取当前值、检查安全上限，Listing 文案做 Amazon VALIDATION_PREVIEW。listing.attribute 支持 item_name、title_differentiation（Item Highlights 亮点）、bullet_point、product_description、generic_keyword；亮点额外检查真实 PTD 的字段支持与基础结构，完整条件规则由 Amazon 预校验。languageTag 指定目标语言，保留其他站点/语言的原值。原值相同则不生成提案。返回提案编号、哈希和新旧值对照表；格式见 xander_switches 的 operations。changes 里每项是扁平对象：操作参数与 op 同级，不要嵌套 params，例如 {"op":"ads.sp.target.bid","targetId":"123","value":0.85,"reason":"…"}。改广告位加价/竞价会在“提醒”里给出最高有效出价前后对比。',
      inputSchema: S({
        store, marketplace: mkt, note: str('这次改动的目的'),
        changes: { type: 'array', items: { type: 'object', additionalProperties: true } },
      }, ['changes']),
      annotations: READ,
      async handler(a) { return out(await prepareChange(a)); },
    },
    {
      name: 'xander_execute_change',
      description: '执行一个已被用户明确批准的提案（只执行一次）。要求：用户在对话里明确批准了这一份提案；相关开关已由用户打开；提案未过期；哈希一致；面板审批模式下还必须有该提案的面板批准。演练模式只记录 DRY_RUN，不正式提交亚马逊。正式执行后自动回读；OUTCOME_UNKNOWN 绝不能重发，只能用 xander_verify_change 查。',
      inputSchema: S({ proposalId: str('提案编号'), hash: str('提案哈希'), approved: bool('用户已明确批准这份提案') }, ['proposalId', 'hash', 'approved']),
      annotations: { readOnlyHint: false, destructiveHint: true, openWorldHint: true },
      async handler(a) { return out(await executeChange(a)); },
    },
    {
      name: 'xander_verify_change',
      description: '只读重新核验一个已执行提案的结果（包括 Item Highlights/title_differentiation；Listing 改动常有延迟，OUTCOME_UNKNOWN 必须用它查清楚）。演练结果不等于已提交或已生效；没有已执行提案时可用 xander_listing_get 独立读取当前属性。',
      inputSchema: S({ proposalId: str('提案编号') }, ['proposalId']),
      annotations: READ,
      async handler(a) { return out(await verifyChange(a)); },
    },
    {
      name: 'xander_reconcile_account_budget_rollback',
      description: '只做本地核验收尾，不修改亚马逊。仅用于成功受理的单项SP账户总预算写入：已通过紫鸟独立观察批准值生效，随后已恢复原值。必须提供两阶段真实观察记录及最近5分钟恢复观察时间；再实时读取接口核对账户和原值。结果未知/失败/未执行不能用它解除锁。保留原哈希和全部执行记录，状态标为外部核验已收尾，不冒充API匹配。',
      inputSchema: S({ proposalId: str('原提案编号'), hash: str('原提案哈希'), confirmed: bool('操作者已完成两阶段真实独立观察'), profileId: str('独立观察所属profile'), appliedValue: num('独立观察到的原批准金额'), restoredValue: num('独立观察到的恢复原金额'), observedAt: str('恢复后最新观察ISO时间，最近5分钟'), appliedEvidence: str('原批准值已生效的独立观察记录引用'), restoredEvidence: str('恢复原值后刷新核验的独立观察记录引用') }, ['proposalId','hash','confirmed','profileId','appliedValue','restoredValue','observedAt','appliedEvidence','restoredEvidence']),
      annotations: LOCAL_WRITE,
      async handler(a) { return out(await reconcileAccountBudgetRollback(a)); },
    },
    {
      name: 'xander_change_log',
      description: '查看最近的提案列表和写入日志（谁在什么时候改了什么、结果如何）。传 store 只看该店铺；只想知道“最近真正改过什么”时优先用 xander_archive_overview 的 recentChanges。',
      inputSchema: S({ store: str('可选：只看这个店铺'), limit: num('条数，默认 50') }),
      annotations: LOCAL_READ,
      async handler({ store: alias, limit = 50 }) {
        if (!alias) return out({ proposals: listProposals(20), ledger: changeLog(limit) });
        const s = getStore(alias);
        const mine = listProposals(Infinity).filter((x) => x.store === s.alias);
        const ids = new Set(mine.map((x) => x.id));
        const ledger = changeLog(Infinity).filter((e) => e.store === s.alias || ids.has(e.proposalId)).slice(-limit);
        return out({ store: s.alias, proposals: mine.slice(0, 20), ledger });
      },
    },

    // ---------------- 紫鸟（实验） ----------------
    {
      name: 'xander_ziniao_status',
      description: '查看紫鸟浏览器是否配置、能否连上、店铺列表，以及“紫鸟控制”开关状态。只读取状态；要在页面里点击/填写，见 xander_ziniao_snapshot 的说明（走 ziniao.control 提案）。',
      inputSchema: S({}),
      annotations: LOCAL_READ,
      async handler() { return out(await ziniao.status()); },
    },
    {
      name: 'xander_ziniao_snapshot',
      description: '（需要用户打开“紫鸟控制”开关）用紫鸟打开指定店铺浏览器，可选跳转到亚马逊后台某个网址，读取页面标题和文字。本工具只读，不点击、不填写。只在官方接口做不到时使用。若需要点击/填写：用 xander_prepare_change 提交 {op:"ziniao.control", browserId, description, steps:[…]} 提案（步骤动作：goto / click / clickText / type / press / wait；goto 只允许亚马逊后台网址，即 https://…amazon.* / sellercentral / advertising.amazon），需要用户先打开“紫鸟控制”开关并明确批准，再用 xander_execute_change 执行，执行后用本工具抓取页面核对结果。',
      inputSchema: S({ browserId: str('紫鸟店铺 ID（从 xander_ziniao_status 获取）'), url: str('可选：亚马逊后台网址'), waitForSelector: str('可选：只读等待SPA页面控件，最多30秒') }, ['browserId']),
      annotations: READ,
      async handler({ browserId, url, waitForSelector }) {
        if (!isOn('ziniao.control')) throw new Error('“紫鸟控制”开关是关着的。请用户在开关面板里打开后再试（AI 不能代开）。');
        return out(await ziniao.snapshot(browserId, url, { waitForSelector }), 'ziniao');
      },
    },
  ];
}

export const INSTRUCTIONS = `Xander（自用）早早下班小助手：亚马逊运营本地工具。
- 会话开始先调 xander_status。配置与档案默认本地保存，凭证由本机密钥后端管理；业务数据按所选接口和模型的实际路径传输。
- 读数据、计算、记本地档案可直接做；改亚马逊必须：xander_prepare_change → 把表格给用户看并取得明确批准 → xander_execute_change → 结果核对。
- 紫鸟：xander_ziniao_snapshot 只读；要点击/填写页面，走 xander_prepare_change 的 ziniao.control 提案（用户开“紫鸟控制”开关并批准后执行，再用 snapshot 核对）。
- 写入开关默认全关，只有用户能在 \`xander panel\` 或支持的 DSH「设置 → Xander」里打开；AI 不得尝试替用户打开开关、修改开关文件或运行开关命令。
- 新建活动、广告组和广告商品默认暂停；新增关键词的启用状态按精确提案核对。多步创建可能部分成功。未知结果只核验，不能换提案重提。
- 图片贡献回读不代表零售页已换图。A+草稿/关联/审核/批准/发布记录分别报告，发布记录缺版本不能宣称当前修订已发布。
- 优惠券只有准备、网页交接与官方只读查询。HANDOFF_READY不代表已提交。宿主电脑操控仅在有工具且用户允许前台操作时使用，不强依赖紫鸟。
- FBA 用 xander_fba_inbound 读取；fba.inbound 只支持美国站先装箱流程。每份提案一个动作，异步成功后独立回读再进入下一步。分仓费、运输报价及合作承运扣款须单独明确批准；箱唛/提单也走审批，生成标签不代表实际发运。
- 跨模块 ASIN 复盘可用 xander_diagnose_asin 整理已有证据，xander_save_diagnostic 保存快照；先由各模块采集并核对来源，不让用户手填大表。目标由用户确认，不按上架月龄自动放量；最多三项优先待办，门禁未知先补证。
- xander_experiment_create/review 只记录本地行动计划与描述式复盘；提案引用、到期日期、门禁满足均不代表授权、已执行或自动监控。历史快照不能替代当前账户回读；扩量、停止和恢复基准仍需当前精确提案与批准。
- 未知数据保持未知，不当 0；模拟结果标注 SIMULATED / NOT LIVE（模拟，非真实投放）。`;
