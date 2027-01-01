import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DIR = path.join(ROOT, '7sdb8hns7');
const OUT_FILE = path.join(DIR, 'manifest.js');

const TXT_RE = /\.txt$/i;
const CATEGORY_META = '_category.json';
const FOLDER_META = '_folder.json';
const CONFIG_META = '_config.json';
const UNCATEGORIZED = '未分类';

function toPosix(p) { return p.split(path.sep).join('/'); }

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

function collectDirs(dir, rel, out) {
  out.add(rel);
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) collectDirs(full, rel ? rel + '/' + name : name, out);
  }
  return out;
}

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (e) {
    console.warn('[7sdb8hns7] JSON 解析失败：', file, e.message);
    return {};
  }
}

function normalizeText(v, fallback) { return typeof v === 'string' && v.trim() ? v.trim() : fallback; }
function normalizePassword(v) { return typeof v === 'string' ? v.trim() : ''; }
function normalizeOrder(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function normalizeTags(tags) {
  if (Array.isArray(tags)) return tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim());
  if (typeof tags === 'string' && tags.trim()) return tags.split(/[,，]/).map(t => t.trim()).filter(Boolean);
  return [];
}

function isHiddenByAncestors(category, catConfigs) {
  if (category === UNCATEGORIZED) return !!(catConfigs[UNCATEGORIZED] && catConfigs[UNCATEGORIZED].hidden);
  const parts = category.split('/');
  let acc = '';
  for (const part of parts) {
    acc = acc ? acc + '/' + part : part;
    if (catConfigs[acc] && catConfigs[acc].hidden) return true;
  }
  return false;
}

function build() {
  if (!fs.existsSync(DIR)) return;

  const rootConfigPath = path.join(DIR, CONFIG_META);
  const rootMeta = fs.existsSync(rootConfigPath) ? readJson(rootConfigPath) : {};
  const whiteList = Array.isArray(rootMeta.whiteList) ? rootMeta.whiteList.map(String) : [];

  const dirSet = collectDirs(DIR, '', new Set());
  const catConfigs = {};

  for (const rel of dirSet) {
    const key = rel === '' ? UNCATEGORIZED : rel;
    const dirPath = path.join(DIR, ...(rel ? rel.split('/') : []));

    let metaPath = path.join(dirPath, CATEGORY_META);
    if (!fs.existsSync(metaPath)) {
      const alt = path.join(dirPath, FOLDER_META);
      if (fs.existsSync(alt)) metaPath = alt;
    }
    if (!fs.existsSync(metaPath)) continue;

    const meta = readJson(metaPath);
    catConfigs[key] = {
      title: normalizeText(meta.title, key === UNCATEGORIZED ? UNCATEGORIZED : key),
      description: typeof meta.description === 'string' ? meta.description : '',
      collapsed: meta.collapsed === true,
      collapsible: meta.collapsible !== false,
      hidden: meta.hidden === true,
      order: normalizeOrder(meta.order),
      password: normalizePassword(meta.password),
    };
  }

  const allFiles = walkFiles(DIR);
  const txtFiles = allFiles.filter(f => TXT_RE.test(f));
  const items = [];
  const sentList = [];
  const usedCategories = new Set();

  for (const full of txtFiles) {
    const relInDir = toPosix(path.relative(DIR, full));
    const dirInDir = path.posix.dirname(relInDir);
    const category = dirInDir === '.' ? UNCATEGORIZED : dirInDir;
    const fileName = path.basename(full);
    const baseName = path.basename(full, path.extname(full));

    if (whiteList.length) {
      const allowed = whiteList.includes(fileName) || whiteList.includes(relInDir);
      if (!allowed) continue;
    }
    if (isHiddenByAncestors(category, catConfigs)) continue;

    const jsonPath = full.replace(/\.txt$/i, '.json');
    const itemMeta = fs.existsSync(jsonPath) ? readJson(jsonPath) : {};
    if (itemMeta.hidden === true) continue;

    const hasCustomTitle = typeof itemMeta.title === 'string' && itemMeta.title.trim().length > 0;
    const title = normalizeText(itemMeta.title, baseName);
    const description = typeof itemMeta.description === 'string'
      ? itemMeta.description
      : (typeof itemMeta.desc === 'string' ? itemMeta.desc : '');

    items.push({
      file: relInDir,
      fileName,
      category,
      title,
      hasTitle: hasCustomTitle,
      description,
      tags: normalizeTags(itemMeta.tags),
      order: normalizeOrder(itemMeta.order),
      password: normalizePassword(itemMeta.password),
      collapsed: itemMeta.collapsed === true,
      collapsible: itemMeta.collapsible !== false,
    });

    sentList.push(fileName);
    usedCategories.add(category);
  }

  const categoryKeys = new Set();
  for (const key of Object.keys(catConfigs)) categoryKeys.add(key);
  for (const key of usedCategories) categoryKeys.add(key);

  const categories = {};
  for (const key of categoryKeys) {
    const cfg = catConfigs[key] || {};
    categories[key] = {
      title: normalizeText(cfg.title, key === UNCATEGORIZED ? UNCATEGORIZED : key),
      description: typeof cfg.description === 'string' ? cfg.description : '',
      collapsed: cfg.collapsed === true,
      collapsible: cfg.collapsible !== false,
      hidden: cfg.hidden === true,
      order: normalizeOrder(cfg.order),
      password: normalizePassword(cfg.password),
    };
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    config: {
      description: typeof rootMeta.description === 'string' ? rootMeta.description : '',
      titleChars: typeof rootMeta.titleChars === 'string' ? rootMeta.titleChars : '',
      whiteList,
    },
    sentList,
    categories,
    items,
  };

  fs.writeFileSync(
    OUT_FILE,
    '/* 自动生成，请勿手改。运行 node tool/build-7sdb8hns7.mjs 更新 */\n'
    + 'window.SENTENCE_MANIFEST = ' + JSON.stringify(manifest, null, 2) + ';\n',
    'utf8'
  );

  console.log(`[7sdb8hns7] 已建立索引：${items.length} 个 txt、${Object.keys(categories).length} 个分类/文件夹`);
}

build();