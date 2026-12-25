// 店铺档案库：存亚马逊后台没有的信息（采购价、头程、箱规、交期、认证、决策和待办）。
// 用 Node 自带的 SQLite，数据只在本机 archive.db 里。
// 规则：每条事实都记来源和生效日期；改价不覆盖旧值，旧值标记为“已被取代”，可随时查历史。
import fs from 'node:fs';
import { FILES, ensureHome } from './paths.js';
import { parseCsv } from './csv.js';

// Library imports must not replace process-wide warning handlers in an embedding host.
// The standalone MCP entry handles its own SQLite warning output.
import { DatabaseSync } from 'node:sqlite';

// 推荐字段（可以用别的字段名，但这些名字会被利润/补货计算直接识别）
export const STANDARD_FIELDS = {
  purchase_cost: '采购单价（每个可售单位）',
  first_leg_cost: '头程运费（每个可售单位）',
  other_unit_cost: '其他单件成本（包装、贴标、质检等）',
  case_pack_qty: '箱规：每箱件数',
  carton_dimensions: '外箱尺寸',
  carton_weight: '外箱重量',
  production_lead_days: '生产交期（天）',
  sea_transit_days: '海运时效（天）',
  air_transit_days: '空运时效（天）',
  moq: '最小起订量',
  safety_stock_days: '安全库存天数',
  supplier: '供应商',
  certification: '认证（名称、编号、有效期、覆盖范围）',
  target_margin: '目标利润率',
  min_profit_per_unit: '每件最低利润底线',
};

let db = null;
function open() {
  if (db) return db;
  ensureHome();
  db = new DatabaseSync(FILES.archive());
  db.exec(`
    PRAGMA busy_timeout = 10000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS stores (
      store TEXT PRIMARY KEY, note TEXT, created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS products (
      store TEXT NOT NULL, sku TEXT NOT NULL, asin TEXT, parent_asin TEXT, title TEXT, variant TEXT,
      marketplace TEXT, note TEXT, updated_at TEXT NOT NULL, PRIMARY KEY (store, sku)
    );
    CREATE TABLE IF NOT EXISTS facts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store TEXT NOT NULL, sku TEXT, field TEXT NOT NULL, value TEXT NOT NULL,
      unit TEXT, currency TEXT, effective_from TEXT, source TEXT NOT NULL, note TEXT,
      recorded_at TEXT NOT NULL, superseded_at TEXT, superseded_by INTEGER
    );
    CREATE INDEX IF NOT EXISTS facts_lookup ON facts (store, sku, field, superseded_at);
    CREATE INDEX IF NOT EXISTS facts_by_day ON facts (store, sku, field, effective_from DESC, id DESC);
    CREATE TABLE IF NOT EXISTS notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      store TEXT NOT NULL, sku TEXT, kind TEXT NOT NULL, text TEXT NOT NULL,
      created_at TEXT NOT NULL, done_at TEXT
    );
  `);
  return db;
}

export function closeArchive() {
  if (db) { db.close(); db = null; }
}

const now = () => new Date().toISOString();
const norm = (s) => (s === undefined || s === null || s === '' ? null : String(s));

function ensureStore(store) {
  open().prepare('INSERT OR IGNORE INTO stores (store, created_at) VALUES (?, ?)').run(store, now());
}

export function upsertProduct(store, { sku, asin, parent_asin, title, variant, marketplace, note }) {
  if (!sku) throw new Error('sku 必填');
  ensureStore(store);
  open().prepare(`INSERT INTO products (store, sku, asin, parent_asin, title, variant, marketplace, note, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(store, sku) DO UPDATE SET asin=COALESCE(excluded.asin, asin), parent_asin=COALESCE(excluded.parent_asin, parent_asin),
      title=COALESCE(excluded.title, title), variant=COALESCE(excluded.variant, variant), marketplace=COALESCE(excluded.marketplace, marketplace),
      note=COALESCE(excluded.note, note), updated_at=excluded.updated_at`)
    .run(store, sku, norm(asin), norm(parent_asin), norm(title), norm(variant), norm(marketplace), norm(note), now());
  return getProduct(store, sku);
}

function dayKey(value, label) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value) {
    throw new Error(`${label} 必须为有效日期 YYYY-MM-DD`);
  }
  return value;
}

