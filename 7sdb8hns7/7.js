/**
 * 7sdb8hns7 句子页脚本
 * - 运行时 fetch 直接读取 txt（索引不含正文）
 * - 文件夹嵌套显示，任意层级文件夹均可选择折叠/展开
 * - 文件夹可由 _category.json / _folder.json 配置（含 collapsed / collapsible）
 * - 普通+重点一组、特殊独立一组，独立编号、可折叠、虚线缩进
 */
(function () {
    'use strict';

    var ROOT_ID = 'sentence-root';
    var UNLOCK_KEY = 'wmp666-7sdb8hns7-unlocked';
    var UNCATEGORIZED = '未分类';

    var sentList = [];
    var categories = {};
    var unlockedMap = null;
    var collapsedState = {};
    var searchQuery = '';
    var titleCharsEls = [];
    var titleCharTimers = [];
    var textCache = {};
    var textErrors = {};
    var fetchPromises = {};

    var DEFAULT_CHARS = '天地玄黄宇宙洪荒日月盈昃辰宿列张寒来暑往秋收冬藏闰余成岁律吕调阳云腾致雨露结为霜金生丽水玉出昆冈剑号巨阙珠称夜光果珍李桃菜重芥姜海咸河淡鳞潜羽翔龙师火帝鸟官人皇始制文字乃服衣裳推位让国有虞陶唐吊民伐罪周武殷汤坐朝问道垂拱平章爱育黎首臣伏戎羌遐迩一体率宾归王鸣凤在竹白驹食场化被草木赖及万方盖此身发四大五常恭惟鞠养岂敢毁伤女慕贞洁男效才良知过必改得能莫忘罔谈彼短靡恃己长信使可覆器欲难量墨悲丝染诗赞羔羊';

    function byId(id) { return document.getElementById(id) || null; }
    function qs(sel, root) { try { return (root || document).querySelector(sel) || null; } catch (e) { return null; } }
    function qsa(sel, root) { try { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); } catch (e) { return []; } }

    function closest(el, selector) {
        while (el && el !== document) {
            if (el.nodeType === 1 && el.matches && el.matches(selector)) return el;
            el = el.parentNode;
        }
        return null;
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function escapeRegExp(str) { return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
    function encodePath(p) { return String(p).replace(/^\/+/, '').split('/').map(encodeURIComponent).join('/'); }
    function normalizeOrder(v) {
        if (v === undefined || v === null || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }

    function arrowSvg() {
        return '<svg class="sentence-category-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    }

    function lockSvg(size) {
        var s = size || 14;
        return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
    }

    /* ---------- 解锁状态 ---------- */
    function getUnlockedMap() {
        if (unlockedMap) return unlockedMap;
        var obj = {};
        try {
            var arr = JSON.parse(sessionStorage.getItem(UNLOCK_KEY) || '[]');
            if (Array.isArray(arr)) arr.forEach(function (id) { obj[id] = true; });
        } catch (e) {}
        unlockedMap = obj;
        return unlockedMap;
    }
    function isUnlocked(id) { return !!getUnlockedMap()[id]; }
    function markUnlocked(id) {
        var map = getUnlockedMap();
        if (map[id]) return;
        map[id] = true;
        try { sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(Object.keys(map))); } catch (e) {}
    }

    /* ---------- 密码弹窗 ---------- */
    function askPassword(title, password) {
        return new Promise(function (resolve) {
            var expected = String(password == null ? '' : password).trim();
            function fallback() {
                var val = window.prompt(title || '请输入密码');
                if (val == null) { resolve(false); return; }
                resolve(String(val).trim() === expected);
            }
            if (!window.layui || typeof window.layui.use !== 'function') { fallback(); return; }

            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (!layer) { fallback(); return; }

                var confirmed = false;
                var html = [
                    '<div class="sentence-pwd">',
                    '  <p class="sentence-pwd-tip">请输入访问密码</p>',
                    '  <input type="password" class="layui-input sentence-pwd-input" placeholder="密码" autocomplete="off">',
                    '  <p class="sentence-pwd-error">密码错误，请重试</p>',
                    '  <div class="sentence-pwd-actions">',
                    '    <button type="button" class="layui-btn layui-btn-primary layui-btn-sm" data-action="cancel">取消</button>',
                    '    <button type="button" class="layui-btn layui-btn-normal layui-btn-sm" data-action="ok">确定</button>',
                    '  </div>',
                    '</div>'
                ].join('');

                var index = layer.open({
                    type: 1,
                    title: title || '访问验证',
                    area: ['320px', 'auto'],
                    shadeClose: true,
                    content: html,
                    success: function (layero) {
                        var inputEl = layero.find('.sentence-pwd-input')[0];
                        var errorEl = layero.find('.sentence-pwd-error')[0];
                        var okBtn = layero.find('[data-action="ok"]')[0];
                        var cancelBtn = layero.find('[data-action="cancel"]')[0];

                        function tryOk() {
                            var val = inputEl ? String(inputEl.value || '').trim() : '';
                            if (val === expected) {
                                confirmed = true;
                                resolve(true);
                                layer.close(index);
                            } else {
                                if (errorEl) errorEl.classList.add('show');
                                if (inputEl) { inputEl.value = ''; inputEl.focus(); }
                            }
                        }
                        if (okBtn) okBtn.addEventListener('click', tryOk);
                        if (cancelBtn) {
                            cancelBtn.addEventListener('click', function () {
                                if (!confirmed) resolve(false);
                                layer.close(index);
                            });
                        }
                        if (inputEl) {
                            inputEl.addEventListener('keydown', function (e) {
                                if (e.key === 'Enter' || e.keyCode === 13) { e.preventDefault(); tryOk(); }
                            });
                            setTimeout(function () { inputEl.focus(); }, 50);
                        }
                    },
                    end: function () { if (!confirmed) resolve(false); }
                });
            });
        });
    }

    /* ---------- 直接读取 txt ---------- */
    function fetchText(item) {
        var file = item.file;
        if (textCache[file] != null) return Promise.resolve(textCache[file]);
        if (fetchPromises[file]) return fetchPromises[file];

        if (location.protocol === 'file:') {
            var err = new Error('当前为 file:// 本地打开，浏览器禁止 fetch 本地 txt；请用 HTTP 服务或部署访问');
            textErrors[file] = err.message;
            return Promise.reject(err);
        }

        var url = './' + encodePath(file);
        var p = fetch(url, { cache: 'no-cache' }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status + '：' + url);
            return res.text();
        }).then(function (txt) {
            textCache[file] = txt;
            delete textErrors[file];
            return txt;
        }).catch(function (err) {
            textErrors[file] = err && err.message ? err.message : String(err);
            throw err;
        });

        fetchPromises[file] = p;
        return p;
    }

    function preloadUnlocked(items) {
        var list = items.filter(function (item) {
            if (item.password && !isUnlocked('file:' + item.file)) return false;
            return true;
        });
        var concurrency = 6, idx = 0, active = 0;

        return new Promise(function (resolve) {
            if (!list.length) { resolve(); return; }
            function next() {
                while (active < concurrency && idx < list.length) {
                    (function (item) {
                        active++;
                        fetchText(item).catch(function () {}).then(function () {
                            active--;
                            if (idx >= list.length && active === 0) resolve();
                            else next();
                        });
                    })(list[idx++]);
                }
            }
            next();
        });
    }

    /* ---------- 句子解析 ---------- */
    function parseSentences(content) {
        var result = [];
        var lines = String(content || '').replace(/\r\n?/g, '\n').split('\n');
        lines.forEach(function (raw, idx) {
            var line = raw.trim();
            if (!line || line.indexOf('//') === 0) return;

            var type = 'normal', badge = '', text = line;
            if (line.indexOf('**') === 0) {
                type = 'important'; badge = '重点'; text = line.slice(2).trim();
            } else if (line.indexOf('*') === 0) {
                type = 'special'; badge = '特殊'; text = line.slice(1).trim();
            }
            if (!text) return;
            result.push({ type: type, badge: badge, text: text, lineNo: idx + 1 });
        });
        return result;
    }

    /* ---------- 6 个中文字错峰变化 ---------- */
    function getCharPool() {
        var manifest = window.SENTENCE_MANIFEST || {};
        var cfg = manifest.config || {};
        var custom = typeof cfg.titleChars === 'string' ? cfg.titleChars.trim() : '';
        if (custom) return custom.replace(/\s+/g, '');
        return DEFAULT_CHARS;
    }
    function pickChar(pool, exclude) {
        if (!pool) return '';
        var ch = exclude;
        for (var i = 0; i < 8; i++) {
            var c = pool.charAt(Math.floor(Math.random() * pool.length));
            if (c !== exclude) { ch = c; break; }
        }
        return ch || pool.charAt(0);
    }
    function syncDocumentTitle() {
        var text = titleCharsEls.map(function (el) { return el.textContent || ''; }).join('');
        if (text) document.title = text + ' - wmp666';
    }
    function initChangingTitle() {
        var box = byId('changing-title');
        if (!box) return;
        titleCharsEls = qsa('.title-char', box);
        if (!titleCharsEls.length) return;
        var pool = getCharPool();
        if (!pool) return;

        titleCharsEls.forEach(function (el) { el.textContent = pickChar(pool, el.textContent); });
        syncDocumentTitle();

        var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        if (reduced) return;

        titleCharTimers.forEach(function (t) { clearTimeout(t); });
        titleCharTimers = [];

        titleCharsEls.forEach(function (el, index) {
            function schedule() {
                var delay = 400 + Math.random() * 1200 + index * 110;
                var timer = setTimeout(function () {
                    var oldCh = el.textContent;
                    el.textContent = pickChar(pool, oldCh);
                    el.classList.add('is-flip');
                    setTimeout(function () { el.classList.remove('is-flip'); }, 180);
                    syncDocumentTitle();
                    schedule();
                }, delay);
                titleCharTimers[index] = timer;
            }
            schedule();
        });
    }

    /* ---------- 树与排序 ---------- */
    function getCategoryTitle(path) {
        var meta = categories[path] || {};
        return meta.title || (path === UNCATEGORIZED ? UNCATEGORIZED : path);
    }
    function sortCategoryNodes(nodes) {
        return nodes.slice().sort(function (a, b) {
            var ma = a.meta || {}, mb = b.meta || {};
            var oa = normalizeOrder(ma.order), ob = normalizeOrder(mb.order);
            if (oa != null && ob != null && oa !== ob) return oa - ob;
            if (oa != null && ob == null) return -1;
            if (oa == null && ob != null) return 1;
            var au = a.path === UNCATEGORIZED, bu = b.path === UNCATEGORIZED;
            if (au && !bu) return 1;
            if (!au && bu) return -1;
            return String(getCategoryTitle(a.path)).localeCompare(String(getCategoryTitle(b.path)), 'zh-CN');
        });
    }
    function sortItems(list) {
        return list.slice().sort(function (a, b) {
            var oa = normalizeOrder(a.order), ob = normalizeOrder(b.order);
            if (oa != null && ob != null && oa !== ob) return oa - ob;
            if (oa != null && ob == null) return -1;
            if (oa == null && ob != null) return 1;
            return String(a.fileName).localeCompare(String(b.fileName), 'zh-CN');
        });
    }
    function buildTree(items) {
        var root = { path: '', name: '', meta: {}, items: [], children: [], childMap: {} };
        function ensure(path) {
            var parts = String(path).split('/');
            var parent = root, acc = '';
            for (var i = 0; i < parts.length; i++) {
                var seg = parts[i];
                acc = acc ? acc + '/' + seg : seg;
                if (!parent.childMap[acc]) {
                    var node = { path: acc, name: seg, meta: categories[acc] || {}, items: [], children: [], childMap: {} };
                    parent.childMap[acc] = node;
                    parent.children.push(node);
                }
                parent = parent.childMap[acc];
            }
            return parent;
        }
        Object.keys(categories || {}).forEach(function (key) {
            if (key && key !== UNCATEGORIZED) ensure(key);
        });
        items.forEach(function (item) {
            var cat = item.category || UNCATEGORIZED;
            ensure(cat).items.push(item);
        });
        return root;
    }
    function countItems(node) {
        var n = node.items.length;
        node.children.forEach(function (c) {
            if (c.meta && c.meta.hidden === true) return;
            n += countItems(c);
        });
        return n;
    }
    function isNodeCollapsible(node) {
        var meta = node.meta || {};
        return meta.collapsible !== false;
    }
    function isCollapsed(node, locked) {
        if (!isNodeCollapsible(node)) return false;
        if (locked) return true;
        var path = node.path;
        if (Object.prototype.hasOwnProperty.call(collapsedState, path)) return collapsedState[path] === true;
        var meta = node.meta || {};
        return meta.collapsed === true;
    }

    /* ---------- 渲染 ---------- */
    function highlightText(text) {
        var safe = escapeHtml(text);
        if (!searchQuery) return safe;
        try {
            var re = new RegExp('(' + escapeRegExp(searchQuery) + ')', 'gi');
            return safe.replace(re, '<mark>$1</mark>');
        } catch (e) { return safe; }
    }

    function sortByLine(list) {
        return list.slice().sort(function (a, b) { return (a.lineNo || 0) - (b.lineNo || 0); });
    }

    function renderSentenceCard(s) {
        var cls = 'layui-card site-card sentence-card is-' + s.type;
        var badgeHtml = s.badge
            ? '<span class="sentence-badge is-' + s.type + '">' + escapeHtml(s.badge) + '</span>' : '';
        var indexHtml = '<span class="sentence-index">' + escapeHtml(s._index) + '</span>';
        return '<div class="' + cls + '" data-type="' + s.type + '">'
            + '<div class="layui-card-body">'
            + indexHtml + badgeHtml
            + '<span class="sentence-text">' + highlightText(s.text) + '</span>'
            + '</div></div>';
    }

    function renderSentenceGroup(groupClass, label, list, itemKey, subKey) {
        if (!list.length) return '';
        var stateKey = 'sub:' + itemKey + ':' + subKey;
        var collapsed = !!collapsedState[stateKey];

        var html = '';
        html += '<div class="sentence-group ' + groupClass + (collapsed ? ' is-collapsed' : '') + '"'
            + ' data-subgroup="' + subKey + '" data-item="' + escapeHtml(itemKey) + '">';
        html += '<div class="sentence-subgroup-head" role="button" tabindex="0" aria-expanded="' + (!collapsed) + '">';
        html += arrowSvg();
        html += '<span class="sentence-subgroup-title">' + escapeHtml(label) + '</span>';
        html += '<span class="sentence-subgroup-count">' + list.length + '</span>';
        html += '</div>';
        html += '<div class="sentence-subgroup-body"><div class="sentence-list">';
        list.forEach(function (s) { html += renderSentenceCard(s); });
        html += '</div></div></div>';
        return html;
    }

    function renderFileItem(item, folderTitle) {
        var key = item.file;
        var locked = !!item.password && !isUnlocked('file:' + item.fileName);
        var content = textCache[item.file];
        var errMsg = textErrors[item.file] || '';
        var allSentences = content ? parseSentences(content) : [];
        var sentences = locked ? [] : allSentences;

        var mainGroup = [], specialGroup = [];
        sentences.forEach(function (s) {
            if (s.type === 'special') specialGroup.push(s);
            else mainGroup.push(s);
        });
        mainGroup = sortByLine(mainGroup);
        specialGroup = sortByLine(specialGroup);
        mainGroup.forEach(function (s, i) { s._index = i + 1; });
        specialGroup.forEach(function (s, i) { s._index = i + 1; });

        var showTitle = item.hasTitle === true && item.title && item.title !== folderTitle;

        var searchHaystack = (folderTitle + ' ' + (showTitle ? item.title : '') + ' ' + item.description + ' '
            + (item.tags || []).join(' ') + ' '
            + allSentences.map(function (s) {
                return (s.type === 'important' ? '重点 ' : s.type === 'special' ? '特殊 ' : '') + s.text;
            }).join(' ')
        ).toLowerCase();

        var html = '';
        html += '<div class="sentence-file-block' + (locked ? ' is-locked' : '') + '"'
            + ' data-file="' + escapeHtml(item.file) + '"'
            + ' data-file-name="' + escapeHtml(item.fileName) + '"'
            + ' data-locked="' + (locked ? 'true' : 'false') + '"'
            + ' data-search="' + escapeHtml(searchHaystack) + '">';

        if (showTitle) {
            html += '<div class="sentence-file-title">' + escapeHtml(item.title)
                + (locked ? '<span class="sentence-category-lock">' + lockSvg(14) + '</span>' : '')
                + '</div>';
        }

        if (locked) {
            html += '<div class="sentence-locked-tip">'
                + '<i class="layui-icon layui-icon-password"></i>'
                + '<span>该文本已加密，点击输入密码查看</span>'
                + '</div>';
        } else if (!content) {
            html += '<div class="sentence-empty sentence-empty-error">'
                + escapeHtml(errMsg || '读取失败或未加载')
                + '</div>';
        } else if (!sentences.length) {
            html += '<div class="sentence-empty">暂无句子</div>';
        } else {
            html += renderSentenceGroup('sentence-group-main', '普通 / 重点', mainGroup, key, 'main');
            html += renderSentenceGroup('sentence-group-special', '特殊', specialGroup, key, 'special');
        }

        html += '</div>';
        return html;
    }

    function renderCategoryNode(node) {
        var meta = node.meta || {};
        if (meta.hidden === true) return '';

        var password = meta.password || '';
        var locked = !!password && !isUnlocked('category:' + node.path);
        var collapsible = isNodeCollapsible(node);
        var collapsed = isCollapsed(node, locked);
        var title = getCategoryTitle(node.path);
        var desc = typeof meta.description === 'string' ? meta.description : '';
        var count = countItems(node);

        var html = '';
        html += '<section class="sentence-category'
            + (locked ? ' is-locked' : '')
            + (collapsed ? ' is-collapsed' : '')
            + (!collapsible ? ' is-fixed' : '')
            + '"'
            + ' data-category="' + escapeHtml(node.path) + '"'
            + ' data-locked="' + (locked ? 'true' : 'false') + '"'
            + ' data-collapsed="' + (collapsed ? 'true' : 'false') + '"'
            + ' data-collapsible="' + (collapsible ? 'true' : 'false') + '">';

        html += '<div class="sentence-category-head"'
            + (collapsible ? ' role="button" tabindex="0"' : '')
            + ' aria-expanded="' + (!collapsed) + '"'
            + ' title="' + (collapsible ? (collapsed ? '点击展开文件夹' : '点击折叠文件夹') : '该文件夹不可折叠') + '">';

        if (collapsible) {
            html += arrowSvg();
        } else {
            html += '<span class="sentence-category-arrow-placeholder"></span>';
        }

        html += '<h3 class="sentence-category-title">' + escapeHtml(title) + '</h3>';
        html += '<span class="sentence-category-count">' + count + '</span>';

        if (locked) html += '<span class="sentence-category-lock" title="需要密码">' + lockSvg(14) + '</span>';
        html += '</div>';

        if (desc) html += '<p class="sentence-category-desc">' + escapeHtml(desc) + '</p>';

        html += '<div class="sentence-category-body">';

        if (locked) {
            html += '<div class="sentence-locked-tip">'
                + '<i class="layui-icon layui-icon-password"></i>'
                + '<span>该分类已加密，点击输入密码查看</span>'
                + '</div>';
        } else {
            if (node.items.length) {
                html += '<div class="sentence-file-list">';
                sortItems(node.items).forEach(function (item) {
                    html += renderFileItem(item, title);
                });
                html += '</div>';
            }

            var visibleChildren = sortCategoryNodes(node.children.filter(function (c) {
                return !(c.meta && c.meta.hidden === true);
            }));

            if (visibleChildren.length) {
                html += '<div class="sentence-children">';
                visibleChildren.forEach(function (c) {
                    html += renderCategoryNode(c);
                });
                html += '</div>';
            }

            if (!node.items.length && !visibleChildren.length) {
                html += '<div class="sentence-empty">暂无内容</div>';
            }
        }

        html += '</div></section>';
        return html;
    }

    function collectTreeNodes(node, out) {
        out = out || [];
        node.children.forEach(function (c) {
            if (c.meta && c.meta.hidden === true) return;
            out.push(c);
            collectTreeNodes(c, out);
        });
        return out;
    }

    function renderAll() {
        var root = byId(ROOT_ID);
        if (!root) return;

        var manifest = window.SENTENCE_MANIFEST || {};
        var cfg = manifest.config || {};
        categories = manifest.categories || {};

        var pageDesc = byId('page-desc');
        if (pageDesc) pageDesc.textContent = cfg.description || '句子收藏与展示';

        var items = Array.isArray(manifest.items) ? manifest.items.slice() : [];
        sentList = Array.isArray(manifest.sentList) && manifest.sentList.length
            ? manifest.sentList.slice()
            : items.map(function (i) { return i.fileName; });
        window.sentList = sentList;

        if (!items.length) {
            root.innerHTML = '<div class="sentence-no-result">暂无句子文件，请放入 txt 并运行 node tool/build-7sdb8hns7.mjs</div>';
            return;
        }

        var tree = buildTree(items);
        var topNodes = sortCategoryNodes(tree.children).filter(function (n) {
            return !(n.meta && n.meta.hidden === true);
        });

        var html = '';
        if (location.protocol === 'file:') {
            html += '<div class="sentence-file-protocol-tip">'
                + '当前是 file:// 本地直接打开，浏览器安全策略禁止直接 fetch 读取 txt。<br>'
                + '请部署到 Cloudflare Pages，或在本地运行 <code>python -m http.server</code> / <code>npx serve</code> 后通过 http:// 访问。'
                + '</div>';
        }

        topNodes.forEach(function (node) {
            html += renderCategoryNode(node);
        });

        root.innerHTML = html || '<div class="sentence-no-result">暂无内容</div>';
        ensureFolderToolbar(topNodes);
        applySearch();
    }

    /* ---------- 全部折叠 / 全部展开 ---------- */
    function ensureFolderToolbar(topNodes) {
        var header = qs('.sentence-header');
        if (!header || byId('sentence-fold-toolbar')) return;

        var bar = document.createElement('div');
        bar.id = 'sentence-fold-toolbar';
        bar.className = 'sentence-fold-toolbar';
        bar.innerHTML = '<button type="button" class="sentence-fold-btn" data-action="collapse-all">全部折叠</button>'
            + '<button type="button" class="sentence-fold-btn" data-action="expand-all">全部展开</button>';
        header.appendChild(bar);

        bar.addEventListener('click', function (e) {
            var btn = closest(e.target, '.sentence-fold-btn');
            if (!btn) return;
            var action = btn.getAttribute('data-action');
            var collapse = action === 'collapse-all';

            qsa('.sentence-category[data-collapsible="true"]', byId(ROOT_ID)).forEach(function (sec) {
                if (sec.getAttribute('data-locked') === 'true') return;
                var path = sec.getAttribute('data-category');
                collapsedState[path] = collapse;
                sec.classList.toggle('is-collapsed', collapse);
                sec.setAttribute('data-collapsed', collapse ? 'true' : 'false');
                var head = sec.querySelector(':scope > .sentence-category-head');
                if (head) head.setAttribute('aria-expanded', collapse ? 'false' : 'true');
            });
        });
    }

    /* ---------- 搜索 ---------- */
    function applySearch() {
        var root = byId(ROOT_ID);
        if (!root) return;

        var q = searchQuery.toLowerCase();
        var cats = qsa('.sentence-category', root);
        var visibleCount = 0;

        cats.forEach(function (sec) {
            var fileBlocks = qsa('.sentence-file-block', sec);
            fileBlocks.forEach(function (fb) {
                var hay = (fb.getAttribute('data-search') || '').toLowerCase();
                var m = !q || hay.indexOf(q) !== -1;
                fb.style.display = m ? '' : 'none';
            });

            var hasVisibleChild = qsa('.sentence-file-block', sec).some(function (fb) {
                return fb.style.display !== 'none';
            });
            var catHay = ((sec.querySelector('.sentence-category-title') || {}).textContent || '').toLowerCase();
            var catMatch = !q || catHay.indexOf(q) !== -1;
            var match = catMatch || hasVisibleChild;

            sec.style.display = match ? '' : 'none';
            if (match) {
                visibleCount++;
                if (q && sec.getAttribute('data-collapsible') === 'true') {
                    sec.classList.remove('is-collapsed');
                    sec.setAttribute('data-collapsed', 'false');
                    var head = sec.querySelector(':scope > .sentence-category-head');
                    if (head) head.setAttribute('aria-expanded', 'true');

                    qsa('.sentence-group.is-collapsed', sec).forEach(function (g) {
                        g.classList.remove('is-collapsed');
                        var sh = g.querySelector('.sentence-subgroup-head');
                        if (sh) sh.setAttribute('aria-expanded', 'true');
                    });
                }
            }
        });

        var noResult = root.querySelector('.sentence-no-result');
        if (q && visibleCount === 0) {
            if (!noResult) {
                noResult = document.createElement('div');
                noResult.className = 'sentence-no-result';
                root.appendChild(noResult);
            }
            noResult.style.display = '';
            noResult.textContent = '没有匹配 “' + searchQuery + '” 的句子';
        } else if (noResult) {
            noResult.style.display = 'none';
        }
    }

    function initSearch() {
        var input = byId('sentence-search-input');
        if (!input) return;
        input.addEventListener('input', function () {
            searchQuery = String(input.value || '').trim();
            applySearch();
        });
        input.addEventListener('keydown', function (e) {
            if (e.key === 'Escape' || e.keyCode === 27) {
                input.value = '';
                searchQuery = '';
                applySearch();
            }
        });
    }

    /* ---------- 交互 ---------- */
    function handleCategoryHead(head) {
        var section = closest(head, '.sentence-category');
        if (!section) return;

        var collapsible = section.getAttribute('data-collapsible') !== 'false';
        if (!collapsible) return;

        var path = section.getAttribute('data-category');
        var meta = categories[path] || {};
        var locked = section.getAttribute('data-locked') === 'true';

        if (locked && meta.password) {
            askPassword('分类访问验证', meta.password).then(function (ok) {
                if (!ok) return;
                markUnlocked('category:' + path);
                collapsedState[path] = false;
                renderFromManifest();
            });
            return;
        }

        var collapsed = section.getAttribute('data-collapsed') === 'true';
        var next = !collapsed;
        collapsedState[path] = next;
        section.classList.toggle('is-collapsed', next);
        section.setAttribute('data-collapsed', next ? 'true' : 'false');
        head.setAttribute('aria-expanded', next ? 'false' : 'true');
        head.setAttribute('title', next ? '点击展开文件夹' : '点击折叠文件夹');
    }

    function handleFileUnlock(block) {
        var file = block.getAttribute('data-file');
        var fileName = block.getAttribute('data-file-name');
        var manifest = window.SENTENCE_MANIFEST || {};
        var items = manifest.items || [];
        var item = null;
        for (var i = 0; i < items.length; i++) {
            if (items[i].file === file) { item = items[i]; break; }
        }
        if (!item || !item.password) return;

        askPassword('文本访问验证', item.password).then(function (ok) {
            if (!ok) return;
            markUnlocked('file:' + fileName);
            fetchText(item).then(function () {
                renderFromManifest();
            }).catch(function () {
                renderFromManifest();
            });
        });
    }

    function handleSubgroupHead(head) {
        var groupEl = closest(head, '.sentence-group');
        if (!groupEl) return;
        var itemKey = groupEl.getAttribute('data-item');
        var subKey = groupEl.getAttribute('data-subgroup');
        var collapsed = groupEl.classList.contains('is-collapsed');
        var next = !collapsed;
        collapsedState['sub:' + itemKey + ':' + subKey] = next;
        groupEl.classList.toggle('is-collapsed', next);
        head.setAttribute('aria-expanded', next ? 'false' : 'true');
    }

    function initRootEvents() {
        var root = byId(ROOT_ID);
        if (!root) return;

        root.addEventListener('click', function (e) {
            var subHead = closest(e.target, '.sentence-subgroup-head');
            if (subHead) { handleSubgroupHead(subHead); return; }

            var catHead = closest(e.target, '.sentence-category-head');
            if (catHead) { handleCategoryHead(catHead); return; }

            var lockTip = closest(e.target, '.sentence-locked-tip');
            if (lockTip) {
                var cat = closest(lockTip, '.sentence-category');
                if (cat && cat.getAttribute('data-locked') === 'true') {
                    var ch = cat.querySelector(':scope > .sentence-category-head');
                    if (ch) handleCategoryHead(ch);
                } else {
                    var fb = closest(lockTip, '.sentence-file-block');
                    if (fb) handleFileUnlock(fb);
                }
            }
        });

        root.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;

            var subHead = closest(e.target, '.sentence-subgroup-head');
            if (subHead) { e.preventDefault(); handleSubgroupHead(subHead); return; }

            var catHead = closest(e.target, '.sentence-category-head');
            if (catHead) { e.preventDefault(); handleCategoryHead(catHead); }
        });
    }

    function renderFromManifest() {
        var manifest = window.SENTENCE_MANIFEST;
        if (!manifest) {
            var root = byId(ROOT_ID);
            if (root) root.innerHTML = '<div class="sentence-no-result">未找到 manifest.js，请先运行 node tool/build-7sdb8hns7.mjs</div>';
            return;
        }
        unlockedMap = null;
        renderAll();
    }

    /* ---------- 启动 ---------- */
    function init() {
        initChangingTitle();
        initSearch();
        initRootEvents();

        var manifest = window.SENTENCE_MANIFEST;
        if (!manifest) { renderFromManifest(); return; }

        var items = Array.isArray(manifest.items) ? manifest.items : [];
        preloadUnlocked(items).then(function () {
            renderFromManifest();
        });
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();