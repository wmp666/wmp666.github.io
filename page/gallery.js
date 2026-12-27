/**
 * 图库：嵌套分类树 + 折叠 + 分类/图片/视频密码 + 视频播放 + 解锁后可重新锁定
 */
(function () {
    'use strict';

    var ROOT_ID = 'gallery-root';
    var UNLOCK_KEY = 'wmp666-gallery-unlocked';
    var UNCATEGORIZED = '未分类';

    var items = [];
    var categories = {};
    var unlockedMap = null;
    var collapsedState = {};

    /* ---------- 小工具 ---------- */

    function byId(id) {
        return document.getElementById(id) || null;
    }

    function closest(el, selector) {
        while (el && el !== document) {
            if (el.nodeType === 1 && el.matches && el.matches(selector)) return el;
            el = el.parentNode;
        }
        return null;
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function encodePath(p) {
        return String(p).split('/').map(encodeURIComponent).join('/');
    }

    function resolveUrl(p) {
        if (!p) return '';
        if (/^https?:\/\//i.test(p)) return p;
        return '../' + encodePath(p);
    }

    function arrowSvg() {
        return '<svg class="gallery-category-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    }

    function lockSvg(size) {
        var s = size || 18;
        return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
    }

    function playSvg() {
        return '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"></path></svg>';
    }

    /* ---------- 解锁记录 ---------- */

    function getUnlockedMap() {
        if (unlockedMap) return unlockedMap;
        var obj = {};
        try {
            var arr = JSON.parse(sessionStorage.getItem(UNLOCK_KEY) || '[]');
            if (Array.isArray(arr)) {
                arr.forEach(function (id) { obj[id] = true; });
            }
        } catch (e) {}
        unlockedMap = obj;
        return unlockedMap;
    }

    function isUnlocked(id) {
        return !!getUnlockedMap()[id];
    }

    function saveUnlockedMap() {
        try {
            sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(Object.keys(getUnlockedMap())));
        } catch (e) {}
    }

    function markUnlocked(id) {
        var map = getUnlockedMap();
        if (map[id]) return;
        map[id] = true;
        saveUnlockedMap();
    }

    function unmarkUnlocked(id) {
        var map = getUnlockedMap();
        if (!map[id]) return;
        delete map[id];
        saveUnlockedMap();
    }

    function clearUnlockedCategoryPrefix(path) {
        var map = getUnlockedMap();
        var prefix = 'category:' + path;
        Object.keys(map).forEach(function (k) {
            if (k === prefix || k.indexOf(prefix + '/') === 0) {
                delete map[k];
            }
        });
        saveUnlockedMap();
    }

    function clearCollapsedStatePrefix(path) {
        Object.keys(collapsedState).forEach(function (k) {
            if (k === path || k.indexOf(path + '/') === 0) {
                delete collapsedState[k];
            }
        });
    }

    /* ---------- 密码弹窗 ---------- */

    function askPassword(title, password) {
        return new Promise(function (resolve) {
            var expected = String(password == null ? '' : password).trim();

            function fallback() {
                var val = window.prompt(title || '请输入密码');
                if (val == null) {
                    resolve(false);
                    return;
                }
                resolve(String(val).trim() === expected);
            }

            if (!window.layui || typeof window.layui.use !== 'function') {
                fallback();
                return;
            }

            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (!layer) {
                    fallback();
                    return;
                }

                var confirmed = false;
                var html = [
                    '<div class="gallery-pwd">',
                    '  <p class="gallery-pwd-tip">请输入访问密码</p>',
                    '  <input type="password" class="layui-input gallery-pwd-input" placeholder="密码" autocomplete="off">',
                    '  <p class="gallery-pwd-error">密码错误，请重试</p>',
                    '  <div class="gallery-pwd-actions">',
                    '    <button type="button" class="layui-btn layui-btn-primary layui-btn-sm" data-action="cancel">取消</button>',
                    '    <button type="button" class="layui-btn layui-btn-normal layui-btn-sm" data-action="ok">确定</button>',
                    '  </div>',
                    '</div>'
                ].join('');

                var layerIndex = layer.open({
                    type: 1,
                    title: title || '访问验证',
                    area: ['320px', 'auto'],
                    shadeClose: true,
                    content: html,
                    success: function (layero) {
                        var inputEl = layero.find('.gallery-pwd-input')[0];
                        var errorEl = layero.find('.gallery-pwd-error')[0];
                        var okBtn = layero.find('[data-action="ok"]')[0];
                        var cancelBtn = layero.find('[data-action="cancel"]')[0];

                        function tryOk() {
                            var val = inputEl ? String(inputEl.value || '').trim() : '';
                            if (val === expected) {
                                confirmed = true;
                                resolve(true);
                                layer.close(layerIndex);
                            } else {
                                if (errorEl) errorEl.classList.add('show');
                                if (inputEl) {
                                    inputEl.value = '';
                                    inputEl.focus();
                                }
                            }
                        }

                        if (okBtn) okBtn.addEventListener('click', tryOk);
                        if (cancelBtn) {
                            cancelBtn.addEventListener('click', function () {
                                if (!confirmed) resolve(false);
                                layer.close(layerIndex);
                            });
                        }
                        if (inputEl) {
                            inputEl.addEventListener('keydown', function (e) {
                                if (e.key === 'Enter' || e.keyCode === 13) {
                                    e.preventDefault();
                                    tryOk();
                                }
                            });
                            setTimeout(function () { inputEl.focus(); }, 50);
                        }
                    },
                    end: function () {
                        if (!confirmed) resolve(false);
                    }
                });
            });
        });
    }

    /* ---------- 分类树 ---------- */

    function getTitle(node) {
        var meta = node.meta || {};
        return meta.title || (node.path === UNCATEGORIZED ? UNCATEGORIZED : node.name);
    }

    function normalizeOrderVal(v) {
        if (v === undefined || v === null || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }

    function sortNodes(nodes) {
        return nodes.slice().sort(function (a, b) {
            var ma = a.meta || {};
            var mb = b.meta || {};
            var oa = normalizeOrderVal(ma.order);
            var ob = normalizeOrderVal(mb.order);

            if (oa != null && ob != null && oa !== ob) return oa - ob;
            if (oa != null && ob == null) return -1;
            if (oa == null && ob != null) return 1;

            var au = a.path === UNCATEGORIZED;
            var bu = b.path === UNCATEGORIZED;
            if (au && !bu) return 1;
            if (!au && bu) return -1;

            return String(getTitle(a)).localeCompare(String(getTitle(b)), 'zh-CN');
        });
    }

    function buildTree(list) {
        var root = {
            path: '',
            name: '',
            meta: {},
            items: [],
            children: [],
            childMap: {}
        };

        function ensure(path) {
            var parts = String(path).split('/');
            var parent = root;
            var acc = '';

            for (var i = 0; i < parts.length; i++) {
                var seg = parts[i];
                acc = acc ? acc + '/' + seg : seg;

                if (!parent.childMap[acc]) {
                    var node = {
                        path: acc,
                        name: seg,
                        meta: (categories && categories[acc]) || {},
                        items: [],
                        children: [],
                        childMap: {}
                    };
                    parent.childMap[acc] = node;
                    parent.children.push(node);
                }
                parent = parent.childMap[acc];
            }
            return parent;
        }

        Object.keys(categories || {}).forEach(function (key) {
            if (key) ensure(key);
        });

        list.forEach(function (item) {
            var cat = item.category || UNCATEGORIZED;
            var node = ensure(cat);
            node.items.push(item);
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

    function isCollapsedNode(node, locked) {
        if (locked) return true;
        if (Object.prototype.hasOwnProperty.call(collapsedState, node.path)) {
            return collapsedState[node.path] === true;
        }
        return !!(node.meta && node.meta.collapsed === true);
    }

    /* ---------- 渲染 ---------- */

    function renderCard(item) {
        item._index = items.length;
        items.push(item);

        var isVideo = item.type === 'video';
        var locked = !!item.password && !isUnlocked('file:' + item.file);
        var unlockedWithPwd = !!item.password && !locked;
        var title = item.title || item.name || '';
        var desc = item.desc || '';
        var tags = Array.isArray(item.tags) ? item.tags : [];

        var html = '';
        html += '<div class="layui-card site-card gallery-card' + (locked ? ' is-locked' : '') + '"';
        html += ' data-index="' + item._index + '"';
        html += ' data-type="' + (isVideo ? 'video' : 'image') + '"';
        html += ' role="button" tabindex="0"';
        html += ' aria-label="' + (isVideo ? '播放视频：' : '查看大图：') + escapeHtml(title) + '">';

        html += '<div class="gallery-thumb-wrap">';

        if (isVideo) {
            if (item.poster) {
                html += '<img class="gallery-thumb" src="' + escapeHtml(resolveUrl(item.poster))
                    + '" alt="' + escapeHtml(title) + '" loading="lazy" decoding="async">';
            } else {
                html += '<video class="gallery-thumb gallery-thumb-video" src="'
                    + escapeHtml(resolveUrl(item.file) + '#t=0.1')
                    + '" muted playsinline preload="metadata" tabindex="-1" aria-hidden="true"></video>';
            }
            html += '<span class="gallery-play-badge" aria-hidden="true">' + playSvg() + '</span>';
        } else {
            html += '<img class="gallery-thumb" src="' + escapeHtml(resolveUrl(item.file))
                + '" alt="' + escapeHtml(title) + '" loading="lazy" decoding="async">';
        }

        html += '<div class="gallery-lock-overlay">' + lockSvg(22) + '<span>需要密码</span></div>';

        if (unlockedWithPwd) {
            html += '<button type="button" class="gallery-card-relock" title="重新锁定" aria-label="重新锁定">' + lockSvg(14) + '</button>';
        }

        html += '</div>';

        html += '<div class="layui-card-body">';
        html += '<h4 class="gallery-title">' + escapeHtml(title) + '</h4>';
        if (desc) html += '<p class="gallery-desc">' + escapeHtml(desc) + '</p>';
        if (tags.length) {
            html += '<div class="gallery-tags">' + tags.map(function (t) {
                return '<span class="gallery-tag">' + escapeHtml(t) + '</span>';
            }).join('') + '</div>';
        }
        html += '</div></div>';

        return html;
    }

    function renderNode(node) {
        var meta = node.meta || {};
        if (meta.hidden === true) return '';

        var password = meta.password || '';
        var locked = !!password && !isUnlocked('category:' + node.path);
        var collapsed = isCollapsedNode(node, locked);
        var title = getTitle(node);
        var count = countItems(node);
        var desc = typeof meta.description === 'string' ? meta.description : '';

        var html = '';
        html += '<section class="gallery-category' + (locked ? ' is-locked' : '') + (collapsed ? ' is-collapsed' : '') + '"';
        html += ' data-category="' + escapeHtml(node.path) + '"';
        html += ' data-locked="' + (locked ? 'true' : 'false') + '"';
        html += ' data-collapsed="' + (collapsed ? 'true' : 'false') + '">';

        html += '<div class="gallery-category-head" role="button" tabindex="0" aria-expanded="' + (collapsed ? 'false' : 'true') + '">';
        html += arrowSvg();
        html += '<h3 class="gallery-category-title">' + escapeHtml(title) + '</h3>';
        html += '<span class="gallery-category-count">' + count + '</span>';
        if (locked) {
            html += '<span class="gallery-category-lock" title="需要密码">' + lockSvg(14) + '</span>';
        } else if (password) {
            html += '<button type="button" class="gallery-category-relock" title="重新锁定" aria-label="重新锁定">' + lockSvg(14) + '</button>';
        }
        html += '</div>';

        if (desc) {
            html += '<p class="gallery-category-desc">' + escapeHtml(desc) + '</p>';
        }

        html += '<div class="gallery-category-body">';

        if (node.items.length) {
            html += '<div class="site-grid gallery-grid">';
            node.items.forEach(function (item) {
                html += renderCard(item);
            });
            html += '</div>';
        }

        var visibleChildren = sortNodes(node.children.filter(function (c) {
            return !(c.meta && c.meta.hidden === true);
        }));

        if (visibleChildren.length) {
            html += '<div class="gallery-children">';
            visibleChildren.forEach(function (c) {
                html += renderNode(c);
            });
            html += '</div>';
        }

        if (!node.items.length && !visibleChildren.length) {
            html += '<div class="gallery-empty">暂无媒体文件</div>';
        }

        html += '</div></section>';
        return html;
    }

    function renderGallery() {
        var root = byId(ROOT_ID);
        if (!root) return;

        var data = window.GALLERY_DATA;
        if (!data || !Array.isArray(data.items)) {
            showEmpty('未找到图库索引。请先运行 node tool/build-gallery.mjs 生成 page/gallery-manifest.js');
            return;
        }

        items = [];
        categories = data.categories || {};
        unlockedMap = null;

        var tree = buildTree(data.items);
        var topNodes = sortNodes(tree.children).filter(function (n) {
            return !(n.meta && n.meta.hidden === true);
        });

        if (!topNodes.length) {
            showEmpty('暂无内容，敬请期待...');
            return;
        }

        var html = '';
        topNodes.forEach(function (node) {
            html += renderNode(node);
        });
        root.innerHTML = html;
    }

    function showEmpty(text) {
        var root = byId(ROOT_ID);
        if (!root) return;
        root.innerHTML = '<div class="site-grid"><div class="site-cell-full">'
            + '<div class="layui-card site-card">'
            + '<div class="layui-card-body" style="text-align:center;padding:48px 20px;">'
            + '<div class="site-card-icon"><i class="layui-icon layui-icon-picture"></i></div>'
            + '<p>' + escapeHtml(text) + '</p>'
            + '</div></div></div></div>';
    }

    /* ---------- 交互 ---------- */

    function handleCategoryHead(head) {
        var section = closest(head, '.gallery-category');
        if (!section) return;

        var path = section.getAttribute('data-category');
        var meta = categories[path] || {};
        var locked = section.getAttribute('data-locked') === 'true';

        if (locked && meta.password) {
            askPassword('分类访问验证', meta.password).then(function (ok) {
                if (!ok) return;
                markUnlocked('category:' + path);
                collapsedState[path] = false;
                renderGallery();
            });
            return;
        }

        var collapsed = section.getAttribute('data-collapsed') === 'true';
        var next = !collapsed;

        collapsedState[path] = next;
        section.classList.toggle('is-collapsed', next);
        section.setAttribute('data-collapsed', next ? 'true' : 'false');
        head.setAttribute('aria-expanded', next ? 'false' : 'true');
    }

    function handleRelockCategory(btn) {
        var section = closest(btn, '.gallery-category');
        if (!section) return;

        var path = section.getAttribute('data-category');
        clearUnlockedCategoryPrefix(path);
        clearCollapsedStatePrefix(path);
        renderGallery();
    }

    function unlockCard(card, item) {
        markUnlocked('file:' + item.file);
        card.classList.remove('is-locked');
        card.removeAttribute('data-locked');

        var wrap = card.querySelector('.gallery-thumb-wrap');
        if (wrap && !wrap.querySelector('.gallery-card-relock')) {
            var btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'gallery-card-relock';
            btn.title = '重新锁定';
            btn.setAttribute('aria-label', '重新锁定');
            btn.innerHTML = lockSvg(14);
            wrap.appendChild(btn);
        }
    }

    function handleCardClick(card) {
        var index = Number(card.getAttribute('data-index'));
        var item = items[index];
        if (!item) return;

        var locked = !!item.password && !isUnlocked('file:' + item.file);
        if (locked) {
            askPassword(item.type === 'video' ? '视频访问验证' : '图片访问验证', item.password).then(function (ok) {
                if (!ok) return;
                unlockCard(card, item);
                openPreview(index);
            });
            return;
        }

        openPreview(index);
    }

    function handleRelockImage(btn) {
        var card = closest(btn, '.gallery-card');
        if (!card) return;

        var index = Number(card.getAttribute('data-index'));
        var item = items[index];
        if (!item) return;

        unmarkUnlocked('file:' + item.file);
        card.classList.add('is-locked');
        card.setAttribute('data-locked', 'true');
        if (btn.parentNode) btn.parentNode.removeChild(btn);
    }

    function openVideoPreview(item) {
        var url = resolveUrl(item.file);
        var title = item.title || item.name || '';
        var content = '<div class="gallery-video-wrap">'
            + '<video class="gallery-video-player" src="' + escapeHtml(url) + '" controls autoplay playsinline preload="metadata"></video>'
            + '</div>';

        if (window.layui && typeof window.layui.use === 'function') {
            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (!layer) {
                    window.open(url, '_blank', 'noopener');
                    return;
                }
                var width = Math.min(900, Math.floor((window.innerWidth || 1024) * 0.92));
                layer.open({
                    type: 1,
                    title: escapeHtml(title),
                    area: [width + 'px', 'auto'],
                    shadeClose: true,
                    content: content
                });
            });
        } else {
            window.open(url, '_blank', 'noopener');
        }
    }

    function openPreview(index) {
        var item = items[index];
        if (!item) return;

        if (item.type === 'video') {
            openVideoPreview(item);
            return;
        }

        var url = resolveUrl(item.file);
        var title = item.title || item.name || '';

        if (window.layui && typeof window.layui.use === 'function') {
            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (!layer) {
                    window.open(url, '_blank', 'noopener');
                    return;
                }
                if (typeof layer.photos === 'function') {
                    layer.photos({
                        photos: {
                            title: escapeHtml(title),
                            data: [{ src: url, thumb: url, alt: escapeHtml(title) }]
                        },
                        shadeClose: true,
                        anim: 5
                    });
                    return;
                }
                layer.open({
                    type: 1,
                    title: escapeHtml(title),
                    shadeClose: true,
                    area: ['auto', 'auto'],
                    content: '<div style="padding:8px;"><img src="' + escapeHtml(url)
                        + '" alt="' + escapeHtml(title)
                        + '" style="display:block;max-width:86vw;max-height:80vh;"></div>'
                });
            });
        } else {
            window.open(url, '_blank', 'noopener');
        }
    }

    /* ---------- 启动 ---------- */

    function init() {
        var root = byId(ROOT_ID);
        if (!root) return;

        root.addEventListener('click', function (e) {
            var relockCat = closest(e.target, '.gallery-category-relock');
            if (relockCat) {
                e.preventDefault();
                handleRelockCategory(relockCat);
                return;
            }

            var relockImg = closest(e.target, '.gallery-card-relock');
            if (relockImg) {
                e.preventDefault();
                handleRelockImage(relockImg);
                return;
            }

            var head = closest(e.target, '.gallery-category-head');
            if (head) {
                handleCategoryHead(head);
                return;
            }

            var card = closest(e.target, '.gallery-card');
            if (card) handleCardClick(card);
        });

        root.addEventListener('keydown', function (e) {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            if (closest(e.target, 'button')) return;

            var head = closest(e.target, '.gallery-category-head');
            if (head) {
                e.preventDefault();
                handleCategoryHead(head);
                return;
            }

            var card = closest(e.target, '.gallery-card');
            if (card) {
                e.preventDefault();
                handleCardClick(card);
            }
        });

        root.addEventListener('error', function (e) {
            var t = e.target;
            if (!t || !t.classList || !t.classList.contains('gallery-thumb')) return;
            if (t.parentNode && t.parentNode.classList) t.parentNode.classList.add('is-error');
            t.style.display = 'none';
        }, true);

        renderGallery();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();