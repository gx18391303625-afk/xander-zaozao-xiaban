import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../skills/xander-operations/scripts/import_report.py', import.meta.url));
const noPython = spawnSync('python3', ['--version']).status !== 0;
const run = (src, out) => spawnSync('python3', ['-B', script, src, '--output', out], { encoding: 'utf8' });

test('报表预处理在本机实际导出，保持零值、行数和多行内容，不覆盖已有文件', { skip: noPython }, t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'report-test-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'data.csv');
  const out = path.join(dir, 'output.csv');
  const body = 'sku,purchase_cost,currency,note\nDEMO,0,USD,"part 1\r\npart 2"\n';
  fs.writeFileSync(src, body);
  const res = run(src, out);
  assert.equal(res.status, 0, res.stderr);
  assert.equal(fs.readFileSync(out, 'utf8'), body);
  const manifest = JSON.parse(fs.readFileSync(path.join(dir, 'output.manifest.json'), 'utf8'));
  assert.equal(manifest.expectedRows, 1);
  assert.deepEqual(JSON.parse(res.stdout), manifest);
  fs.writeFileSync(src, body.replace('DEMO', 'CHANGED'));
  assert.notEqual(run(src, out).status, 0);
  assert.equal(fs.readFileSync(out, 'utf8'), body);
});

test('报表预处理拒绝只有空格差异的重复表头和错列记录', { skip: noPython }, t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'report-invalid-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'data.csv');
  const out = path.join(dir, 'output.csv');
  for (const body of ['sku, price,price \nTEST,1,2\n', 'sku,price\nTEST,1,2\n']) {
    fs.writeFileSync(src, body);
    assert.notEqual(run(src, out).status, 0);
    assert.equal(fs.existsSync(out), false);
    assert.equal(fs.existsSync(path.join(dir, 'output.manifest.json')), false);
  }
});

test('引号内单独的回车在转换后仍属于同一个单元格', { skip: noPython }, t => {
  const dir = fs.mkdtempSync(path.join(tmpdir(), 'report-cr-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const src = path.join(dir, 'data.csv');
  const out = path.join(dir, 'output.csv');
  fs.writeFileSync(src, 'sku,note\r\nA,"hello\rworld"\r\n');
  const result = run(src, out);
  assert.equal(result.status, 0, result.stderr);
  const read = spawnSync('python3', ['-B', '-c',
    "import csv,json,sys; print(json.dumps(list(csv.reader(open(sys.argv[1], newline='')))))", out], { encoding: 'utf8' });
  assert.equal(read.status, 0, read.stderr);
  const rows = JSON.parse(read.stdout);
  assert.equal(rows.length, JSON.parse(result.stdout).expectedRows + 1);
  assert.deepEqual(rows, [['sku','note'], ['A','hello\rworld']]);
});
