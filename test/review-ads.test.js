import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { requestAdsReport, collectAdsReport } from '../lib/ads.js';
import { updateConfig } from '../lib/config.js';
import { setSecret } from '../lib/secrets.js';
import { isolate } from './helpers.js';
import { adReportRows } from '../lib/ad-report-rows.js';
import { reviewAdPerformance } from '../lib/ad-performance.js';

const home = isolate();
const file = path.join(home, 'reports', 'synthetic.json');
fs.mkdirSync(path.dirname(file), { recursive: true });
test.after(() => fs.rmSync(home, { recursive: true, force: true }));
const current = { startDate: '2025-10-01', endDate: '2025-10-01' };
const report = { api: 'v3', store: 'SIM', marketplace: 'US', ...current, collectedAt: '2025-10-20T15:00:00Z' };
const sample = { date: current.endDate, campaignId: 'C', clicks: 10, purchases7d: 0, sales7d: 0, cost: 8 };
const timezone = 'America/Los_Angeles';
function read(meta, rows = [sample], options = {}) {
  fs.writeFileSync(file, JSON.stringify(rows));
  fs.writeFileSync(file + '.meta.json', JSON.stringify(meta));
  const result = adReportRows({ file, entityType: 'campaign', current, timezone, ...options });
  result.reviewInput.evidenceKind = 'simulation';
  return result;
}
const codes = input => reviewAdPerformance(input).priorityActions.map(x => x.code);

test('a report collected too early never matures on disk, even if downloaded again later', () => {
  for (const extra of [{ collectedAt: '2025-10-02T13:00:00Z' }, {},
    { originalRequestedAt: Date.parse('2025-10-02T13:00:00Z') },
    { originalRequestedAt: Date.parse('2025-10-21T13:00:00Z') },
    { originalRequestedAt: Date.parse('2025-10-15T13:00:00Z'), dataAsOf: '2025-10-03T12:00:00Z' }]) {
    const r = read({ ...report, ...extra });
    assert.notEqual(r.reviewInput.rows[0].current.attributionMature, true);
    assert.match(r.gaps.join(' '), /重新申请/);
    assert.deepEqual(codes(r.reviewInput), ['COMPLETE_DATA']);
  }
});

test('check maturity at original request in profile timezone, including midnight', () => {
  for (const [time, expected] of [['2025-10-09T06:59:59Z', false], ['2025-10-09T07:00:00Z', true]]) {
    const r = read({ ...report, originalRequestedAt: Date.parse(time) });
    assert.equal(r.reviewInput.rows[0].current.attributionMature, expected);
    assert.deepEqual(codes(r.reviewInput), [expected ? 'ZERO_ORDER_REVIEW' : 'COMPLETE_DATA']);
  }
});

test('ad spend aggregation and floor checks preserve decimal boundaries', () => {
  const meta = { ...report, originalRequestedAt: Date.parse('2025-10-10T13:00:00Z') };
  for (const [amounts, before, floor, gap] of [
    [[9.79], 15, 5.20, 0.01], [[9.80], 15, 5.20, 0], [[9.81], 15, 5.20, -0.01],
    [[0.1, 0.2], 0.5, 0.20, 0], [[0.30001], 0.5, 0.20, -0.00001],
  ]) {
    const { reviewInput } = read(meta, amounts.map(cost => ({ ...sample, cost, purchases7d: 2, sales7d: cost })));
    assert.equal(reviewInput.rows[0].current.metrics.sales, reviewInput.rows[0].current.metrics.spend);
    reviewInput.rows[0].economics = { source: 'SIM', quality: 'verified', contributionBeforeAds: before, profitFloor: floor };
    const r = reviewAdPerformance(reviewInput).rows[0];
    assert.equal(r.economics.profitFloorGap, gap);
    assert.equal(r.candidates.some(c => c.code === 'ECONOMICS_REVIEW'), gap < 0);
    assert.ok(r.candidates.every(c => !/-0\.00(?![0-9])/.test(c.reason)));
  }
});

test('listing keywords split across fields are covered as individual words only',
  { skip: spawnSync('python3', ['--version']).status !== 0 && '未安装 python3' }, () => {
    const cwd = fileURLToPath(new URL('../skills/write-amazon-listing/scripts/', import.meta.url));
    const code = `from audit_listing import audit
for title, bullets, exact in [('Lamp for Home', ['Office friendly'], False), ('Lamp', ['For home', 'Office friendly'], False), ('Lamp for Home Office', [], True)]:
    r = audit(dict(title=title, bullets=bullets, keywords=['home office']))['keyword_coverage'][0]
    assert r['token_covered_across_fields']
    assert r['exact_visible_phrase'] == exact
`;
    const proc = spawnSync('python3', ['-B', '-c', code], { cwd, encoding: 'utf8' });
    assert.equal(proc.status, 0, proc.stderr);
  });

