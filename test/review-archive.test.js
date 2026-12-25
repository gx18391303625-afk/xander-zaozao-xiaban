import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { isolate } from './helpers.js';
import { setFact, factsFor, overview, history, listStores, importCsv, closeArchive } from '../lib/archive.js';

const tmp = isolate();
test.after(() => { closeArchive(); fs.rmSync(tmp, { recursive: true, force: true }); });
const quote = (store, sku, value, effective_from) =>
  setFact(store, { sku, field: 'purchase_cost', value, currency: 'USD', effective_from, source: 'synthetic' });

test('档案概览按生效日选当前成本，预录未来报价不替换当前值', () => {
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
  const current = quote('DEMO', 'SAMPLE', 8, today);
  const scheduled = quote('DEMO', 'SAMPLE', 12, tomorrow);
  assert.equal(overview('DEMO', 'SAMPLE').facts[0].value, '8');
  assert.equal(factsFor('DEMO', 'SAMPLE', { asOf: tomorrow })[0].value, '12');
  assert.equal(factsFor('DEMO', 'SAMPLE', { asOf: today })[0].value, '8');
  assert.equal(scheduled.replaced, null);
  assert.match(scheduled.note, /尚未生效/);
  assert.equal(overview('DEMO', 'SAMPLE').facts[0].superseded_by, undefined);
  const corrected = quote('DEMO', 'SAMPLE', 0, today);
  assert.equal(corrected.replaced.id, current.id);
  assert.equal(overview('DEMO', 'SAMPLE').facts[0].value, '0');
  assert.equal(overview('DEMO', 'SAMPLE', { asOf: tomorrow }).facts[0].value, '12');
  const rows = history('DEMO', 'SAMPLE');
  assert.deepEqual(rows.map(r => r.value), ['12', '0', '8']);
  assert.deepEqual(rows.map(r => r.effectiveStatus), ['待生效', '当前有效', '已被取代']);
  assert.equal(rows[2].superseded_by, corrected.id);
  assert.equal(rows[1].superseded_by, undefined);
});

test('同店、不同店与无 SKU 的记录按日期独立计数，顺序颠倒和同日改价都保留', () => {
  const store = 'DATES';
  quote(store, 'ONE', 15, '2099-01-01');
  assert.equal(overview(store).factCount, 0);
  assert.equal(listStores().find(row => row.store === store).facts, 0);
  quote(store, 'ONE', 5, '2001-01-01');
  const last = quote(store, 'ONE', 7, '2001-03-01');
  const middle = quote(store, 'ONE', 6, '2001-02-01');
  quote(store, 'TWO', 8, '2001-03-01');
  quote(store, null, 10, '2001-01-01');
  quote(store, null, 11, '2001-02-01');
  quote('OTHER', 'ONE', 99, '2001-01-01');
  const date = { asOf: '2001-02-01' };
  const ov = overview(store, 'ONE', date);
  assert.equal(ov.factsAsOf, date.asOf);
  assert.equal(ov.storeFacts[0].value, '11');
  assert.equal(ov.facts[0].value, '6');
  assert.equal(ov.facts[0].superseded_at, undefined);
  assert.equal(overview(store, null, date).factCount, 2);
  assert.equal(overview(store).factCount, 3);
  assert.equal(listStores().find(row => row.store === store).facts, 3);
  const rows = history(store, 'ONE', 'purchase_cost');
  assert.deepEqual(rows.map(r => r.value), ['15', '7', '6', '5']);
  assert.equal(rows[3].superseded_by, middle.id);
  assert.equal(rows[2].superseded_by, last.id);
});

test('生效日与查询日拒绝不规范日期，空白金额不等于 0', () => {
  for (const bad of ['2025-02-29', '2024-2-29', '2024-02-31', '2024-13-01', '2024-01-01T00:00:00Z', ' ', 20240101]) {
    assert.throws(() => quote('INVALID', 'A', 2, bad), /YYYY-MM-DD/);
    assert.throws(() => overview('INVALID', 'A', { asOf: bad }), /asOf/);
    assert.throws(() => factsFor('INVALID', null, { asOf: bad }), /asOf/);
  }
  assert.throws(() => quote('INVALID', 'A', '   ', '2024-02-29'), /value/);
  assert.equal(history('INVALID', 'A').length, 0);
  quote('VALID', 'A', 0, '2024-02-29');
  assert.equal(factsFor('VALID', 'A', { asOf: '2024-02-29' })[0].value, '0');
});

function invalidCsv(body, expected) {
  const f = path.join(tmp, 'invalid.csv');
  fs.writeFileSync(f, body);
  for (const dryRun of [true, false]) {
    assert.throws(() => importCsv('INVALID', f, { dryRun }), expected);
    assert.equal(overview('INVALID').factCount, 0);
    assert.equal(history('INVALID', 'SAMPLE').length, 0);
  }
}

test('档案预览与导入拒绝去空格后重复的成本列', () => {
  invalidCsv('sku,purchase_cost, purchase_cost ,currency\nSAMPLE,8,12,USD\n', /重复/);
});

test('档案预览与导入拒绝列数错误，前一条有效记录也不落库', () => {
  const prefix = 'sku,purchase_cost,currency\nSAMPLE,8,USD\n';
  invalidCsv(prefix + 'SAMPLE,8,12,USD\n', /列数/);
  invalidCsv(prefix + 'SAMPLE,8\n', /列数/);
});

test('长表缺字段、空记录和错误日期不能悄悄通过预览', () => {
  invalidCsv('sku,field,value\nSAMPLE,,1\n', /field/);
  invalidCsv('sku,field,value\nSAMPLE,purchase_cost,\n', /value/);
  invalidCsv('sku,field,value\nSAMPLE,purchase_cost,8\n\n', /空白/);
  invalidCsv('sku,purchase_cost,effective_from\nSAMPLE,8,2025-02-29\n', /YYYY-MM-DD/);
});

test('长表可导入确认过的 0，预览不改实际值', () => {
  const f = path.join(tmp, 'zero.csv');
  fs.writeFileSync(f, 'sku,field,value,currency,effective_from\nSAMPLE,purchase_cost,0,USD,\n');
  assert.equal(importCsv('ZERO', f, { dryRun: true }).wouldImport, 1);
  assert.deepEqual(factsFor('ZERO', 'SAMPLE'), []);
  assert.equal(importCsv('ZERO', f).imported, 1);
  assert.equal(factsFor('ZERO', 'SAMPLE')[0].value, '0');
});

test('旧档案曾提前替换当前值，按日期修正读数且不改原记录', () => {
  const current = quote('LEGACY', 'SKU', 6, '2019-01-01');
  const next = quote('LEGACY', 'SKU', 8, '2099-01-01');
  const db = new DatabaseSync(path.join(tmp, 'archive.db'));
  try {
    db.prepare('UPDATE facts SET superseded_by=?, superseded_at=? WHERE id=?')
      .run(next.id, '2024-01-01T00:00:00.000Z', current.id);
    assert.equal(overview('LEGACY', 'SKU').facts[0].value, '6');
    assert.equal(factsFor('LEGACY', 'SKU')[0].superseded_at, undefined);
    assert.equal(history('LEGACY', 'SKU')[1].superseded_by, undefined);
    assert.equal(db.prepare('SELECT superseded_by FROM facts WHERE id=?').get(current.id).superseded_by, next.id);
    assert.equal(overview('LEGACY', 'SKU', { asOf: '2099-01-01' }).facts[0].value, '8');
  } finally { db.close(); }
});
