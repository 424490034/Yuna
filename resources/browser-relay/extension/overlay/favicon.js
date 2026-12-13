// info 页面浮层标签图标：会话工作时把页面图标换成品牌标记，结束后还原
// info 只改写页面自身的 icon 链接；导航或 CSP 拒绝时安全退回
(function (root, factory) {
  'use strict';
  var api = factory(root);
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.overlay = root.YunaRelay.overlay || {};
  root.YunaRelay.overlay.favicon = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function (root) {
  'use strict';

  /** 品牌标记的 π 形路径，视口为 64×64 */
  var MARK_PATH = 'M10 14h44v9H43v33h-9V23h-9v22h-9V23H10z';

  /** 导航后重新接管图标的延迟（毫秒） */
  var REAPPLY_AFTER_MS = 50;

  /** 生成品牌标记的 data SVG 地址 */
  function markHref() {
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="6 9 52 52">' +
      '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">' +
      '<stop offset="0" stop-color="#2f6fed"/><stop offset="1" stop-color="#00c2ff"/>' +
      '</linearGradient></defs>' +
      '<path fill="url(#g)" d="' +
      MARK_PATH +
      '"/></svg>';
    return 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  /** 计算默认图标地址，用于移除前回退 */
  function defaultHref(location) {
    if (!location || typeof location.href !== 'string' || location.href === '') return '';
    try {
      return new URL('/favicon.ico', location.href).href;
    } catch (error) {
      return '';
    }
  }

  /**
   * 创建图标切换器
   * @param {{document?:object, window?:object, location?:object}} options 可选依赖
   */
  function create(options) {
    var settings = options || {};
    var doc = settings.document || root.document;
    var win = settings.window || root.window;
    var location = settings.location || root.location;
    var href = markHref();
    var wanted = false;
    var blocked = false;
    var rewritten = [];
    var added = null;
    var reapply = null;
    var listeners = [];

    /** 注册事件监听并记录以便释放 */
    function listen(target, type, handler) {
      if (!target || typeof target.addEventListener !== 'function') return;
      try {
        target.addEventListener(type, handler);
        listeners.push([target, type, handler]);
      } catch (error) {
        // 目标不支持该事件时忽略
      }
    }

    /** 收集页面声明的图标链接（rel 含 icon 且大小写不敏感） */
    function iconLinks() {
      var links = doc.querySelectorAll('link[rel]');
      var icons = [];
      for (var i = 0; i < links.length; i++) {
        var link = links[i];
        var rel = link.getAttribute('rel') || link.rel || '';
        if (/(^|\s)icon(\s|$)/i.test(rel)) icons.push(link);
      }
      return icons;
    }

    /** 把品牌标记写到页面现有的图标链接上，缺省时补一个 */
    function apply() {
      if (added && added.isConnected) return;
      var links = iconLinks();
      for (var i = 0; i < links.length; i++) {
        var link = links[i];
        var current = link.getAttribute('href');
        if (current === null || current === href) continue;
        rewritten.push([link, current]);
        link.setAttribute('href', href);
      }
      if (links.length > 0 || !doc.head) return;
      added = doc.createElement('link');
      added.rel = 'icon';
      added.setAttribute('href', href);
      doc.head.appendChild(added);
    }

    /** 还原页面原有的图标链接 */
    function restore() {
      for (var i = 0; i < rewritten.length; i++) {
        var link = rewritten[i][0];
        if (link.getAttribute('href') === href) link.setAttribute('href', rewritten[i][1]);
      }
      rewritten = [];
      if (!added) return;
      var fallback = defaultHref(location);
      if (fallback !== '') added.setAttribute('href', fallback);
      if (typeof added.remove === 'function') added.remove();
      else if (added.parentNode) added.parentNode.removeChild(added);
      added = null;
    }

    /** 按当前意图同步图标 */
    function sync() {
      if (wanted && !blocked) apply();
      else restore();
    }

    /** 显示品牌标记（true）或页面原图标（false） */
    function set(on) {
      var next = on === true;
      if (next === wanted) return;
      wanted = next;
      if (reapply !== null && win) {
        win.clearTimeout(reapply);
        reapply = null;
      }
      sync();
    }

    /** 还原图标并停止监听 */
    function dispose() {
      for (var i = 0; i < listeners.length; i++) {
        var entry = listeners[i];
        try {
          entry[0].removeEventListener(entry[1], entry[2]);
        } catch (error) {
          // 已失效的监听直接跳过
        }
      }
      listeners = [];
      set(false);
    }

    // 页面内导航会重写图标链接，导航后延迟重新接管
    listen(win && win.navigation, 'navigate', function () {
      if (!wanted || !win) return;
      restore();
      if (reapply !== null) win.clearTimeout(reapply);
      reapply = win.setTimeout(sync, REAPPLY_AFTER_MS);
    });
    // 页面 CSP 拒绝 data 图标后停止尝试，直接退回原图标
    listen(doc, 'securitypolicyviolation', function (event) {
      if (!wanted || event.effectiveDirective !== 'img-src' || event.blockedURI !== 'data') return;
      blocked = true;
      sync();
    });

    return { set: set, dispose: dispose, markHref: href };
  }

  return { create: create, markHref: markHref, MARK_PATH: MARK_PATH };
});
