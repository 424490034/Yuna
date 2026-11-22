// info 教学录制元素识别：语义角色、可读名称与稳定选择器
// info 使用鸭子类型访问元素，兼容普通 DOM 与影子根
(function (root, factory) {
  'use strict';
  var api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.YunaRelay = root.YunaRelay || {};
  root.YunaRelay.teach = root.YunaRelay.teach || {};
  root.YunaRelay.teach.element = api;
})(typeof globalThis !== 'undefined' ? globalThis : self, function () {
  'use strict';

  /** 选择器优先使用的稳定属性 */
  var SELECTOR_ATTRIBUTES = ['data-testid', 'data-test', 'data-qa', 'name', 'aria-label'];

  /** 原生标签到 ARIA 角色的映射 */
  var NATIVE_ROLES = {
    article: 'article',
    button: 'button',
    details: 'group',
    dialog: 'dialog',
    fieldset: 'group',
    form: 'form',
    img: 'img',
    li: 'listitem',
    main: 'main',
    meter: 'meter',
    nav: 'navigation',
    ol: 'list',
    option: 'option',
    output: 'status',
    progress: 'progressbar',
    summary: 'button',
    table: 'table',
    textarea: 'textbox',
    ul: 'list',
  };

  /** 可以用可见文本命名的角色 */
  var CONTENT_ROLES = {
    button: true,
    link: true,
    tab: true,
    option: true,
    menuitem: true,
    menuitemcheckbox: true,
    menuitemradio: true,
    radio: true,
    checkbox: true,
    switch: true,
    heading: true,
    treeitem: true,
  };

  /** 压缩空白 */
  function normalize(text) {
    return typeof text === 'string' ? text.replace(/\s+/g, ' ').trim() : '';
  }

  /** 读取元素语义角色 */
  function roleFor(element) {
    if (!element) {
      return undefined;
    }
    var explicit = normalize(element.getAttribute('role')).split(' ')[0];
    if (explicit) {
      return explicit;
    }
    var tag = element.localName;
    if (tag === 'input') {
      var type = (element.getAttribute('type') || '').toLowerCase();
      if (type === 'button' || type === 'image' || type === 'reset' || type === 'submit') {
        return 'button';
      }
      if (type === 'checkbox') {
        return 'checkbox';
      }
      if (type === 'radio') {
        return 'radio';
      }
      if (type === 'range') {
        return 'slider';
      }
      if (type === 'number') {
        return 'spinbutton';
      }
      if (type === 'search') {
        return element.getAttribute('list') !== null ? 'combobox' : 'searchbox';
      }
      if (
        type === 'color' ||
        type === 'date' ||
        type === 'datetime-local' ||
        type === 'file' ||
        type === 'hidden' ||
        type === 'month' ||
        type === 'password' ||
        type === 'time' ||
        type === 'week'
      ) {
        return undefined;
      }
      return element.getAttribute('list') !== null ? 'combobox' : 'textbox';
    }
    if (tag === 'a' || tag === 'area') {
      return element.getAttribute('href') !== null ? 'link' : undefined;
    }
    if (tag === 'select') {
      return element.getAttribute('multiple') !== null || Number(element.getAttribute('size')) > 1
        ? 'listbox'
        : 'combobox';
    }
    if (/^h[1-6]$/.test(tag)) {
      return 'heading';
    }
    return Object.prototype.hasOwnProperty.call(NATIVE_ROLES, tag) ? NATIVE_ROLES[tag] : undefined;
  }

  /** 解析 ARIA 引用、原生标签与可见文本 */
  function nameFor(element, root, text) {
    function label(node, referenced) {
      if (!referenced) {
        var ids = normalize(node.getAttribute('aria-labelledby'));
        if (ids) {
          var names = ids
            .split(' ')
            .map(function (id) {
              return root.getElementById(id);
            })
            .map(function (target) {
              return target ? label(target, true) : '';
            })
            .filter(Boolean)
            .join(' ');
          if (names) {
            return names;
          }
        }
      }
      var aria = normalize(node.getAttribute('aria-label'));
      if (aria) {
        return aria;
      }
      if (node.labels && node.labels.length) {
        var fromLabels = Array.prototype.map
          .call(node.labels, function (target) {
            return normalize(text(target, false));
          })
          .filter(Boolean)
          .join(' ');
        if (fromLabels) {
          return fromLabels;
        }
      }
      var tag = node.localName;
      var type = (node.getAttribute('type') || '').toLowerCase();
      if (tag === 'img' || tag === 'area' || (tag === 'input' && type === 'image')) {
        var alt = normalize(node.getAttribute('alt'));
        if (alt) {
          return alt;
        }
      }
      if (tag === 'input' && (type === 'button' || type === 'submit' || type === 'reset')) {
        var value = normalize(node.getAttribute('value'));
        if (value) {
          return value;
        }
        if (type === 'submit') {
          return '提交';
        }
        if (type === 'reset') {
          return '重置';
        }
      }
      var role = roleFor(node);
      if (referenced || (role && Object.prototype.hasOwnProperty.call(CONTENT_ROLES, role))) {
        var contents = normalize(text(node, referenced));
        if (contents) {
          return contents;
        }
      }
      return normalize(node.getAttribute('title')) || normalize(node.getAttribute('placeholder'));
    }
    return label(element, false) || undefined;
  }

  /** 生成稳定选择器 */
  function selectorFor(element, root, escape) {
    function unique(selector, target) {
      var matches = root.querySelectorAll(selector);
      return matches.length === 1 && matches[0] === target;
    }
    var tail = '';
    var fallback;
    for (var node = element; node; node = node.parentElement) {
      var selector;
      if (node.id) {
        var id = '#' + escape(node.id);
        if (unique(id, node)) {
          selector = id;
        }
      }
      var tag = escape(node.localName);
      if (!selector) {
        for (var index = 0; index < SELECTOR_ATTRIBUTES.length; index += 1) {
          var attr = SELECTOR_ATTRIBUTES[index];
          var value = node.getAttribute(attr);
          if (!value) {
            continue;
          }
          var byAttribute = tag + '[' + attr + '="' + escape(value) + '"]';
          if (unique(byAttribute, node)) {
            selector = byAttribute;
            break;
          }
        }
      }
      if (selector) {
        return selector + tail;
      }
      var position = 1;
      var repeated = false;
      for (var sibling = node.previousElementSibling; sibling; sibling = sibling.previousElementSibling) {
        position += 1;
        repeated = repeated || sibling.localName === node.localName;
      }
      for (var next = node.nextElementSibling; next && !repeated; next = next.nextElementSibling) {
        repeated = next.localName === node.localName;
      }
      var part = repeated ? tag + ':nth-child(' + position + ')' : tag;
      if (fallback === undefined && unique(part + tail, element)) {
        fallback = part + tail;
      }
      tail = ' > ' + part + tail;
    }
    return fallback;
  }

  return {
    normalize: normalize,
    roleFor: roleFor,
    nameFor: nameFor,
    selectorFor: selectorFor,
  };
});
