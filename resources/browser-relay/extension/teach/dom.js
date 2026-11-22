// info 教学录制 DOM 辅助：可见文本、事件目标、敏感输入判断与元素描述
// info 只读页面，不修改元素
(function (root) {
  'use strict';

  /** 可交互元素选择器 */
  var ACTIONABLE = 'button,a[href],input,label,select,textarea,summary,[role],[contenteditable]';

  /** 读取元素 API */
  function elementApi() {
    return root.YunaRelay.teach.element;
  }

  /** 可见文本 */
  function visibleText(element) {
    if (!(element instanceof Element)) {
      return '';
    }
    var style = getComputedStyle(element);
    if (style.display === 'none' || style.visibility !== 'visible' || style.opacity === '0') {
      return '';
    }
    if (style.display !== 'contents' && element.getClientRects().length === 0) {
      return '';
    }
    return element instanceof HTMLElement ? element.innerText : element.textContent || '';
  }

  /** 从事件路径中挑出目标元素 */
  function targetFor(event) {
    var first = null;
    var actionable = null;
    var path = event.composedPath ? event.composedPath() : [];
    for (var index = 0; index < path.length; index += 1) {
      var item = path[index];
      if (!(item instanceof Element)) {
        continue;
      }
      if (item.id === 'yuna-overlay-host') {
        return null;
      }
      if (!first) {
        first = item;
      }
      if (!actionable && item.matches(ACTIONABLE)) {
        actionable = item;
      }
    }
    return actionable || first;
  }

  /** 判断敏感输入 */
  function privateInput(element) {
    if (!(element instanceof HTMLInputElement)) {
      return false;
    }
    return (
      element.type === 'password' ||
      element.type === 'hidden' ||
      /\b(?:current|new)-password\b/.test(element.autocomplete || '')
    );
  }

  /** 描述元素 */
  function describe(kind, element) {
    var api = elementApi();
    var node = element.getRootNode();
    var scope = node instanceof ShadowRoot ? node : document;
    var text = visibleText(element).trim();
    if (text === '' && element.parentElement) {
      text = visibleText(element.parentElement).trim();
    }
    return {
      kind: kind,
      url: location.href,
      title: document.title,
      role: api.roleFor(element),
      name: api.nameFor(element, scope, function (target, includeHidden) {
        if (includeHidden) {
          return target.textContent || '';
        }
        return target instanceof Element ? visibleText(target) : '';
      }),
      selector: api.selectorFor(element, scope, CSS.escape),
      text: text.replace(/\s+/g, ' ').slice(0, 120) || undefined,
      viewport: { width: innerWidth, height: innerHeight },
      at: Date.now(),
    };
  }

  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.dom = {
    ACTIONABLE: ACTIONABLE,
    visibleText: visibleText,
    targetFor: targetFor,
    privateInput: privateInput,
    describe: describe,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
