import assert from 'node:assert/strict';
import test from 'node:test';
import { profitBridge, replenishment } from '../lib/calc.js';

function profits(amount, status) {
  return profitBridge({ currency: 'USD', items: [
    { name: '收入', category: 'revenue', amount: 1000 },
    { name: '平台费', category: 'fee', amount: 150 },
    { name: '广告', category: 'ads', amount: 120 },
    { name: '退款', category: 'refund', amount: 0 },
    { name: '成本', category: 'cogs', amount, status },
  ] });
}

test('利润桥：空白金额不等于已核实为零', () => {
  for (const amount of ['   ', '\t', false, [], null]) {
    const r = profits(amount, 'INCLUDED');
    assert.equal(r.经营利润, null);
    assert.equal(r.已知收支小计, 730);
    assert.deepEqual(r.未知项, ['成本']);
  }
  assert.equal(profits(0, 'INCLUDED').经营利润, 730);
  assert.equal(profits('300.00', 'INCLUDED').经营利润, 430);
});

test('利润桥：估算指引中的证据分级不会被当作已核实', () => {
  for (const status of ['OBSERVED_FEE_ESTIMATE', 'CONFIRMED_COST_ESTIMATE']) {
    const r = profits(300, status);
    assert.equal(r.经营利润, 430);
    assert.equal(r.状态, 'ESTIMATE');
    assert.deepEqual(r.估算项, ['成本']);
  }
  const r = profits(300, 'HISTORICAL_UNVERIFIED');
  assert.equal(r.经营利润, null);
  assert.equal(r.已知收支小计, 730);
  assert.equal(profits(300, 'MATCHED_ACTUAL').状态, 'COMPLETE_INPUTS');
  assert.throws(() => profits(300, 'ESTIMTAED'), /status/);
});

function plan(patch) {
  return replenishment({ rows: [{ sku: 'A', dailySales: 10, sellable: 20,
    leadTimeDays: 3, coverDays: 10, casePack: 10, ...patch }], scenarios: [1] })[0];
}

test('补货：缺安全天数仅显示续航，确认零天和三天各自计算', () => {
  for (const safetyDays of [undefined, null, '', '  ', false]) {
    const r = plan({ safetyDays });
    assert.equal(r.status, 'PARTIAL');
    assert.equal(r.情景, undefined);
    assert.equal(r.当前可售天数, 2);
    assert.ok(r.missing.some(label => label.includes('safetyDays')));
  }
  assert.equal(plan({ safetyDays: 0 }).情景[0].建议件数, 100);
  assert.equal(plan({ safetyDays: 3 }).情景[0].建议件数, 130);
});

test('补货：十天刚好清零且当晚入库，按小数日销推演不能误报断货', () => {
  const base = { dailySales: 10.2, sellable: 102, leadTimeDays: 12, safetyDays: 0,
    inbound: [{ qty: 102, availableInDays: 10 }] };
  const r = plan(base);
  assert.equal(r.预计断货天数, 21);
  assert.equal(r.情景[0].新货可售前断货日, null);
  assert.deepEqual(r.warnings, []);
  assert.equal(plan({ ...base, sellable: 101 }).预计断货天数, 10);
  assert.equal(plan({ ...base, dailySales: 10.200000000001 }).预计断货天数, 10);
});

test('补货：采购价空白不报零支出，整箱和最低订量只接受整数', () => {
  const scenario = patch => plan({ safetyDays: 0, ...patch }).情景[0];
  for (const unitCost of ['  ', '', null, undefined]) assert.equal(scenario({ unitCost }).采购金额, null);
  assert.equal(scenario({ unitCost: 0 }).采购金额, 0);
  assert.equal(scenario({ unitCost: '1.005' }).采购金额, 100.5);
  assert.equal(scenario({ casePack: ' ', moq: 101 }).箱数, null);
  assert.equal(scenario({ casePack: 12, moq: 101 }).建议件数, 108);
  for (const patch of [{ casePack: 2.5 }, { casePack: -1 }, { moq: 4.2 }, { unitCost: -1 }]) {
    assert.throws(() => scenario(patch), /casePack|moq|unitCost/);
  }
});

test('补货：到货日期、库存和需求情景不得静默使用异常输入', () => {
  assert.equal(plan({ safetyDays: 0, leadTimeDays: 2.5 }).status, 'PARTIAL');
  assert.equal(plan({ safetyDays: 0, coverDays: 2.5 }).status, 'PARTIAL');
  assert.equal(plan({ safetyDays: 0, sellable: -1 }).status, 'INCOMPLETE');
  assert.equal(plan({ safetyDays: 0, sellable: 1.5 }).status, 'INCOMPLETE');
  const r = plan({ safetyDays: 0, inbound: [{ qty: 100, availableInDays: '  ' }] });
  assert.equal(r.预计断货天数, 3);
  assert.ok(r.warnings.some(w => w.includes('没有可售日期')));
  for (const inbound of [[{ qty: 10, availableInDays: 2.5 }], [{ qty: -10, availableInDays: 2 }], [{ qty: '', availableInDays: 1 }]]) {
    assert.throws(() => plan({ safetyDays: 0, inbound }), /在途/);
  }
  for (const scenarios of [[], [-1], [NaN], [null]]) {
    assert.throws(() => replenishment({ rows: [{}], scenarios }), /scenarios/);
  }
});

test('补货：覆盖窗口在每批到货前检查短缺，小于十亿分之一的真缺口也向上取整', () => {
  const row = { safetyDays: 0, leadTimeDays: 1, dailySales: 10.2, sellable: 102, casePack: 1 };
  assert.equal(plan(row).情景[0].需要件数, 0);
  assert.equal(plan({ ...row, dailySales: 10.200000000001 }).情景[0].需要件数, 1);
  const inbound = [{ qty: 200, availableInDays: 6 }, { qty: 5, availableInDays: 2 }, { qty: 10, availableInDays: 2 }];
  const p = plan({ ...row, dailySales: 10, sellable: 10, leadTimeDays: 4, safetyDays: 0.5, inbound }).情景[0];
  assert.equal(p.新货可售前断货日, 2);
  assert.equal(p.新货可售前预计失销件数, 10);
  assert.equal(p.需要件数, 30);
});

test('利润桥：十进制金额按分计，异常类别和无法安全表示的金额不得产生完整利润', () => {
  assert.equal(profits('1.005').经营利润, 728.99);
  assert.equal(profits('0x10').经营利润, null);
  assert.throws(() => profits(Number.MAX_VALUE), /金额/);
  assert.throws(() => profitBridge({ items: [{ category: 'reveenue', amount: 20 }] }), /category/);
});
