// 三个随手可用的计算器（任何宿主都能用，不需要 Python）。
// 口径与技能规则一致：
//   广告经济线 ← build-amazon-advertising-strategy/references/economics-calculation.md
//   补货       ← plan-amazon-replenishment/references/demand-and-quantity.md、inventory-and-fulfillment.md
//   利润桥     ← reconcile-amazon-profit/references/*.md
// 原则：缺的输入就是缺，结果给 null 并列出缺口，绝不拿 0 去凑；假设为 0 的结果标 PROVISIONAL（偏乐观，不叫保守）。
// 更完整的广告经济/策略校验仍用技能里的 Python 脚本。

const numberOrNull = (v) => {
  if (typeof v === 'string' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(v.trim())) v = Number(v);
  return Number.isFinite(v) ? v : null;
};
const safeInt = (value, label) => {
  const n = Number(value);
  if (!Number.isSafeInteger(n)) throw new Error(`${label}超出可精确计算的范围`);
  return n;
};
const toCents = (v) => {
  const n = numberOrNull(v);
  return n === null ? null : safeInt(adRoundedInteger(adDecimal(n)), '金额');
};
const fromCents = (c) => (c === null ? null : c / 100);
const round = (v, d = 2) => (v === null || !Number.isFinite(v) ? null : Math.round(v * 10 ** d) / 10 ** d);

// ---------- 广告经济线（单件，单件订单） ----------
const OPTIONAL_COSTS = {
  otherUnitCost: '其他单件成本（包装、贴标、质检、关税、仓储等）',
  returnsCostPerUnit: '退货非收入损耗/件（退货处理、运费、报废）',
  refundLossPerUnit: '预计退款造成的收入损失/件',
};

const AD_MONEY_INPUTS = ['price', 'fbaFee', 'purchaseCost', 'firstLegCost', ...Object.keys(OPTIONAL_COSTS), 'attributedSalesPerOrder', 'targetProfitPerUnit', 'riskBufferPerUnit'];
const AD_PERCENT_INPUTS = ['referralFeePct', 'vatPct', 'targetMarginPct', 'cvrPct'];
const AD_INPUT_FIELDS = new Set([...AD_MONEY_INPUTS, ...AD_PERCENT_INPUTS, 'notApplicable']);
const absentNumber = (v) => v === undefined || v === null || v === '';

// 广告单件分摊成本可以小于一分。保留输入十进制及税率除法的精度，
// 最后才展示到分；CPC 直接向下取整，不用会抬高边界值的浮点 epsilon。
const adFraction = (n, d = 1n) => {
  let a = n < 0n ? -n : n; let b = d;
  while (b) [a, b] = [b, a % b];
  return { n: n / a, d: d / a };
};
const adDecimal = (value) => {
  const [coefficient, exponent = '0'] = String(value).split('e');
  const [whole, fraction = ''] = coefficient.split('.');
  const scale = fraction.length - Number(exponent);
  const digits = BigInt(whole + fraction);
  return scale >= 0 ? adFraction(digits, 10n ** BigInt(scale)) : adFraction(digits * 10n ** BigInt(-scale));
};
const adAdd = (a, b) => adFraction(a.n * b.d + b.n * a.d, a.d * b.d);
const adSubtract = (a, b) => adFraction(a.n * b.d - b.n * a.d, a.d * b.d);
const adMultiply = (a, b) => adFraction(a.n * b.n, a.d * b.d);
const adDivide = (a, b) => adFraction(a.n * b.d, a.d * b.n);
const adCompare = (a, b) => a.n * b.d - b.n * a.d;
const adZero = adFraction(0n);
const adHundred = adFraction(100n);
const adRoundedInteger = (value, places = 2, down = false) => {
  const magnitude = (value.n < 0n ? -value.n : value.n) * 10n ** BigInt(places);
  const rounded = magnitude / value.d + (!down && magnitude % value.d * 2n >= value.d ? 1n : 0n);
  return value.n < 0n ? -rounded : rounded;
};
const adDisplay = (value, places = 2, down = false) => {
  if (value === null) return null;
  const rounded = adRoundedInteger(value, places, down);
  if (rounded > BigInt(Number.MAX_SAFE_INTEGER) || rounded < BigInt(Number.MIN_SAFE_INTEGER)) throw new Error('广告经济线结果超出可精确显示的金额范围');
  return Number(rounded) / 10 ** places;
};

