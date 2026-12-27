/**
 * wmp666 个人主页 - 全站公共脚本
 * 供 index.html 与 page/* 复用；整体 null-safe，任何元素缺失都不会抛错。
 */
(function () {
    'use strict';

    var EMAIL = '2134868121@qq.com';

    var ACCESS_ROUTES = {
        '260328081011': 'game/askQuestion.html',
        'test': 'test.html',
    };

    /* ---------- 主题存储 ---------- */
    var THEME_KEY = 'wmp666-theme-mode';
    var THEME_NAME_PREFIX = 'wmp666-theme:';
    var THEME_COOKIE = 'wmp666-theme';
    var THEME_MODES = ['system', 'light', 'dark'];

    /* ------------------------------------------------------------------ */
    /* 小工具                                                              */
    /* ------------------------------------------------------------------ */

    function byId(id) {
        return document.getElementById(id) || null;
    }

    function qs(selector, root) {
        try {
            return (root || document).querySelector(selector) || null;
        } catch (e) {
            return null;
        }
    }

    function qsa(selector, root) {
        try {
            return Array.prototype.slice.call((root || document).querySelectorAll(selector));
        } catch (e) {
            return [];
        }
    }

    function closest(el, selector) {
        while (el && el !== document) {
            if (el.nodeType === 1 && el.matches && el.matches(selector)) return el;
            el = el.parentNode;
        }
        return null;
    }

    function hasLayui() {
        return typeof window.layui !== 'undefined'
            && window.layui
            && typeof window.layui.use === 'function';
    }

    function withLayer(callback) {
        if (!hasLayui()) return false;
        try {
            window.layui.use(['layer'], function () {
                var layer = window.layui.layer;
                if (layer && typeof callback === 'function') {
                    try {
                        callback(layer);
                    } catch (e) {
                        console.warn('[site] layer 回调异常：', e);
                    }
                }
            });
        } catch (e) {
            console.warn('[site] layui 加载失败：', e);
            return false;
        }
        return true;
    }

    function notify(text) {
        var handled = withLayer(function (layer) {
            layer.msg(text);
        });
        if (!handled) console.log('[site]', text);
    }

    /* ------------------------------------------------------------------ */
    /* 主题切换（跟随系统 / 浅色 / 深色）                                    */
    /* ------------------------------------------------------------------ */

    function getSystemTheme() {
        try {
            if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) {
                return 'dark';
            }
        } catch (e) {}
        return 'light';
    }

    function normalizeThemeMode(mode) {
        return THEME_MODES.indexOf(mode) !== -1 ? mode : 'system';
    }

    function getStoredThemeMode() {
        var mode = null;

        // 1) localStorage（部署后同源全站共享）
        try {
            if (window.localStorage) {
                mode = window.localStorage.getItem(THEME_KEY);
            }
        } catch (e) {}

        // 2) window.name 兜底：file:// 同标签页跳转时可携带
        if (!mode) {
            try {
                if (window.name && window.name.indexOf(THEME_NAME_PREFIX) === 0) {
                    mode = window.name.slice(THEME_NAME_PREFIX.length);
                }
            } catch (e) {}
        }

        // 3) cookie 兜底
        if (!mode) {
            try {
                var m = document.cookie.match(/(?:^|;\s*)wmp666-theme=([^;]+)/);
                if (m) mode = decodeURIComponent(m[1]);
            } catch (e) {}
        }

        return normalizeThemeMode(mode);
    }

    function saveThemeMode(mode) {
        var n = normalizeThemeMode(mode);
        try {
            if (window.localStorage) window.localStorage.setItem(THEME_KEY, n);
        } catch (e) {}
        try {
            document.cookie = THEME_COOKIE + '=' + encodeURIComponent(n)
                + '; path=/; max-age=31536000; SameSite=Lax';
        } catch (e) {}
        try {
            window.name = THEME_NAME_PREFIX + n;
        } catch (e) {}
    }

    function resolveTheme(mode) {
        return mode === 'system' ? getSystemTheme() : mode;
    }

    function applyThemeMode(mode, persist) {
        var normalized = normalizeThemeMode(mode);
        var resolved = resolveTheme(normalized);
        var root = document.documentElement;

        if (root) {
            root.setAttribute('data-theme-mode', normalized);
            root.setAttribute('data-theme', resolved);
            root.style.colorScheme = resolved;
        }

        if (persist) saveThemeMode(normalized);
        updateThemeUI(normalized);
        return resolved;
    }

    function getModeLabel(mode) {
        if (mode === 'light') return '浅色';
        if (mode === 'dark') return '深色';
        return '跟随系统';
    }

    function getThemeIconSvg(mode) {
        if (mode === 'light') {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"></path></svg>';
        }
        if (mode === 'dark') {
            return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z"></path></svg>';
        }
        return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="3" width="20" height="14" rx="2"></rect><path d="M8 21h8M12 17v4"></path></svg>';
    }

    function updateThemeUI(mode) {
        var normalized = normalizeThemeMode(mode);
        qsa('.site-theme-btn').forEach(function (btn) {
            var active = btn.getAttribute('data-theme-mode') === normalized;
            btn.classList.toggle('is-active', active);
            btn.setAttribute('aria-checked', active ? 'true' : 'false');
            btn.setAttribute('title', getModeLabel(btn.getAttribute('data-theme-mode')));
        });
    }

    function buildThemeSwitcher() {
        var item = document.createElement('li');
        item.className = 'site-theme-item';
        item.id = 'theme-item';
        item.innerHTML = [
            '<div class="site-theme-switch" role="radiogroup" aria-label="主题切换">',
            '  <button type="button" class="site-theme-btn" role="radio" data-theme-mode="system" aria-checked="false" title="跟随系统">',
            '    ' + getThemeIconSvg('system'),
            '  </button>',
            '  <button type="button" class="site-theme-btn" role="radio" data-theme-mode="light" aria-checked="false" title="浅色">',
            '    ' + getThemeIconSvg('light'),
            '  </button>',
            '  <button type="button" class="site-theme-btn" role="radio" data-theme-mode="dark" aria-checked="false" title="深色">',
            '    ' + getThemeIconSvg('dark'),
            '  </button>',
            '</div>'
        ].join('\n');
        return item;
    }

    function initTheme() {
        var currentMode = getStoredThemeMode();
        applyThemeMode(currentMode, false);

        var navRight = qs('.site-nav-right');
        if (navRight && !byId('theme-item')) {
            navRight.appendChild(buildThemeSwitcher());
        }

        var switcher = byId('theme-item');
        if (switcher) {
            switcher.addEventListener('click', function (event) {
                var btn = closest(event.target, '.site-theme-btn');
                if (!btn) return;
                var mode = btn.getAttribute('data-theme-mode');
                applyThemeMode(mode, true);
            });
        }

        // 切换器建好后再刷一次激活态
        updateThemeUI(currentMode);

        // 跟随系统时监听系统变化
        try {
            if (window.matchMedia) {
                var media = window.matchMedia('(prefers-color-scheme: dark)');
                var listener = function () {
                    if (getStoredThemeMode() === 'system') {
                        applyThemeMode('system', false);
                    }
                };
                if (typeof media.addEventListener === 'function') {
                    media.addEventListener('change', listener);
                } else if (typeof media.addListener === 'function') {
                    media.addListener(listener);
                }
            }
        } catch (e) {}
    }

    // 尽早应用一次，避免首屏闪烁
    applyThemeMode(getStoredThemeMode(), false);

    /* ------------------------------------------------------------------ */
    /* 顶部导航（手机端下拉面板）                                            */
    /* ------------------------------------------------------------------ */

    function closeNav() {
        var header = qs('.site-header');
        var toggle = byId('nav-toggle');
        if (header) header.classList.remove('nav-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }

    function initNavbar() {
        var header = qs('.site-header');
        if (!header) return;

        var toggle = byId('nav-toggle');
        if (toggle) {
            toggle.addEventListener('click', function (event) {
                event.stopPropagation();
                var open = header.classList.toggle('nav-open');
                toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
            });
        }

        qsa('.site-nav-main a').forEach(function (link) {
            link.addEventListener('click', function () {
                closeNav();
            });
        });

        document.addEventListener('click', function (event) {
            if (!header.classList.contains('nav-open')) return;
            if (header.contains(event.target)) return;
            closeNav();
        });

        document.addEventListener('keydown', function (event) {
            if (event.key === 'Escape') closeNav();
        });

        window.addEventListener('resize', function () {
            if (window.innerWidth > 768) closeNav();
        });
    }

    /* ------------------------------------------------------------------ */
    /* 邮箱复制                                                            */
    /* ------------------------------------------------------------------ */

    function copyByTextarea(text) {
        var helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', 'readonly');
        helper.style.position = 'fixed';
        helper.style.top = '-1000px';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        var copied = false;
        try {
            helper.select();
            copied = document.execCommand('copy');
        } catch (e) {
            copied = false;
        }
        document.body.removeChild(helper);
        return copied;
    }

    function copyEmail() {
        var done = function () {
            notify('已复制邮箱：' + EMAIL);
        };
        var fallback = function () {
            if (copyByTextarea(EMAIL)) {
                done();
            } else {
                notify('复制失败，请手动复制：' + EMAIL);
            }
        };

        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
            try {
                navigator.clipboard.writeText(EMAIL).then(done, fallback);
                return;
            } catch (e) {
                fallback();
                return;
            }
        }
        fallback();
    }

    /* ------------------------------------------------------------------ */
    /* 访问验证弹层                                                        */
    /* ------------------------------------------------------------------ */

    var ACCESS_LAYER_HTML = [
        '<div class="site-access">',
        '  <p class="site-access-tip">请输入访问码以继续</p>',
        '  <div class="layui-form-item">',
        '    <input type="password" id="access-code" class="layui-input"',
        '           placeholder="输入访问码" autocomplete="off">',
        '  </div>',
        '  <p class="site-access-error" id="access-error">访问码错误，请重试</p>',
        '  <div class="site-access-actions">',
        '    <button type="button" class="layui-btn layui-btn-normal" id="submit-code">确定</button>',
        '  </div>',
        '</div>'
    ].join('\n');

    function openAccessLayer() {
        return withLayer(function (layer) {
            var width = Math.min(420, Math.floor((window.innerWidth || 1024) * 0.9));
            layer.open({
                type: 1,
                title: '访问验证',
                area: [width + 'px', '280px'],
                shadeClose: true,
                content: ACCESS_LAYER_HTML,
                success: function (layero) {
                    var input = layero.find('#access-code')[0] || byId('access-code');
                    var error = qs('.site-access-error', layero[0]);
                    var submit = layero.find('#submit-code')[0] || byId('submit-code');
                    var hideTimer = null;

                    function showError() {
                        if (!error) return;
                        error.classList.add('show');
                        if (hideTimer) clearTimeout(hideTimer);
                        hideTimer = setTimeout(function () {
                            error.classList.remove('show');
                        }, 3000);
                    }

                    function trySubmit() {
                        var code = input ? String(input.value || '').trim() : '';
                        var route = Object.prototype.hasOwnProperty.call(ACCESS_ROUTES, code)
                            ? ACCESS_ROUTES[code]
                            : null;
                        if (route) {
                            window.location.href = route;
                            return;
                        }
                        if (input) input.value = '';
                        showError();
                        if (input) input.focus();
                    }

                    if (submit) submit.addEventListener('click', trySubmit);
                    if (input) {
                        input.addEventListener('keydown', function (event) {
                            if (event.key === 'Enter' || event.keyCode === 13) {
                                event.preventDefault();
                                trySubmit();
                            }
                        });
                        setTimeout(function () {
                            input.focus();
                        }, 50);
                    }
                }
            });
        });
    }

    function initHeaderActions() {
        var secretLink = byId('secret-link');
        if (secretLink) {
            secretLink.addEventListener('click', function (event) {
                event.preventDefault();
                closeNav();
                openAccessLayer();
            });
        }

        var emailBtn = byId('email-btn');
        if (emailBtn) {
            emailBtn.addEventListener('click', function (event) {
                event.preventDefault();
                copyEmail();
            });
        }
    }

    /* ------------------------------------------------------------------ */
    /* 生日彩蛋                                                            */
    /* ------------------------------------------------------------------ */

    function isAuthorBir() {
        var nameEl = byId('name');
        var introEl = byId('introduction');
        var check = window.checkDate;

        if (typeof check !== 'function') {
            if (introEl) introEl.textContent = '很高兴认识你！交个朋友吧';
            return Promise.resolve(false);
        }

        var pending;
        try {
            pending = Promise.resolve(check(9, 17, true));
        } catch (e) {
            pending = Promise.resolve(false);
        }

        return pending.then(function (isBirthday) {
            if (isBirthday) {
                if (nameEl) {
                    nameEl.innerHTML = '<i class="layui-icon layui-icon-gift"></i><br>祝自己生日快乐！';
                }
                if (introEl) introEl.textContent = '今天是我生日能祝福一下我吗';
            } else if (introEl) {
                introEl.textContent = '很高兴认识你！交个朋友吧';
            }
            return !!isBirthday;
        }, function () {
            if (introEl) introEl.textContent = '很高兴认识你！交个朋友吧';
            return false;
        });
    }

    /* ------------------------------------------------------------------ */
    /* 启动                                                                */
    /* ------------------------------------------------------------------ */

    function fadeIn() {
        var body = document.body;
        if (!body) return;
        body.style.opacity = '0';
        body.style.transition = 'opacity 0.4s ease';
        var reveal = function () {
            body.style.opacity = '1';
        };
        if (typeof window.requestAnimationFrame === 'function') {
            window.requestAnimationFrame(function () {
                window.requestAnimationFrame(reveal);
            });
        } else {
            setTimeout(reveal, 50);
        }
    }

    function start() {
        fadeIn();
        initTheme();
        initNavbar();
        initHeaderActions();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', start);
    } else {
        start();
    }
})();