// 旧版可能在预录未来报价时就写入 superseded_at。按有效日和同日录入顺序取值，保留原始档案。
const effectiveOn = "effective_from <= ? AND date(effective_from, '+0 days') = effective_from";
const currentColumns = 'id, store, sku, field, value, unit, currency, effective_from, source, note, recorded_at';

export function setFact(store, { sku = null, field, value, unit, currency, effective_from, source, note }) {
  if (!field || !String(field).trim()) throw new Error('field 必填');
  if (value == null || !String(value).trim()) throw new Error('value 不能为空；不知道就别记，留空比记错好。');
  if (!source || !String(source).trim()) throw new Error('source 必填：写清楚来源，比如“用户口述 2026-10-22”或“工厂报价单 PI-123”。');
  const timestamp = now();
  const today = timestamp.slice(0, 10);
  const eff = dayKey(effective_from ?? today, 'effective_from');
  const d = open();
  const key = norm(sku);
  // 批量导入已有外层事务。单条录入也要保证读取当前值与追加历史不可分割。
  d.exec('SAVEPOINT record_fact');
  try {
    ensureStore(store);
    const current = d.prepare(`SELECT id, value, effective_from FROM facts
      WHERE store=? AND sku IS ? AND field=? AND ${effectiveOn}
      ORDER BY effective_from DESC, id DESC LIMIT 1`).get(store, key, field, today);
    const info = d.prepare(`INSERT INTO facts (store, sku, field, value, unit, currency, effective_from, source, note, recorded_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(store, key, field, String(value), norm(unit), norm(currency), eff, source, norm(note), timestamp);
    const id = Number(info.lastInsertRowid);
    const result = { id, replaced: null };
    if (eff > today) {
      result.note = `已记录未来值（${eff} 起），尚未生效。${current ? '当前值仍是 ' + current.value + '。' : '目前没有生效值。'}`;
    } else if (current && eff < current.effective_from) {
      d.prepare('UPDATE facts SET superseded_at=?, superseded_by=? WHERE id=?').run(timestamp, current.id, id);
      result.note = `这是更早生效的历史值，当前值仍是 ${current.value}（${current.effective_from} 起）。`;
    } else if (current) {
      d.prepare('UPDATE facts SET superseded_at=?, superseded_by=? WHERE id=?').run(timestamp, id, current.id);
      result.replaced = { ...current };
    }
    d.exec('RELEASE record_fact');
    return result;
  } catch (err) {
    d.exec('ROLLBACK TO record_fact; RELEASE record_fact');
    throw err;
  }
}

export function factsFor(store, sku = null, { asOf = now().slice(0, 10) } = {}) {
  const day = dayKey(asOf, 'asOf');
  // 仅对索引中的 id 排序，每个字段只读取一个完整记录。
  return open().prepare(`SELECT ${currentColumns} FROM facts WHERE id IN (
    SELECT id FROM (
      SELECT id, ROW_NUMBER() OVER (PARTITION BY field ORDER BY effective_from DESC, id DESC) AS position
      FROM facts WHERE store=? AND sku IS ? AND ${effectiveOn}
    ) WHERE position=1
  ) ORDER BY field`).all(store, norm(sku), day).map(clean);
}

export function history(store, sku = null, field = null) {
  const today = now().slice(0, 10);
  const rows = open().prepare(`SELECT *, date(effective_from,'+0 days') AS validDay
    FROM facts WHERE store=? AND sku IS ? ${field ? 'AND field=?' : ''}
    ORDER BY field, effective_from DESC, id DESC`).all(store, norm(sku), ...(field ? [field] : []));
  // 预录、倒序补录和同日更正都会改变相邻版本。读时还原关系，不回写旧档案。
  let newer;
  return rows.map(({ validDay, superseded_by, superseded_at, ...row }) => {
    if (!validDay || validDay !== row.effective_from) return { ...clean(row), effectiveStatus: '日期待核' };
    const next = newer?.field === row.field ? newer : null;
    newer = row;
    if (next && (next.effective_from <= today || next.effective_from === row.effective_from)) {
      // 仅在原有替换记录与相邻版本匹配时保留实录时间。未记录的时间不能伪造。
      const recorded = superseded_by === next.id && superseded_at?.slice(0, 10) >= next.effective_from;
      return { ...clean(row), effectiveStatus: '已被取代', superseded_by: next.id,
        ...(recorded ? { superseded_at } : {}) };
    }
    return { ...clean(row), effectiveStatus: row.effective_from > today ? '待生效' : '当前有效' };
  });
}

function clean(r) {
  const o = { ...r };
  for (const k of Object.keys(o)) if (o[k] === null) delete o[k];
  return o;
}

export function getProduct(store, sku) {
  const p = open().prepare('SELECT * FROM products WHERE store=? AND sku=?').get(store, sku);
  return p ? clean(p) : null;
}

// 用 ASIN 反查档案里登记过的 SKU（同一 ASIN 可能对应多个 SKU，例如 FBA/自发货）
export function skusForAsin(store, asin) {
  return open().prepare('SELECT sku FROM products WHERE store=? AND (asin=? OR parent_asin=?) ORDER BY sku').all(store, asin, asin).map((r) => r.sku);
}

const NOTE_KINDS = ['note', 'decision', 'todo', 'progress', 'rule'];

export function overview(store, sku = null, { asOf = now().slice(0, 10) } = {}) {
  dayKey(asOf, 'asOf');
  const d = open();
  const scope = sku ? 'AND (sku=? OR sku IS NULL)' : '';
  const args = sku ? [store, sku] : [store];
  const list = (kind, open_, order, limit) => d.prepare(`SELECT * FROM notes WHERE store=? ${scope} AND kind='${kind}' ${open_ ? 'AND done_at IS NULL' : ''} ORDER BY id ${order} LIMIT ${limit}`).all(...args).map(clean);
  const count = (kind, open_) => d.prepare(`SELECT COUNT(*) AS n FROM notes WHERE store=? ${scope} AND kind='${kind}' ${open_ ? 'AND done_at IS NULL' : ''}`).get(...args).n;
  const memory = {
    factsAsOf: asOf,
    rules: list('rule', true, 'ASC', 100),
    openTodos: list('todo', true, 'DESC', 50),
    openNotes: list('note', true, 'DESC', 20),
    // 已完成的决策也要能被下次看到：“上次为什么这么做”比“还有什么没做”更容易被忘掉
    recentDecisions: list('decision', false, 'DESC', 10),
    recentProgress: list('progress', false, 'DESC', 5),
    memoryCounts: { rules: count('rule', true), openTodos: count('todo', true), openNotes: count('note', true), decisions: count('decision', false), progress: count('progress', false) },
  };
  if (sku) return { store, product: getProduct(store, sku), facts: factsFor(store, sku, { asOf }), storeFacts: factsFor(store, null, { asOf }), ...memory };
  return {
    store,
    storeFacts: factsFor(store, null, { asOf }),
    products: d.prepare('SELECT sku, asin, title, variant, marketplace FROM products WHERE store=? ORDER BY sku').all(store).map(clean),
    factCount: d.prepare(`SELECT COUNT(*) AS n FROM (SELECT 1 FROM facts WHERE store=? AND ${effectiveOn} GROUP BY sku, field)`).get(store, asOf).n,
    ...memory,
  };
}

export function searchNotes(store, { kind, sku, q, includeDone = true, limit = 20, beforeId } = {}) {
  if (kind && !NOTE_KINDS.includes(kind)) throw new Error(`kind 只能是 ${NOTE_KINDS.join(' / ')}`);
  const n = Math.min(100, Math.max(1, Math.trunc(Number(limit)) || 20));
  const where = ['store=?'];
  const args = [store];
  if (kind) { where.push('kind=?'); args.push(kind); }
  if (sku) { where.push('sku=?'); args.push(sku); }
  if (q) { where.push("text LIKE ? ESCAPE '\\'"); args.push(`%${String(q).replace(/[\\%_]/g, '\\$&')}%`); }
  if (!includeDone) where.push('done_at IS NULL');
  if (beforeId) { where.push('id<?'); args.push(Number(beforeId)); }
  const notes = open().prepare(`SELECT * FROM notes WHERE ${where.join(' AND ')} ORDER BY id DESC LIMIT ${n}`).all(...args).map(clean);
  return { notes, nextBeforeId: notes.length === n ? notes[notes.length - 1].id : null };
}

export function listStores() {
  return open().prepare(`SELECT s.store, (SELECT COUNT(*) FROM products p WHERE p.store=s.store) AS products,
    (SELECT COUNT(*) FROM (SELECT 1 FROM facts f WHERE f.store=s.store AND ${effectiveOn} GROUP BY sku, field)) AS facts
    FROM stores s ORDER BY s.store`).all(now().slice(0, 10));
}

export function addNote(store, { sku, kind = 'note', text }) {
  if (!text) throw new Error('text 必填');
  if (!NOTE_KINDS.includes(kind)) throw new Error('kind 只能是 note / decision / todo / progress / rule');
  ensureStore(store);
  const info = open().prepare('INSERT INTO notes (store, sku, kind, text, created_at) VALUES (?, ?, ?, ?, ?)').run(store, norm(sku), kind, text, now());
  return { id: Number(info.lastInsertRowid) };
}

export function completeNote(store, id) {
  if (!Number.isSafeInteger(id) || id <= 0) throw new Error('id 必须是待办编号（正整数）');
  const note = open().prepare('SELECT id, done_at FROM notes WHERE id=? AND store=?').get(id, store);
  if (!note) throw new Error(`店铺“${store}”没有编号 ${id} 的记录；请先用 xander_archive_overview 核对编号。`);
  if (note.done_at) return { id, done: true, alreadyDoneAt: note.done_at };
  open().prepare('UPDATE notes SET done_at=? WHERE id=? AND store=?').run(now(), id, store);
  return { id, done: true };
}

// 从 CSV 批量导入。表头：sku,field,value[,unit,currency,effective_from,source,note]
// 或宽表：sku,purchase_cost,first_leg_cost,case_pack_qty,...（其余列当字段名）
export function importCsv(store, file, { defaultSource, dryRun = false } = {}) {
  const text = fs.readFileSync(file, 'utf8');
  const rows = parseCsv(text);
  if (rows.length < 2) throw new Error('CSV 至少要有表头和一行数据');
  const header = rows[0].map((h) => h.trim());
  if (header.some(h => !h) || new Set(header).size !== header.length) throw new Error('CSV 表头有空白或重复的列名，请先确认。');
  const idx = (n) => header.indexOf(n);
  const long = idx('field') >= 0 && idx('value') >= 0;
  if (!long && (idx('field') >= 0 || idx('value') >= 0)) throw new Error('CSV 长表需要同时包含 field 和 value。');
  const planned = [];
  const products = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i];
    if (r.every(c => !c.trim())) throw new Error(`CSV 第 ${i + 1} 条记录为空白，请先核实。`);
    if (r.length !== header.length) throw new Error(`CSV 第 ${i + 1} 条记录列数与表头不符，请检查原始表格。`);
    const get = (n) => (idx(n) >= 0 ? r[idx(n)]?.trim() : undefined);
    const sku = get('sku') || null;
    const effective_from = get('effective_from') || undefined;
    if (effective_from) dayKey(effective_from, `CSV 第 ${i + 1} 条记录 effective_from`);
    const base = { unit: get('unit'), currency: get('currency'), effective_from, source: get('source') || defaultSource || `CSV 导入 ${file}`, note: get('note') };
    if (long) {
      if (!get('field') || !get('value')) throw new Error(`CSV 第 ${i + 1} 条记录需要 field 和 value，请先核实。`);
      planned.push({ sku, field: get('field'), value: get('value'), ...base });
    } else {
      for (const h of header) {
        if (['sku', 'asin', 'title', 'unit', 'currency', 'effective_from', 'source', 'note'].includes(h)) continue;
        const v = get(h);
        const money = /cost|price|fee|profit|margin_amount/i.test(h);
        if (v) planned.push({ sku, field: h, value: v, ...base, currency: money ? base.currency : undefined });
      }
      if (sku && (get('asin') || get('title'))) products.push({ sku, asin: get('asin'), title: get('title') });
    }
  }
  if (dryRun) return { wouldImport: planned.length, wouldRegisterProducts: products.length, sample: planned.slice(0, 10) };
  const d = open();
  d.exec('BEGIN');
  try {
    for (const prod of products) upsertProduct(store, prod);
    for (const f of planned) {
      if (f.sku) upsertProduct(store, { sku: f.sku });
      setFact(store, f);
    }
    d.exec('COMMIT');
  } catch (e) {
    d.exec('ROLLBACK');
    throw e;
  }
  return { imported: planned.length };
}

// 做一份一致的快照（同步/备份用）
export function snapshotTo(path) {
  open().exec(`VACUUM INTO '${path.replace(/'/g, "''")}'`);
  return path;
}
