/**
 * 读取 window.GALLERY_DATA 渲染图库：
 * - 分类可折叠
 * - 图片 / 分类支持密码拦截，解锁后可再次锁定
 * - 空分类也会显示
 */
(function () {
    'use strict';

    var ROOT_ID = 'gallery-root';
    var UNLOCK_KEY = 'wmp666-gallery-unlocked';

    var items = [];
    var categories = {};
    var unlockedMap = null;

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

    function imgUrl(file) {
        return '../' + encodePath(file);
    }

    function arrowSvg() {
        return '<svg class="gallery-category-arrow" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"></path></svg>';
    }

    function lockSvg(size) {
        var s = size || 18;
        return '<svg viewBox="0 0 24 24" width="' + s + '" height="' + s + '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"></rect><path d="M7 11V7a5 5 0 0 1 10 0v4"></path></svg>';
    }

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

    function markUnlocked(id) {
        var map = getUnlockedMap();
        if (map[id]) return;
        map[id] = true;
        try {
            sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(Object.keys(map)));
        } catch (e) {}
    }

    function unmarkUnlocked(id) {
        var map = getUnlockedMap();
        if (!map[id]) return;
        delete map[id];
        try {
            sessionStorage.setItem(UNLOCK_KEY, JSON.stringify(Object.keys(map)));
        } catch (e) {}
    }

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
                    area: ['300px', 'auto'],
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

    function getCategoryMeta(name) {
        return (categories && categories[name]) || {};
    }

    function compareCategory(a, b) {
        var ma = getCategoryMeta(a);
        var mb = getCategoryMeta(b);
        var oa = (ma.order != null && ma.order !== '') ? Number(ma.order) : null;
        var ob = (mb.order != null && mb.order !== '') ? Number(mb.order) : null;
        var va = oa != null && isFinite(oa);
        var vb = ob != null && isFinite(ob);
        if (va && vb && oa !== ob) return oa - ob;
        if (va && !vb) return -1;
        if (!va && vb) return 1;
        var aEmpty = a === '未分类';
        var bEmpty = b === '未分类';
        if (aEmpty && !bEmpty) return 1;
        if (!aEmpty && bEmpty) return -1;
        return String(a).localeCompare(String(b), 'zh-CN');
    }

    function groupItems(list) {
        var map = {};
        list.forEach(function (item) {
            var key = item.category || '未分类';
            if (!map[key]) map[key] = [];
            map[key].push(item);
        });

        Object.keys(categories || {}).forEach(function (key) {
            var meta = categories[key];
            if (meta && meta.hidden === true) return;
            if (!map[key]) map[key] = [];
        });

        var names = Object.keys(map).sort(compareCategory);

        return names.map(function (name) {
            var arr = map[name].slice().sort(function (a, b) {
                if (a.order != null && b.order != null && a.order !== b.order) return a.order - b.order;
                if (a.order != null && b.order == null) return -1;
                if (a.order == null && b.order != null) return 1;
                return String(a.name || a.title).localeCompare(String(b.name || b.title), 'zh-CN');
            });
            return { name: name, items: arr };
        });
    }

    function render(data) {
        var root = byId(ROOT_ID);
        if (!root) return;

        items = [];
        categories = (data && data.categories) || {};
        unlockedMap = null;

        var list = (data && Array.isArray(data.items)) ? data.items : [];
        var groups = groupItems(list);

        if (!groups.length) {
            showEmpty('暂无图片，敬请期待...');
            return;
        }

        var frag = document.createDocumentFragment();

        groups.forEach(function (group) {
            var catMeta = getCategoryMeta(group.name);
            var catPassword = catMeta.password || '';
            var catLocked = !!catPassword && !isUnlocked('category:' + group.name);
            var collapsed = catLocked || catMeta.collapsed === true;

            var section = document.createElement('section');
            section.className = 'gallery-category'
                + (catLocked ? ' is-locked' : '')
                + (collapsed ? ' is-collapsed' : '');
            section.setAttribute('data-category', group.name);
            section.setAttribute('data-locked', catLocked ? 'true' : 'false');
            section.setAttribute('data-collapsed', collapsed ? 'true' : 'false');

            var head = document.createElement('div');
            head.className = 'gallery-category-head';
            head.setAttribute('role', 'button');
            head.setAttribute('tabindex', '0');
            head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');

            var headHtml = '';
            headHtml += arrowSvg();
            headHtml += '<h3 class="gallery-category-title">' + escapeHtml(catMeta.title || group.name) + '</h3>';
            headHtml += '<span class="gallery-category-count">' + group.items.length + '</span>';
            if (catLocked) {
                headHtml += '<span class="gallery-category-lock" title="需要密码">' + lockSvg(14) + '</span>';
            } else if (catPassword) {
                headHtml += '<button type="button" class="gallery-category-relock" title="重新锁定" aria-label="重新锁定">' + lockSvg(14) + '</button>';
            }
            head.innerHTML = headHtml;
            section.appendChild(head);

            if (catMeta.description) {
                var descEl = document.createElement('p');
                descEl.className = 'gallery-category-desc';
                descEl.textContent = catMeta.description;
                section.appendChild(descEl);
            }

            var grid = document.createElement('div');
            grid.className = 'site-grid gallery-grid';

            if (!group.items.length) {
                var emptyEl = document.createElement('div');
                emptyEl.className = 'gallery-empty';
                emptyEl.textContent = '暂无图片';
                grid.appendChild(emptyEl);
            }

            group.items.forEach(function (item) {
                item._index = items.length;
                items.push(item);

                var locked = !!item.password && !isUnlocked('file:' + item.file);
                var unlockedWithPwd = !!item.password && !locked;

                var card = document.createElement('div');
                card.className = 'layui-card site-card gallery-card' + (locked ? ' is-locked' : '');
                card.setAttribute('data-index', item._index);
                card.setAttribute('role', 'button');
                card.setAttribute('tabindex', '0');
                card.setAttribute('aria-label', '查看大图：' + (item.title || item.name || ''));
                if (locked) card.setAttribute('data-locked', 'true');

                var url = imgUrl(item.file);
                var title = item.title || item.name || '';
                var desc = item.desc || '';
                var tags = Array.isArray(item.tags) ? item.tags : [];

                var html = '';
                html += '<div class="gallery-thumb-wrap">';
                html += '<img class="gallery-thumb" src="' + escapeHtml(url) + '" alt="' + escapeHtml(title) + '" loading="lazy" decoding="async">';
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
                html += '</div>';
                card.innerHTML = html;
                grid.appendChild(card);
            });

            section.appendChild(grid);
            frag.appendChild(section);
        });

        root.innerHTML = '';
        root.appendChild(frag);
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

    function handleCategoryHead(head) {
        var section = closest(head, '.gallery-category');
        if (!section) return;

        var cat = section.getAttribute('data-category');
        var meta = getCategoryMeta(cat);
        var locked = section.getAttribute('data-locked') === 'true';

        if (locked && meta.password) {
            askPassword('分类访问验证', meta.password).then(function (ok) {
                if (!ok) return;

                markUnlocked('category:' + cat);

                section.classList.remove('is-locked', 'is-collapsed');
                section.setAttribute('data-locked', 'false');
                section.setAttribute('data-collapsed', 'false');
                head.setAttribute('aria-expanded', 'true');

                var lockEl = head.querySelector('.gallery-category-lock');
                if (lockEl && lockEl.parentNode) lockEl.parentNode.removeChild(lockEl);

                if (!head.querySelector('.gallery-category-relock')) {
                    var btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'gallery-category-relock';
                    btn.title = '重新锁定';
                    btn.setAttribute('aria-label', '重新锁定');
                    btn.innerHTML = lockSvg(14);
                    head.appendChild(btn);
                }
            });
            return;
        }

        var collapsed = section.getAttribute('data-collapsed') === 'true';
        var next = !collapsed;
        section.classList.toggle('is-collapsed', next);
        section.setAttribute('data-collapsed', next ? 'true' : 'false');
        head.setAttribute('aria-expanded', next ? 'false' : 'true');
    }

    function handleCardClick(card) {
        var index = Number(card.getAttribute('data-index'));
        var item = items[index];
        if (!item) return;

        var locked = !!item.password && !isUnlocked('file:' + item.file);
        if (locked) {
            askPassword('图片访问验证', item.password).then(function (ok) {
                if (!ok) return;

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

                openPreview(index);
            });
            return;
        }
        openPreview(index);
    }

    function handleRelockCategory(btn) {
        var section = closest(btn, '.gallery-category');
        if (!section) return;
        var cat = section.getAttribute('data-category');
        var head = section.querySelector('.gallery-category-head');
        if (!head) return;

        unmarkUnlocked('category:' + cat);

        section.classList.add('is-locked', 'is-collapsed');
        section.setAttribute('data-locked', 'true');
        section.setAttribute('data-collapsed', 'true');
        head.setAttribute('aria-expanded', 'false');

        if (btn.parentNode) btn.parentNode.removeChild(btn);

        if (!head.querySelector('.gallery-category-lock')) {
            var lock = document.createElement('span');
            lock.className = 'gallery-category-lock';
            lock.title = '需要密码';
            lock.innerHTML = lockSvg(14);
            head.appendChild(lock);
        }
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

    function openPreview(index) {
        var item = items[index];
        if (!item) return;

        var url = imgUrl(item.file);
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

        var data = window.GALLERY_DATA;
        if (!data || !Array.isArray(data.items)) {
            showEmpty('未找到图库索引。请先运行 node tools/build-gallery.mjs 生成 page/gallery-manifest.js');
            return;
        }

        render(data);
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();