/**
 * wmp666 图库：自动读取 gallery/ 下“同名 JSON + 图片”，按文件夹分类显示。
 * 依赖 GitHub 公开仓库 API 获取文件列表；JSON/图片走站点同源资源。
 */
(function () {
    'use strict';

    var CONFIG = {
        owner: 'wmp666',
        // 'auto' 时按 repoCandidates 逐个尝试；也可直接写死仓库名
        repo: 'auto',
        repoCandidates: ['wmp666.github.io', 'wmp666.pages.dev', 'wmp666'],
        branch: '',            // 留空自动取默认分支
        root: 'gallery',       // 仓库根目录下的图库目录
        basePath: '../',       // 从 page/showImage.html 到站点根
        rootEl: 'gallery-root',
        statusEl: 'gallery-status-text',
        mediaExts: ['.jpg', '.jpeg', '.png', '.webp', '.gif', '.avif', '.bmp', '.svg'],
        skipJsonNames: ['manifest.json']
    };

    var MEDIA_RE = /\.(jpe?g|png|webp|gif|avif|bmp|svg)$/i;
    var renderedItems = [];
    var fileMap = new Map();
    var rootDir = '';
    var rootPrefix = '';

    /* ------------------------------------------------------------------ */
    /* 小工具                                                              */
    /* ------------------------------------------------------------------ */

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

    function basename(path) {
        var i = String(path).lastIndexOf('/');
        return i === -1 ? path : path.slice(i + 1);
    }

    function trimSlashes(str) {
        return String(str || '').replace(/^\/+|\/+$/g, '');
    }

    function normalizePath(path) {
        var parts = String(path).split('/');
        var out = [];
        parts.forEach(function (seg) {
            if (!seg || seg === '.') return;
            if (seg === '..') {
                if (out.length) out.pop();
            } else {
                out.push(seg);
            }
        });
        return out.join('/');
    }

    function encodePath(path) {
        return String(path).split('/').map(function (seg) {
            return encodeURIComponent(seg);
        }).join('/');
    }

    function escapeHtml(str) {
        return String(str == null ? '' : str)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function escapeAttr(str) {
        return escapeHtml(str);
    }

    /* ------------------------------------------------------------------ */
    /* 请求与仓库信息                                                        */
    /* ------------------------------------------------------------------ */

    function requestJson(url) {
        return fetch(url, {
            headers: { 'Accept': 'application/vnd.github+json' }
        }).then(function (res) {
            if (!res.ok) {
                var err = new Error('GitHub API 请求失败（HTTP ' + res.status + '）');
                err.status = res.status;
                if (res.status === 403) {
                    var remaining = res.headers.get('x-ratelimit-remaining');
                    if (remaining === '0') {
                        err.message = 'GitHub API 匿名请求次数已用完，请稍后再试';
                    }
                }
                throw err;
            }
            return res.json();
        });
    }

    function getRepoInfo() {
        var cacheKey = 'wmp666-gallery-info-v1';
        try {
            var cached = JSON.parse(sessionStorage.getItem(cacheKey) || 'null');
            if (cached && cached.owner === CONFIG.owner && cached.repo && cached.branch) {
                return Promise.resolve(cached);
            }
        } catch (e) {}

        var candidates = (CONFIG.repo && CONFIG.repo !== 'auto')
            ? [CONFIG.repo]
            : (CONFIG.repoCandidates || []);

        if (!candidates.length) {
            return Promise.reject(new Error('未配置 GitHub 仓库名'));
        }

        return tryCandidates(candidates, 0).then(function (info) {
            try {
                sessionStorage.setItem(cacheKey, JSON.stringify(info));
            } catch (e) {}
            return info;
        });
    }

    function tryCandidates(candidates, index) {
        if (index >= candidates.length) {
            return Promise.reject(new Error(
                '无法访问 GitHub 仓库（候选：' + candidates.join(', ') +
                '）。请检查 gallery.js 中的 repo 配置，并确认仓库是公开仓库。'
            ));
        }

        var repo = candidates[index];
        var url = 'https://api.github.com/repos/'
            + encodeURIComponent(CONFIG.owner) + '/'
            + encodeURIComponent(repo);

        return requestJson(url).then(function (data) {
            return {
                owner: CONFIG.owner,
                repo: repo,
                branch: CONFIG.branch || data.default_branch || 'main'
            };
        }, function (err) {
            if (err && err.status === 403) return Promise.reject(err);
            return tryCandidates(candidates, index + 1);
        });
    }

    function fetchTree(info) {
        var branchPath = String(info.branch).split('/').map(encodeURIComponent).join('/');
        var url = 'https://api.github.com/repos/'
            + encodeURIComponent(info.owner) + '/'
            + encodeURIComponent(info.repo)
            + '/git/trees/' + branchPath + '?recursive=1';

        return requestJson(url).then(function (data) {
            if (data && data.truncated) {
                throw new Error('仓库文件列表过大，GitHub 返回的目录树被截断；请把图库放到独立仓库或减少文件数量');
            }
            return (data && data.tree) || [];
        }, function (err) {
            if (err && err.status === 404) {
                throw new Error('未找到仓库分支：' + info.branch + '（请检查 gallery.js 中的 branch 配置或仓库名）');
            }
            throw err;
        });
    }

    function rawUrl(info, path) {
        return 'https://raw.githubusercontent.com/'
            + info.owner + '/' + info.repo + '/'
            + encodeURIComponent(info.branch) + '/'
            + encodePath(path);
    }

    /* ------------------------------------------------------------------ */
    /* 目录配对与加载                                                       */
    /* ------------------------------------------------------------------ */

    function getRelativeDir(dir) {
        if (!rootPrefix) return dir;
        if (dir === rootDir) return '';
        if (dir.indexOf(rootPrefix) === 0) return dir.slice(rootPrefix.length);
        return '';
    }

    function resolveMediaPath(jsonDir, fileField) {
        var candidate;
        if (fileField.charAt(0) === '/') {
            candidate = normalizePath(fileField.slice(1));
        } else {
            candidate = normalizePath((jsonDir ? jsonDir + '/' : '') + fileField);
        }
        if (!candidate) return null;
        var found = fileMap.get(candidate.toLowerCase());
        if (!found || !MEDIA_RE.test(found)) return null;
        return found;
    }

    function loadItem(entry, info) {
        var jsonPath = entry.path;
        var dir = jsonPath.indexOf('/') === -1 ? '' : jsonPath.slice(0, jsonPath.lastIndexOf('/'));
        var baseNoExt = jsonPath.replace(/\.json$/i, '');
        var fileName = basename(baseNoExt);

        var jsonUrl = location.protocol === 'file:'
            ? rawUrl(info, jsonPath)
            : CONFIG.basePath + encodePath(jsonPath);

        return fetch(jsonUrl, { cache: 'no-cache' }).then(function (res) {
            if (!res.ok) throw new Error('HTTP ' + res.status);
            return res.json();
        }).then(function (meta) {
            if (!meta || typeof meta !== 'object' || Array.isArray(meta)) return null;
            if (meta.hidden === true) return null;

            var mediaPath = null;
            if (typeof meta.file === 'string' && meta.file.trim()) {
                mediaPath = resolveMediaPath(dir, meta.file.trim());
            }
            if (!mediaPath) {
                for (var i = 0; i < CONFIG.mediaExts.length; i++) {
                    var found = fileMap.get((baseNoExt + CONFIG.mediaExts[i]).toLowerCase());
                    if (found) {
                        mediaPath = found;
                        break;
                    }
                }
            }
            if (!mediaPath) return null;

            var title = typeof meta.title === 'string' && meta.title.trim()
                ? meta.title.trim()
                : fileName;

            var desc = '';
            if (typeof meta.description === 'string') {
                desc = meta.description;
            } else if (typeof meta.desc === 'string') {
                desc = meta.desc;
            }

            var tags = [];
            if (Array.isArray(meta.tags)) {
                tags = meta.tags.filter(function (t) {
                    return typeof t === 'string' && t.trim();
                }).map(function (t) {
                    return t.trim();
                });
            } else if (typeof meta.tags === 'string' && meta.tags.trim()) {
                tags = meta.tags.split(/[,，]/).map(function (t) {
                    return t.trim();
                }).filter(Boolean);
            }

            var order = null;
            if (meta.order !== undefined && meta.order !== null && meta.order !== '') {
                var n = Number(meta.order);
                if (isFinite(n)) order = n;
            }

            var relDir = getRelativeDir(dir);

            return {
                jsonPath: jsonPath,
                mediaPath: mediaPath,
                mediaUrl: CONFIG.basePath + encodePath(mediaPath),
                title: title,
                desc: desc,
                tags: tags,
                order: order,
                fileName: fileName,
                category: relDir || '未分类'
            };
        });
    }

    function mapLimit(items, limit, fn) {
        return new Promise(function (resolve) {
            var results = new Array(items.length);
            var index = 0;
            var active = 0;
            var finished = 0;

            if (!items.length) {
                resolve(results);
                return;
            }

            function launch() {
                while (active < limit && index < items.length) {
                    var i = index++;
                    active++;
                    (function (idx) {
                        Promise.resolve()
                            .then(function () { return fn(items[idx], idx); })
                            .then(function (res) {
                                results[idx] = res;
                            }, function (err) {
                                results[idx] = null;
                                console.warn('[gallery] 读取失败：' + items[idx].path, err);
                            })
                            .then(function () {
                                active--;
                                finished++;
                                if (finished === items.length) {
                                    resolve(results);
                                } else {
                                    launch();
                                }
                            });
                    })(i);
                }
            }

            launch();
        });
    }

    function loadGallery() {
        var root = byId(CONFIG.rootEl);
        if (!root) return Promise.resolve();

        setStatus('正在获取仓库目录...');

        return getRepoInfo().then(function (info) {
            return fetchTree(info).then(function (tree) {
                rootDir = trimSlashes(CONFIG.root);
                rootPrefix = rootDir ? rootDir + '/' : '';

                var hasRoot = !rootDir || tree.some(function (entry) {
                    return entry.type === 'tree' && entry.path === rootDir;
                });

                if (!hasRoot) {
                    throw new Error('未找到图库目录：' + rootDir + '/（请检查 gallery.js 中的 root 配置）');
                }

                var files = tree.filter(function (entry) {
                    return entry.type === 'blob'
                        && (!rootPrefix || entry.path.indexOf(rootPrefix) === 0);
                });

                fileMap = new Map();
                files.forEach(function (entry) {
                    fileMap.set(entry.path.toLowerCase(), entry.path);
                });

                var jsonEntries = files.filter(function (entry) {
                    if (!/\.json$/i.test(entry.path)) return false;
                    var name = basename(entry.path).toLowerCase();
                    return CONFIG.skipJsonNames.indexOf(name) === -1;
                });

                if (!jsonEntries.length) {
                    showStatus('暂无图片，敬请期待...');
                    return;
                }

                setStatus('正在读取图片信息...');

                return mapLimit(jsonEntries, 4, function (entry) {
                    return loadItem(entry, info);
                }).then(function (results) {
                    var items = results.filter(Boolean);
                    if (!items.length) {
                        showStatus('图库中没有可显示的图片：请检查 JSON 是否与同名图片配对，或 JSON 中的 file 是否正确。', true);
                        return;
                    }
                    render(items);
                });
            });
        }).catch(function (err) {
            console.warn('[gallery]', err);
            showStatus('加载图库失败：' + (err && err.message ? err.message : err), true);
        });
    }

    /* ------------------------------------------------------------------ */
    /* 渲染                                                                */
    /* ------------------------------------------------------------------ */

    function groupItems(items) {
        var map = {};
        items.forEach(function (item) {
            var key = item.category || '未分类';
            if (!map[key]) map[key] = [];
            map[key].push(item);
        });

        var names = Object.keys(map).sort(function (a, b) {
            var aEmpty = a === '未分类';
            var bEmpty = b === '未分类';
            if (aEmpty && !bEmpty) return 1;
            if (!aEmpty && bEmpty) return -1;
            return a.localeCompare(b, 'zh-CN');
        });

        return names.map(function (name) {
            var arr = map[name].slice().sort(function (a, b) {
                if (a.order !== null && b.order !== null && a.order !== b.order) {
                    return a.order - b.order;
                }
                if (a.order !== null && b.order === null) return -1;
                if (a.order === null && b.order !== null) return 1;
                return a.fileName.localeCompare(b.fileName, 'zh-CN');
            });
            return { name: name, items: arr };
        });
    }

    function render(items) {
        var root = byId(CONFIG.rootEl);
        if (!root) return;

        renderedItems = [];
        var groups = groupItems(items);
        var html = '';

        groups.forEach(function (group) {
            html += '<section class="gallery-category">';
            html += '<div class="gallery-category-head">';
            html += '<h3 class="gallery-category-title">' + escapeHtml(group.name) + '</h3>';
            html += '<span class="gallery-category-count">' + group.items.length + '</span>';
            html += '</div>';
            html += '<div class="site-grid gallery-grid">';

            group.items.forEach(function (item) {
                item.index = renderedItems.length;
                renderedItems.push(item);

                var title = item.title;
                var desc = item.desc;
                var tagsHtml = '';

                if (item.tags && item.tags.length) {
                    tagsHtml = '<div class="gallery-tags">' + item.tags.map(function (tag) {
                        return '<span class="gallery-tag">' + escapeHtml(tag) + '</span>';
                    }).join('') + '</div>';
                }

                html += '<div class="layui-card site-card gallery-card" data-index="' + item.index + '" role="button" tabindex="0" aria-label="查看大图：' + escapeAttr(title) + '">';
                html += '<div class="gallery-thumb-wrap">';
                html += '<img class="gallery-thumb" src="' + escapeAttr(item.mediaUrl) + '" alt="' + escapeAttr(title) + '" loading="lazy" decoding="async">';
                html += '</div>';
                html += '<div class="layui-card-body">';
                html += '<h4 class="gallery-title">' + escapeHtml(title) + '</h4>';
                if (desc) {
                    html += '<p class="gallery-desc">' + escapeHtml(desc) + '</p>';
                }
                html += tagsHtml;
                html += '</div>';
                html += '</div>';
            });

            html += '</div></section>';
        });

        root.innerHTML = html;
    }

    function setStatus(text) {
        var el = byId(CONFIG.statusEl);
        if (el) el.textContent = text;
    }

    function showStatus(text, isError) {
        var root = byId(CONFIG.rootEl);
        if (!root) return;

        root.innerHTML = '<div class="site-grid"><div class="site-cell-full">'
            + '<div class="layui-card site-card">'
            + '<div class="layui-card-body" style="text-align:center;padding:48px 20px;">'
            + '<div class="site-card-icon"><i class="layui-icon layui-icon-picture"></i></div>'
            + '<p>' + escapeHtml(text) + '</p>'
            + '</div></div></div></div>';
    }

    /* ------------------------------------------------------------------ */
    /* 预览                                                                */
    /* ------------------------------------------------------------------ */

    function openPreviewByIndex(index) {
        var item = renderedItems[Number(index)];
        if (!item) return;

        if (window.layui && typeof window.layui.use === 'function') {
            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (!layer) {
                    window.open(item.mediaUrl, '_blank', 'noopener');
                    return;
                }

                if (typeof layer.photos === 'function') {
                    layer.photos({
                        photos: {
                            title: escapeHtml(item.title),
                            data: [{
                                src: item.mediaUrl,
                                thumb: item.mediaUrl,
                                alt: escapeAttr(item.title)
                            }]
                        },
                        shadeClose: true,
                        anim: 5
                    });
                    return;
                }

                layer.open({
                    type: 1,
                    title: escapeHtml(item.title),
                    shadeClose: true,
                    area: ['auto', 'auto'],
                    content: '<div style="padding:8px;"><img src="' + escapeAttr(item.mediaUrl) + '" alt="' + escapeAttr(item.title) + '" style="display:block;max-width:86vw;max-height:80vh;"></div>'
                });
            });
        } else {
            window.open(item.mediaUrl, '_blank', 'noopener');
        }
    }

    /* ------------------------------------------------------------------ */
    /* 启动                                                                */
    /* ------------------------------------------------------------------ */

    function init() {
        var root = byId(CONFIG.rootEl);
        if (!root) return;

        root.addEventListener('click', function (event) {
            var card = closest(event.target, '.gallery-card');
            if (!card) return;
            openPreviewByIndex(card.getAttribute('data-index'));
        });

        root.addEventListener('keydown', function (event) {
            if (event.key !== 'Enter' && event.key !== ' ') return;
            var card = closest(event.target, '.gallery-card');
            if (!card) return;
            event.preventDefault();
            openPreviewByIndex(card.getAttribute('data-index'));
        });

        // 图片加载失败时显示占位
        root.addEventListener('error', function (event) {
            var target = event.target;
            if (!target || !target.classList || !target.classList.contains('gallery-thumb')) return;
            var wrap = target.parentNode;
            if (wrap && wrap.classList) wrap.classList.add('is-error');
            target.style.display = 'none';
        }, true);

        loadGallery();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();