// The quick MCP calculator needs the same input boundaries as the full model.
// Missing values remain missing; malformed values must never become zero or READY.
function validateAdInputs(i) {
  if (!i || typeof i !== 'object' || Array.isArray(i)) throw new Error('广告经济线输入必须是对象');
  const unknown = Object.keys(i).filter((k) => !AD_INPUT_FIELDS.has(k));
  if (unknown.length) throw new Error(`广告经济线不支持这些字段：${unknown.join(', ')}；请使用已支持字段，复杂成本用完整 Python 模型。`);
  for (const k of [...AD_MONEY_INPUTS, ...AD_PERCENT_INPUTS]) {
    const value = i[k];
    if (absentNumber(value)) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${k} 必须是有限数字`);
    if (value < 0) throw new Error(`${k} 不能为负数`);
    if (AD_PERCENT_INPUTS.includes(k) && value > 100) throw new Error(`${k} 必须在 0–100% 之间`);
    if (AD_MONEY_INPUTS.includes(k) && adRoundedInteger(adDecimal(value)) > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`${k} 超出可精确计算的金额范围`);
    if (['price', 'attributedSalesPerOrder'].includes(k) && adRoundedInteger(adDecimal(value)) <= 0n) throw new Error(`${k} 必须是按分可表示的正金额`);
  }
  if (i.notApplicable !== undefined && (!Array.isArray(i.notApplicable) || i.notApplicable.some((k) => !Object.hasOwn(OPTIONAL_COSTS, k)))) {
    throw new Error('notApplicable 只能包含已支持的可选成本字段');
  }
  const conflicts = (i.notApplicable || []).filter((k) => Object.hasOwn(i, k));
  if (conflicts.length) throw new Error(`可选成本不能同时提供数值并声明 notApplicable：${[...new Set(conflicts)].join(', ')}。已确认金额为 0 时只填 0。`);
}

export function adEconomics(i) {
  validateAdInputs(i);
  const missing = [];
  const decimalOrNull = (k) => absentNumber(i[k]) ? null : adDecimal(i[k]);
  const need = (k, label) => { const value = decimalOrNull(k); if (value === null) missing.push(label); return value; };
  const price = need('price', '售价 price（含税站点填含税价）');
  const fba = need('fbaFee', 'FBA 配送费 fbaFee（自发货填自己的配送成本）');
  const cogs = need('purchaseCost', '采购成本 purchaseCost');
  const firstLeg = need('firstLegCost', '头程 firstLegCost');
  const referralPct = absentNumber(i.referralFeePct) ? null : i.referralFeePct;
  if (referralPct === null) missing.push('佣金比例 referralFeePct');
  const vatPct = absentNumber(i.vatPct) ? 0 : i.vatPct;

  const notApplicable = new Set(Array.isArray(i.notApplicable) ? i.notApplicable : []);
  const assumedZero = [];
  const opt = {};
  for (const [k, label] of Object.entries(OPTIONAL_COSTS)) {
    const c = decimalOrNull(k);
    if (c !== null) opt[k] = c;
    else { opt[k] = adZero; if (!notApplicable.has(k)) assumedZero.push(label); }
  }

  const out = { inputs: i, missing, assumedZero };
  if (missing.length) return { ...out, status: 'INCOMPLETE', note: '缺核心输入，不能给出盈亏线。' };

  // 收入：含税站点先去税；退款损失减收入
  const pretax = adDivide(price, adAdd(adFraction(1n), adDivide(adDecimal(vatPct), adHundred)));
  const netSales = adSubtract(pretax, opt.refundLossPerUnit);
  if (netSales.n < 0n) throw new Error('refundLossPerUnit 不能超过税前成交收入；请核对是否重复扣退款或混用了含税/不含税口径。');
  // 佣金按含税成交价计算（亚马逊口径）
  const referral = adDivide(adMultiply(price, adDecimal(referralPct)), adHundred);
  const contribution = [referral, fba, cogs, firstLeg, opt.otherUnitCost, opt.returnsCostPerUnit].reduce(adSubtract, netSales);
  // ACoS 分母 = 广告归因销售额（每单 ≈ 含税成交价）
  const attributed = decimalOrNull('attributedSalesPerOrder') ?? price;
  const be = adDivide(contribution, attributed);

  // 利润底线：金额 与 净销售额×比例 取更严格的；风险缓冲另加
  const floorAmount = decimalOrNull('targetProfitPerUnit');
  const floorRate = absentNumber(i.targetMarginPct) ? null : adDivide(adMultiply(netSales, adDecimal(i.targetMarginPct)), adHundred);
  const floors = [floorAmount, floorRate].filter((x) => x !== null);
  const riskBuffer = decimalOrNull('riskBufferPerUnit');
  const targetFloor = floors.length || riskBuffer !== null
    ? adAdd(floors.reduce((a, b) => adCompare(a, b) > 0n ? a : b, adZero), riskBuffer ?? adZero) : null;
  const capacity = targetFloor === null ? null : adSubtract(contribution, targetFloor);
  const cvr = absentNumber(i.cvrPct) ? null : adDivide(adDecimal(i.cvrPct), adHundred);

  let status;
  if (contribution.n <= 0n || (capacity !== null && capacity.n <= 0n)) status = 'BLOCKED';
  else if (assumedZero.length) status = 'PROVISIONAL';
  else status = 'READY_ESTIMATED';

  return {
    ...out,
    status,
    statusMeaning: {
      BLOCKED: contribution.n <= 0n
        ? '广告前就不赚钱或刚好打平：这个价格/成本下没有做广告的空间。'
        : '利润底线已耗尽或超过贡献利润：在当前底线下没有广告空间。',
      PROVISIONAL: `有成本按 0 假设（${assumedZero.join('、')}），结果偏乐观，不是保守估计。确认确实没有的项目请放进 notApplicable。`,
      READY_ESTIMATED: cvr === null ? '成本输入齐全，可算 ACoS 经济线；未提供转化率，CPC 上限不可用。' : '成本输入齐全；转化率是输入情景，归因销售额是输入估计或售价代用值。',
    }[status],
    modelBasis: {
      calculationScope: 'ECONOMICS_ONLY', orderUnit: 'ONE_SELLABLE_OFFER', inputPercentUnit: 'PERCENT_0_TO_100', outputAcosUnit: 'PERCENT',
      attributedSalesPerOrder: absentNumber(i.attributedSalesPerOrder) ? i.price : i.attributedSalesPerOrder,
      attributedSalesBasis: absentNumber(i.attributedSalesPerOrder) ? 'PRICE_PROXY' : 'INPUT_ESTIMATE',
      taxBasis: vatPct ? 'VAT_REMOVED_FROM_PRICE' : 'NO_VAT_APPLIED',
    },
    executionAuthorized: false,
    metricStatus: {
      breakEvenAcos: contribution.n <= 0n ? 'NO_AD_CAPACITY' : 'AVAILABLE_ESTIMATED',
      targetAcos: capacity === null ? 'UNAVAILABLE_PROFIT_FLOOR' : capacity.n <= 0n ? 'NO_AD_CAPACITY' : 'AVAILABLE_ESTIMATED',
      breakEvenCpc: cvr === null ? 'UNAVAILABLE_CVR' : contribution.n <= 0n || cvr.n === 0n ? 'NO_AD_CAPACITY' : 'AVAILABLE_ESTIMATED',
      targetCpc: cvr === null ? 'UNAVAILABLE_CVR' : capacity === null ? 'UNAVAILABLE_PROFIT_FLOOR' : capacity.n <= 0n || cvr.n === 0n ? 'NO_AD_CAPACITY' : 'AVAILABLE_ESTIMATED',
    },
    perUnit: {
      含税售价: adDisplay(price), 不含税收入: adDisplay(pretax), 退款收入损失: adDisplay(opt.refundLossPerUnit), 净销售额: adDisplay(netSales),
      佣金: adDisplay(referral), 配送费: adDisplay(fba), 采购: adDisplay(cogs), 头程: adDisplay(firstLeg),
      其他: adDisplay(opt.otherUnitCost), 退货损耗: adDisplay(opt.returnsCostPerUnit),
      广告前贡献利润: adDisplay(contribution),
    },
    盈亏平衡ACoS: contribution.n > 0n ? adDisplay(adMultiply(be, adHundred)) : null,
    目标ACoS: capacity === null || capacity.n < 0n ? null : adDisplay(adMultiply(adDivide(capacity, attributed), adHundred)),
    利润底线每件: adDisplay(targetFloor),
    盈亏平衡CPC: cvr === null || contribution.n <= 0n ? null : adDisplay(adMultiply(contribution, cvr), 2, true),
    目标CPC: cvr === null || capacity === null || capacity.n < 0n ? null : adDisplay(adMultiply(capacity, cvr), 2, true),
    notes: [
      contribution.n <= 0n ? '广告前就不赚钱：任何广告花费都会扩大亏损。' : null,
      capacity !== null && capacity.n <= 0n ? '利润底线已经吃掉全部贡献利润：在这个底线下没有广告空间。' : null,
      cvr === null ? '没有转化率（cvrPct），不能给 CPC 上限。' : null,
      targetFloor === null ? '没有利润底线或风险缓冲（targetProfitPerUnit / targetMarginPct / riskBufferPerUnit），只给盈亏平衡线。' : null,
      targetFloor !== null && floorRate !== null ? '利润率底线按“不含税净销售额”计算。' : null,
      absentNumber(i.attributedSalesPerOrder) ? '未提供每单广告归因销售额，ACoS 分母暂用售价；该代用值不等于实际广告报表口径。' : null,
      '内部保留分摊成本精度；展示金额四舍五入，CPC 上限向下取整到分。ACoS 输出是百分数，以广告归因销售额为分母；TACoS 需要总销售额，不能混用。',
      '这是单件订单经济线，不含库存和固定推广投入，也不构成竞价、预算或学习亏损授权。',
    ].filter(Boolean),
  };
}

// ---------- 补货（逐日推演） ----------
// rows: [{ sku, dailySales, sellable, inbound:[{qty, availableInDays}], leadTimeDays, coverDays, safetyDays, casePack, moq, unitCost }]
//  - availableInDays：第几天“当天结束时”入库可售（保守：当天的需求用不上，第二天才能卖）
//  - leadTimeDays：现在下单，新货从第几天起可售（A）
//  - coverDays：新货要覆盖的天数（窗口 = 第 A 天 到 第 A+coverDays-1 天）
//  - safetyDays：窗口内每天结束时至少留多少天的库存
function optionalNumber(raw, field, valid) {
  if (raw == null || (typeof raw === 'string' && !raw.trim())) return null;
  const n = numberOrNull(raw);
  if (n === null || !valid(n)) throw new Error(`${field} 数值无效，请核对原始数据。`);
  return n;
}
const wholeUnits = n => Number.isSafeInteger(n) && n >= 0;
const positiveInt = n => Number.isSafeInteger(n) && n > 0;

// 日需求恒定，两个到货日之间的库存最低点一定在末日销售后、当晚入库前。
// 库存统一按日需求的分母放大成整数。最深的累计缺口等于该段失销总量。
function projectStock(arrivals, demand, start, end, stock) {
  let last = start - 1;
  let lowest = stock;
  let stockout = null;
  function sellThrough(day) {
    const after = stock - BigInt(day - last) * demand.n;
    if (stockout === null && after < 0n) stockout = last + Number(stock / demand.n) + 1;
    if (after < lowest) lowest = after;
    stock = after;
    last = day;
  }
  for (const { day, qty } of arrivals) {
    if (day < start) continue;
    if (day > end) break;
    sellThrough(day);
    stock += BigInt(qty) * demand.d;
  }
  sellThrough(end);
  const lost = lowest < 0n ? -lowest : 0n;
  return { stock: stock + lost, lowest, lost, stockout };
}

export function replenishment({ rows, scenarios = [0.8, 1, 1.2] }) {
  if (!Array.isArray(rows) || !rows.length) throw new Error('rows 不能为空');
  if (!Array.isArray(scenarios) || !scenarios.length || scenarios.some(m => !Number.isFinite(m) || m < 0)) {
    throw new Error('scenarios 应为非空的非负需求倍数数组');
  }
  return rows.map((r) => {
    const missing = [];
    const num = (k, label, valid) => {
      const v = numberOrNull(r[k]);
      if (v !== null && valid(v)) return v;
      missing.push(label);
      return null;
    };
    const daily = num('dailySales', '日均销量 dailySales（件/天，用实际件数，不用订单数）', n => n >= 0);
    const sellable = num('sellable', '当前可售 sellable（非负整数）', wholeUnits);
    const base = { sku: r.sku, missing, warnings: [] };
    if (daily === null || sellable === null) return { ...base, status: 'INCOMPLETE' };
    if (daily === 0) return { ...base, status: 'PARTIAL', note: '日需求为 0 或未知：续航无法估计（不是“无限”）。断货期的零销量不能当零需求。' };

    const arrivals = [];
    let unknownEta = 0;
    for (const x of r.inbound ?? []) {
      const day = optionalNumber(x.availableInDays, '在途可售日 availableInDays', positiveInt);
      if (day === null) { unknownEta++; continue; }
      const qty = numberOrNull(x.qty);
      if (!wholeUnits(qty)) throw new Error('在途数量 qty 须为非负整数');
      arrivals.push({ day, qty });
    }
    arrivals.sort((a, b) => a.day - b.day);
    if (unknownEta) base.warnings.push(`${unknownEta} 笔在途没有可售日期，未计入时间线（不能当现货）。`);

    const rate = adDecimal(daily);
    const horizonAll = projectStock(arrivals, rate, 1, 730, BigInt(sellable) * rate.d);
    const res = {
      ...base,
      当前可售天数: round(sellable / daily, 1),
      预计断货天数: horizonAll.stockout,
    };
    const lead = num('leadTimeDays', '新货可售所需天数 leadTimeDays（正整数）', positiveInt);
    const cover = num('coverDays', '新货要覆盖的天数 coverDays（正整数）', positiveInt);
    const safety = num('safetyDays', '安全库存天数 safetyDays（非负）', n => n >= 0);
    if (missing.length) {
      return { ...res, status: 'PARTIAL', note: '缺少或需核对交期、覆盖天数或安全天数，只给续航，不给补货量。' };
    }
    const end = safeInt(lead - 1 + cover, '补货窗口');
    const casePack = optionalNumber(r.casePack, '每箱件数 casePack', positiveInt);
    const moq = optionalNumber(r.moq, '最低订量 moq', wholeUnits) ?? 0;
    const unitCost = optionalNumber(r.unitCost, '采购单价 unitCost', n => n >= 0);
    const buffer = adDecimal(safety);
    res.情景 = scenarios.map((m) => {
      const demand = adMultiply(rate, adDecimal(m));
      const beforeA = projectStock(arrivals, demand, 1, lead - 1, BigInt(sellable) * demand.d);
      const window = projectStock(arrivals, demand, lead, end, beforeA.stock);
      const gap = buffer.n * demand.n - window.lowest * buffer.d;
      const scale = demand.d * buffer.d;
      const need = gap > 0n ? safeInt((gap + scale - 1n) / scale, '补货需求') : 0;
      const minimum = need > 0 ? Math.max(need, moq) : 0;
      const cartons = casePack === null ? null : Math.ceil(minimum / casePack);
      const qty = cartons === null ? minimum : safeInt(cartons * casePack, '整箱件数');
      return {
        需求倍数: m, 需要件数: need, 建议件数: qty, 箱数: cartons, 超出需求件数: qty - need,
        新货可售前预计失销件数: safeInt(adRoundedInteger({ n: beforeA.lost, d: demand.d }, 0), '失销量'),
        新货可售前断货日: beforeA.stockout,
        采购金额: unitCost === null ? null : fromCents(safeInt(adRoundedInteger(adMultiply(adDecimal(unitCost), adDecimal(qty))), '采购金额')),
      };
    });
    if (res.预计断货天数 !== null && res.预计断货天数 < lead) {
      res.warnings.push(`按当前速度第 ${res.预计断货天数} 天断货，早于新货可售（第 ${lead} 天）：期间的失销量不会被这次补货补回，需要考虑加急、空运或控速。`);
    }
    if (casePack === null) res.warnings.push('没有箱规，只给件数，不给箱数。');
    res.status = 'SCENARIO';
    res.口径 = `窗口 = 第 ${lead} 天到第 ${end} 天（共 ${cover} 天），每天卖完后至少留 ${safety} 天库存；在途按“当天结束入库、次日可卖”计。新货到之前卖不出去的量单独列出，不计入补货量。需求倍数是情景，不是预测概率。`;
    return res;
  });
}

// ---------- 利润桥 ----------
// items: [{ name, amount, category: revenue|fee|ads|cogs|refund|adjustment|other, status: INCLUDED|NETTED|EXTRA_PAID|ESTIMATED|UNKNOWN|USER_EXCLUDED }]
//  revenue 正数 = 收入；fee/ads/cogs/refund/other 填正数 = 扣减；adjustment 按原符号（正 = 加，负 = 减）。
//  某个核心项确实为 0（比如本期没有退款）也要填一行 amount=0，表示“已确认为 0”，否则视为缺项。
const CORE = { revenue: '收入', fee: '平台/配送费', ads: '广告费', cogs: '售出成本', refund: '退款' };
const PROFIT_CATEGORIES = new Set([...Object.keys(CORE), 'adjustment', 'other']);
const PROFIT_STATUSES = new Set(['INCLUDED', 'NETTED', 'EXTRA_PAID', 'ESTIMATED', 'UNKNOWN', 'USER_EXCLUDED']);
const EVIDENCE_STATUS = new Map([
  ['MATCHED_ACTUAL', 'INCLUDED'], ['OBSERVED_FEE_ESTIMATE', 'ESTIMATED'],
  ['CONFIRMED_COST_ESTIMATE', 'ESTIMATED'], ['HISTORICAL_UNVERIFIED', 'UNKNOWN'],
]);

export function profitBridge({ items, currency }) {
  if (!Array.isArray(items) || !items.length) throw new Error('items 不能为空');
  const lines = [];
  const warnings = [];
  let subtotal = 0;
  const present = new Set();
  const unknown = [];
  const estimated = [];
  for (const item of items) {
    if (!PROFIT_CATEGORIES.has(item?.category)) throw new Error('利润桥 category 无效，请核对收支分类。');
    const mapped = EVIDENCE_STATUS.get(item.status);
    const it = mapped ? { ...item, evidenceStatus: item.status, status: mapped } : item;
    const st = it.status === undefined ? 'INCLUDED' : it.status;
    if (!PROFIT_STATUSES.has(st)) throw new Error('利润桥 status 无效，请核实每笔金额的纳入状态。');
    const c = toCents(it.amount);
    if (st === 'UNKNOWN' || c === null) { unknown.push(it.name); lines.push({ ...it, status: 'UNKNOWN', 计入: false }); continue; }
    if (st === 'NETTED' || st === 'USER_EXCLUDED') { lines.push({ ...it, 计入: false, 说明: st === 'NETTED' ? '已含在其他净额里，不再扣' : '本次用户指定排除（不自动延续到最终总账）' }); continue; }
    const signed = it.category === 'revenue' ? c : it.category === 'adjustment' ? c : -Math.abs(c);
    subtotal = safeInt(subtotal + signed, '利润桥金额');
    present.add(it.category);
    if (st === 'ESTIMATED') estimated.push(it.name);
    if (st === 'EXTRA_PAID') warnings.push(`“${it.name}”标为另付费用：先确认它没有被资本化进采购成本、也没有在其他分项里扣过，否则会重复扣。`);
    lines.push({ ...it, 计入: true, 计入金额: fromCents(signed) });
  }
  const missingCore = Object.keys(CORE).filter((k) => !present.has(k));
  const complete = missingCore.length === 0 && unknown.length === 0;
  return {
    currency: currency || null,
    lines,
    已知收支小计: fromCents(subtotal),
    经营利润: complete ? fromCents(subtotal) : null,
    状态: complete ? (estimated.length ? 'ESTIMATE' : 'COMPLETE_INPUTS') : 'KNOWN_SUBTOTAL_ONLY',
    状态说明: complete
      ? (estimated.length ? '核心项齐全，但含估算项：这是暂定利润。' : '核心项齐全且都有依据：期间经营利润（仍不等于结算后的最终利润）。')
      : '缺核心项或有未知项：只能叫“已知收支小计”，不能叫利润。',
    缺少的核心项: missingCore.map((k) => CORE[k]),
    未知项: unknown,
    估算项: estimated,
    提醒: warnings,
  };
}