test('old v1 reports need a known attribution period before a zero-order review', () => {
  const meta = { ...report, api: 'v1', originalRequestedAt: Date.parse('2025-10-19T13:00:00Z') };
  const rows = [{ 'date.value': current.endDate, 'campaign.id': 'C', 'adProduct.value': 'SP',
    'metric.clicks': 11, 'metric.totalCost': 3, 'metric.purchases': 0, 'metric.sales': 0 }];
  for (const [window, mature] of [[null, false], ['unknown', false], ['30d click', false], ['14d click', true]]) {
    const basisOverride = window ? { attributionWindow: window, salesScope: 'COMBINED', source: 'SIM' } : undefined;
    const r = read(meta, rows, { basisOverride });
    assert.equal(r.reviewInput.rows[0].current.attributionMature, mature);
    assert.equal(codes(r.reviewInput).includes('ZERO_ORDER_REVIEW'), mature);
  }
});

test('invalid dates, skipped report rows or missed spend cannot create a confirmed loss', () => {
  const meta = { ...report, collectedAt: '2025-12-01T00:00:00Z', originalRequestedAt: Date.parse('2025-10-10T15:00:00Z') };
  for (const [data, rows] of [
    [{ ...meta, dataAsOf: '2025-11-31T00:00:00Z' }, [sample]],
    [meta, [sample, { ...sample, campaignId: null, purchases7d: 2 }]],
    [meta, [sample, { ...sample, cost: '  ' }]],
    [meta, [sample, { ...sample, sales7d: null }]],
  ]) {
    const { reviewInput } = read(data, rows);
    const item = reviewInput.rows[0];
    item.economics = { source: 'SIM', quality: 'verified', contributionBeforeAds: 0, profitFloor: 10 };
    if (rows[1]?.cost === '  ') assert.equal(item.current.metrics.spend, null);
    if (rows[1]?.sales7d === null) assert.equal(item.current.metrics.sales, null);
    assert.equal(reviewAdPerformance(reviewInput).rows[0].economics.status, 'UNAVAILABLE');
  }
});

test('reusing and collecting the same SP report keeps its original request date, including a 425 duplicate', async t => {
  const alias = 'SIM', reportId = '12345678-1234-1234-1234-123456789012';
  updateConfig(cfg => { cfg.stores[alias] = { region: 'NA', defaultMarketplace: 'US', marketplaces: ['US','CA'], ads: { profiles: { US: '1', CA: '2' } } }; });
  setSecret('ads:SIM', { clientId: 'DEMO', clientSecret: 'DEMO', refreshToken: 'DEMO' });
  const then = Date.parse('2025-10-02T13:00:00Z');
  let created = false, seenScope;
  t.mock.timers.enable({ apis: ['Date'], now: then });
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const route = new URL(url).pathname;
    if (route === '/auth/o2/token') return Response.json({ access_token: 'SIM' });
    if (route === '/reporting/reports') {
      if (created) return Response.json({ message: 'duplicate of: ' + reportId }, { status: 425 });
      created = true;
      return Response.json({ reportId });
    }
    if (route === '/reporting/reports/' + reportId) {
      seenScope = options.headers['Amazon-Advertising-API-Scope'];
      return Response.json({ status: 'COMPLETED', url: 'https://synthetic.invalid/demo' });
    }
    if (route === '/demo') return Response.json([sample]);
    return Response.json({ message: 'unexpected synthetic request' }, { status: 400 });
  });
  const params = { ...current, marketplace: 'CA', preset: 'sp_search_terms' };
  const first = await requestAdsReport(alias, params);
  assert.equal(first.originalRequestedAt, then);
  t.mock.timers.tick(3600000);
  assert.equal((await requestAdsReport(alias, params)).reused, true);
  t.mock.timers.setTime(Date.parse('2025-10-20T15:00:00Z'));
  const duplicate = await requestAdsReport(alias, { ...params, reuseHours: 0 });
  assert.equal(duplicate.originalRequestedAt, then);
  await assert.rejects(collectAdsReport(alias, reportId, { marketplace: 'US' }), /站点不一致/);
  const got = await collectAdsReport(alias, reportId);
  assert.equal(seenScope, '2');
  const r = adReportRows({ file: got.file, entityType: 'campaign', current, timezone });
  assert.equal(r.summary.attributionReference.date, '2025-10-02');
  assert.equal(r.reviewInput.rows[0].current.attributionMature, false);
});
