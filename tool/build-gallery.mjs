import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GALLERY_DIR = path.join(ROOT, 'gallery');
const OUT_FILE = path.join(ROOT, 'page', 'gallery-manifest.js');
const IMG_RE = /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i;
const CATEGORY_META = '_category.json';
const UNCATEGORIZED = '未分类';

function toPosix(p) {
  return p.split(path.sep).join('/');
}

function walkFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    if (name.startsWith('.')) continue;
    const full = path.join(dir, name);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) walkFiles(full, out);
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
    if (fs.statSync(full).isDirectory()) {
      collectDirs(full, rel ? rel + '/' + name : name, out);
    }
  }
  return out;
}

function readJson(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  } catch (e) {
    console.warn('[gallery] JSON 解析失败：', file, e.message);
    return {};
  }
}

function normalizePassword(v) {
  return typeof v === 'string' ? v.trim() : '';
}

function normalizeTags(tags) {
  if (Array.isArray(tags)) {
    return tags.filter(t => typeof t === 'string' && t.trim()).map(t => t.trim());
  }
  if (typeof tags === 'string' && tags.trim()) {
    return tags.split(/[,，]/).map(t => t.trim()).filter(Boolean);
  }
  return [];
}

function normalizeOrder(v) {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function normalizeText(v, fallback) {
  return typeof v === 'string' && v.trim() ? v.trim() : fallback;
}

function build() {
  // 先收集所有目录（包括空目录）
  const dirSet = collectDirs(GALLERY_DIR, '', new Set());

  // 读取所有 _category.json
  const dirConfigs = {};
  for (const rel of dirSet) {
    const key = rel === '' ? UNCATEGORIZED : rel;
    const dirPath = path.join(GALLERY_DIR, ...(rel ? rel.split('/') : []));
    const metaPath = path.join(dirPath, CATEGORY_META);
    if (!fs.existsSync(metaPath)) continue;

    const meta = readJson(metaPath);
    dirConfigs[key] = {
      title: normalizeText(meta.title, key === UNCATEGORIZED ? UNCATEGORIZED : key),
      description: typeof meta.description === 'string' ? meta.description : '',
      password: normalizePassword(meta.password),
      collapsed: meta.collapsed === true,
      hidden: meta.hidden === true,
      order: normalizeOrder(meta.order),
    };
  }

  const files = walkFiles(GALLERY_DIR);
  const items = [];
  const usedCategories = new Set();

  for (const full of files) {
    if (!IMG_RE.test(full)) continue;

    const rel = toPosix(path.relative(ROOT, full));
    const relInGallery = toPosix(path.relative(GALLERY_DIR, full));
    const dirInGallery = path.posix.dirname(relInGallery);
    const category = dirInGallery === '.' ? UNCATEGORIZED : dirInGallery;
    const catCfg = dirConfigs[category];

    if (catCfg && catCfg.hidden) continue;

    const baseName = path.basename(full, path.extname(full));
    const jsonPath = full.replace(/\.[^.]+$/, '.json');
    const meta = fs.existsSync(jsonPath) ? readJson(jsonPath) : {};
    if (meta.hidden === true) continue;

    const title = normalizeText(meta.title, baseName);
    const desc = typeof meta.description === 'string'
      ? meta.description
      : (typeof meta.desc === 'string' ? meta.desc : '');

    items.push({
      file: rel,
      category,
      title,
      desc,
      tags: normalizeTags(meta.tags),
      order: normalizeOrder(meta.order),
      name: baseName,
      password: normalizePassword(meta.password),
    });
    usedCategories.add(category);
  }

  // 输出分类：有配置的目录 + 有图片的目录
  const categoryKeys = new Set();
  for (const key of Object.keys(dirConfigs)) {
    if (!dirConfigs[key].hidden) categoryKeys.add(key);
  }
  for (const key of usedCategories) {
    const cfg = dirConfigs[key];
    if (cfg && cfg.hidden) continue;
    categoryKeys.add(key);
  }

  const categories = {};
  for (const key of categoryKeys) {
    const cfg = dirConfigs[key] || {};
    categories[key] = {
      title: normalizeText(cfg.title, key === UNCATEGORIZED ? UNCATEGORIZED : key),
      description: typeof cfg.description === 'string' ? cfg.description : '',
      password: normalizePassword(cfg.password),
      collapsed: cfg.collapsed === true,
      order: normalizeOrder(cfg.order),
      hidden: false,
    };
  }

  const data = {
    generatedAt: new Date().toISOString(),
    categories,
    items,
  };

  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(
    OUT_FILE,
    '/* 自动生成，请勿手改。运行 node tools/build-gallery.mjs 更新 */\n'
    + 'window.GALLERY_DATA = ' + JSON.stringify(data, null, 2) + ';\n',
    'utf8'
  );

  console.log(`[gallery] 已生成 ${items.length} 项、${Object.keys(categories).length} 个分类 -> ${path.relative(ROOT, OUT_FILE)}`);
}

build();