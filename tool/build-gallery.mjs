import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const GALLERY_DIR = path.join(ROOT, 'gallery');
const OUT_FILE = path.join(ROOT, 'page', 'gallery-manifest.js');

const IMG_RE = /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i;
const VIDEO_RE = /\.(mp4|webm|ogv|ogg|m4v|mov)$/i;
const AUTO_POSTER_RE = /\.(jpe?g|png|webp|avif)$/i;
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

function isCategoryHidden(cat, dirConfigs) {
  if (cat === UNCATEGORIZED) {
    return !!(dirConfigs[UNCATEGORIZED] && dirConfigs[UNCATEGORIZED].hidden);
  }
  const parts = cat.split('/');
  let acc = '';
  for (const part of parts) {
    acc = acc ? acc + '/' + part : part;
    if (dirConfigs[acc] && dirConfigs[acc].hidden) return true;
  }
  return false;
}

function build() {
  const dirSet = collectDirs(GALLERY_DIR, '', new Set());

  // 读取所有分类 _category.json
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

  // gallery 相对路径(小写) -> 相对 ROOT 的路径
  const fileMap = new Map();
  for (const full of files) {
    const relRoot = toPosix(path.relative(ROOT, full));
    const relGallery = toPosix(path.relative(GALLERY_DIR, full));
    fileMap.set(relGallery.toLowerCase(), relRoot);
  }

  function resolvePoster(dirInGallery, posterRef) {
    if (typeof posterRef !== 'string' || !posterRef.trim()) return null;
    const ref = posterRef.trim();
    if (/^https?:\/\//i.test(ref)) return ref;

    let rel;
    if (ref.startsWith('/')) {
      rel = ref.replace(/^\/+/, '');
    } else {
      rel = dirInGallery ? dirInGallery + '/' + ref : ref;
    }

    const normalized = path.posix.normalize(rel);
    if (normalized.startsWith('..')) return null;

    const found = fileMap.get(normalized.toLowerCase());
    if (found && IMG_RE.test(found)) return found;
    return null;
  }

  function readItemMeta(full) {
    const jsonPath = full.replace(/\.[^.]+$/, '.json');
    const meta = fs.existsSync(jsonPath) ? readJson(jsonPath) : {};
    const baseName = path.basename(full, path.extname(full));
    const relGallery = toPosix(path.relative(GALLERY_DIR, full));
    const dirInGallery = path.posix.dirname(relGallery);
    const dir = dirInGallery === '.' ? '' : dirInGallery;
    const category = dir === '' ? UNCATEGORIZED : dir;

    const title = normalizeText(meta.title, baseName);
    const desc = typeof meta.description === 'string'
      ? meta.description
      : (typeof meta.desc === 'string' ? meta.desc : '');

    return {
      baseName,
      relGallery,
      dir,
      category,
      meta,
      data: {
        category,
        title,
        desc,
        tags: normalizeTags(meta.tags),
        order: normalizeOrder(meta.order),
        name: baseName,
        password: normalizePassword(meta.password),
      }
    };
  }

  const items = [];
  const usedCategories = new Set();
  const consumedPosters = new Set(); // 被用作视频封面的图，小写 gallery 相对路径

  // 先处理视频
  for (const full of files) {
    if (!VIDEO_RE.test(full)) continue;

    const info = readItemMeta(full);
    if (isCategoryHidden(info.category, dirConfigs)) continue;
    if (info.meta.hidden === true) continue;

    const relRoot = toPosix(path.relative(ROOT, full));
    let poster = null;

    if (typeof info.meta.poster === 'string' && info.meta.poster.trim()) {
      poster = resolvePoster(info.dir, info.meta.poster);
      if (poster && !/^https?:\/\//i.test(poster)) {
        const posterRelGallery = toPosix(path.relative(GALLERY_DIR, path.join(ROOT, poster)));
        consumedPosters.add(posterRelGallery.toLowerCase());
      }
    }

    if (!poster) {
      for (const ext of ['.jpg', '.jpeg', '.png', '.webp', '.avif']) {
        const candidateRelGallery = (info.dir ? info.dir + '/' : '') + info.baseName + ext;
        const found = fileMap.get(candidateRelGallery.toLowerCase());
        if (found && AUTO_POSTER_RE.test(found)) {
          poster = found;
          consumedPosters.add(candidateRelGallery.toLowerCase());
          break;
        }
      }
    }

    items.push({
      file: relRoot,
      type: 'video',
      poster,
      ...info.data,
    });
    usedCategories.add(info.category);
  }

  // 再处理普通图片（跳过已作为视频封面的图片）
  for (const full of files) {
    if (!IMG_RE.test(full)) continue;

    const info = readItemMeta(full);
    if (consumedPosters.has(info.relGallery.toLowerCase())) continue;
    if (isCategoryHidden(info.category, dirConfigs)) continue;
    if (info.meta.hidden === true) continue;

    const relRoot = toPosix(path.relative(ROOT, full));
    items.push({
      file: relRoot,
      type: 'image',
      poster: null,
      ...info.data,
    });
    usedCategories.add(info.category);
  }

  // 输出分类
  const categoryKeys = new Set();
  for (const key of Object.keys(dirConfigs)) categoryKeys.add(key);
  for (const key of usedCategories) categoryKeys.add(key);

  const categories = {};
  for (const key of categoryKeys) {
    const cfg = dirConfigs[key] || {};
    categories[key] = {
      title: normalizeText(cfg.title, key === UNCATEGORIZED ? UNCATEGORIZED : key),
      description: typeof cfg.description === 'string' ? cfg.description : '',
      password: normalizePassword(cfg.password),
      collapsed: cfg.collapsed === true,
      order: normalizeOrder(cfg.order),
      hidden: cfg.hidden === true,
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
    '/* 自动生成，请勿手改。运行 node tool/build-gallery.mjs 更新 */\n'
    + 'window.GALLERY_DATA = ' + JSON.stringify(data, null, 2) + ';\n',
    'utf8'
  );

  const videoCount = items.filter(i => i.type === 'video').length;
  console.log(`[gallery] 已生成 ${items.length} 项（视频 ${videoCount} 个）、${Object.keys(categories).length} 个分类 -> ${path.relative(ROOT, OUT_FILE)}`);
}

build();