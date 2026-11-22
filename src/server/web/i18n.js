(function (global) {
  'use strict';

  /** 语言偏好存储键 */
  var STORAGE_KEY = 'yuna.headless.locale';
  /** 默认语言（源语言） */
  var DEFAULT_LOCALE = 'zh-CN';
  /** 支持的语言 */
  var LOCALES = ['zh-CN', 'en'];
  /** 当前语言 */
  var currentLocale = DEFAULT_LOCALE;
  /** 文本节点源文案缓存 */
  var textSources = new WeakMap();
  /** 属性源文案缓存 */
  var attrSources = new WeakMap();
  /** DOM 观察器 */
  var observer = null;

  /** 文案资源包 */
  var pack = global.YunaI18nMessages || { en: {}, fragments: [] };
  /** 英文字典 */
  var EN = pack.en || {};
  /** 动态文案片段：按源片段长度倒序，避免短片段抢先替换 */
  var FRAGMENTS = (pack.fragments || []).slice().sort(function (left, right) {
    return right[0].length - left[0].length;
  });
  /** 占位符匹配（数字与命名参数） */
  var PLACEHOLDER = /\{(\d+|[A-Za-z_]\w*)\}/g;
  /** 页面标题源文案 */
  var titleSource = null;

  /**
   * 判断语言是否受支持
   * @param value 语言标识
   * @returns 是否受支持
   */
  function isValidLocale(value) {
    return LOCALES.indexOf(value) >= 0;
  }

  /**
   * 读取初始语言偏好
   * 优先已保存设置，其次跟随浏览器语言，最后回退默认语言
   * @returns 语言标识
   */
  function readStoredLocale() {
    try {
      var stored = global.localStorage.getItem(STORAGE_KEY);
      if (isValidLocale(stored)) {
        return stored;
      }
    } catch (_error) {
      // 存储不可用时继续按浏览器语言判断
    }
    var browserLanguage =
      (global.navigator && global.navigator.language) || '';
    return /^en(-|$)/i.test(browserLanguage) ? 'en' : DEFAULT_LOCALE;
  }

  /**
   * 保存语言偏好
   * @param locale 语言标识
   */
  function storeLocale(locale) {
    try {
      global.localStorage.setItem(STORAGE_KEY, locale);
    } catch (_error) {
      return;
    }
  }

  /**
   * 翻译不含占位符的文案
   * @param value 源文案
   * @returns 目标语言文案
   */
  function translateLiteral(value) {
    if (Object.prototype.hasOwnProperty.call(EN, value)) {
      return EN[value];
    }
    var output = value;
    for (var index = 0; index < FRAGMENTS.length; index += 1) {
      var pair = FRAGMENTS[index];
      if (output.indexOf(pair[0]) >= 0) {
        output = output.split(pair[0]).join(pair[1]);
      }
    }
    return output;
  }

  /**
   * 翻译一段源文案，占位符保持原样
   * @param value 源文案
   * @returns 目标语言文案
   */
  function translateString(value) {
    if (typeof value !== 'string' || value === '') {
      return value;
    }
    if (currentLocale !== 'en') {
      return value;
    }
    if (Object.prototype.hasOwnProperty.call(EN, value)) {
      return EN[value];
    }
    if (value.indexOf('{') < 0) {
      return translateLiteral(value);
    }
    var tokens = [];
    var masked = value.replace(PLACEHOLDER, function (match) {
      tokens.push(match);
      return '\uE000' + (tokens.length - 1) + '\uE000';
    });
    return translateLiteral(masked).replace(
      /\uE000(\d+)\uE000/g,
      function (_match, index) {
        return tokens[Number(index)];
      },
    );
  }

  /**
   * 翻译文本值并保留首尾空白
   * @param value 文本值
   * @returns 翻译后的文本值
   */
  function translateTextValue(value) {
    var match = /^(\s*)([\s\S]*?)(\s*)$/.exec(value);
    if (!match || match[2] === '') {
      return value;
    }
    return match[1] + translateString(match[2]) + match[3];
  }

  /**
   * 替换占位参数
   * @param text 模板文案
   * @param params 参数对象或数组
   * @returns 替换后的文案
   */
  function interpolate(text, params) {
    if (!params) {
      return text;
    }
    if (Array.isArray(params)) {
      return text.replace(/\{(\d+)\}/g, function (match, index) {
        var value = params[Number(index)];
        return value === undefined ? match : String(value);
      });
    }
    return text.replace(/\{(\w+)\}/g, function (match, key) {
      var value = params[key];
      return value === undefined ? match : String(value);
    });
  }

  /**
   * 翻译并插值
   * @param source 源文案
   * @param params 参数
   * @returns 目标文案
   */
  function t(source, params) {
    return interpolate(translateString(source), params);
  }

  /**
   * 翻译文本节点
   * @param node 文本节点
   */
  function translateTextNode(node) {
    var parent = node.parentNode;
    var tag = parent ? parent.nodeName : '';
    if (
      tag === 'SCRIPT' ||
      tag === 'STYLE' ||
      tag === 'NOSCRIPT' ||
      tag === 'TEXTAREA' ||
      tag === 'CODE' ||
      tag === 'PRE'
    ) {
      return;
    }
    var record = textSources.get(node);
    if (!record) {
      record = { source: node.nodeValue, rendered: null };
      textSources.set(node, record);
    } else if (
      node.nodeValue !== record.rendered &&
      node.nodeValue !== record.source
    ) {
      record.source = node.nodeValue;
    }
    var next = translateTextValue(record.source);
    record.rendered = next;
    if (node.nodeValue !== next) {
      node.nodeValue = next;
    }
  }

  /**
   * 翻译元素属性
   * @param element 元素
   */
  function translateAttributes(element) {
    var tag = element.nodeName;
    if (
      tag === 'SCRIPT' ||
      tag === 'STYLE' ||
      tag === 'NOSCRIPT' ||
      tag === 'TEXTAREA'
    ) {
      return;
    }
    var names = ['aria-label', 'placeholder', 'title', 'alt'];
    var cache = attrSources.get(element);
    if (!cache) {
      cache = {};
      attrSources.set(element, cache);
    }
    for (var index = 0; index < names.length; index += 1) {
      var name = names[index];
      if (!element.hasAttribute(name)) {
        continue;
      }
      var current = element.getAttribute(name);
      var record = cache[name];
      if (!record) {
        record = { source: current, rendered: null };
        cache[name] = record;
      } else if (current !== record.rendered && current !== record.source) {
        record.source = current;
      }
      var next = translateString(record.source);
      record.rendered = next;
      if (current !== next) {
        element.setAttribute(name, next);
      }
    }
  }

  /**
   * 翻译子树中的文本与属性
   * @param root 根节点
   */
  function translateDom(root) {
    if (!root) {
      return;
    }
    if (root.nodeType === 3) {
      translateTextNode(root);
      return;
    }
    if (root.nodeType !== 1 && root.nodeType !== 9) {
      return;
    }
    if (root.nodeType === 1) {
      translateAttributes(root);
    }
    var walker = document.createTreeWalker(root, 5, null);
    var node = walker.nextNode();
    while (node) {
      if (node.nodeType === 1) {
        translateAttributes(node);
      } else if (node.nodeType === 3) {
        translateTextNode(node);
      }
      node = walker.nextNode();
    }
  }

  /**
   * 翻译页面标题并保留源文案
   */
  function translateTitle() {
    if (titleSource === null) {
      titleSource = document.title;
    }
    var next = translateString(titleSource);
    if (document.title !== next) {
      document.title = next;
    }
  }

  /**
   * 观察新增节点、文本与属性变化并翻译
   */
  function observe() {
    if (observer || typeof global.MutationObserver !== 'function') {
      return;
    }
    observer = new global.MutationObserver(function (mutations) {
      for (var index = 0; index < mutations.length; index += 1) {
        var mutation = mutations[index];
        if (mutation.type === 'characterData') {
          translateTextNode(mutation.target);
          continue;
        }
        if (mutation.type === 'attributes') {
          translateAttributes(mutation.target);
          continue;
        }
        var added = mutation.addedNodes;
        for (var child = 0; child < added.length; child += 1) {
          translateDom(added[child]);
        }
      }
    });
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-label', 'placeholder', 'title', 'alt'],
    });
  }

  /**
   * 读取语言下拉框集合
   * @returns 下拉框列表
   */
  function localeSelects() {
    var nodes = document.querySelectorAll('[data-locale-select]');
    if (nodes.length > 0) {
      return Array.prototype.slice.call(nodes);
    }
    var fallback = document.getElementById('locale-select');
    return fallback ? [fallback] : [];
  }

  /**
   * 应用语言
   * @param locale 语言标识
   * @returns 生效语言
   */
  function applyLocale(locale) {
    currentLocale = isValidLocale(locale) ? locale : DEFAULT_LOCALE;
    document.documentElement.lang = currentLocale;
    document.documentElement.setAttribute('data-locale', currentLocale);
    translateDom(document.body);
    translateTitle();
    localeSelects().forEach(function (select) {
      if (select.value !== currentLocale) {
        select.value = currentLocale;
      }
    });
    try {
      global.dispatchEvent(
        new global.CustomEvent('yuna:locale-changed', {
          detail: { locale: currentLocale },
        }),
      );
    } catch (_error) {
      return currentLocale;
    }
    return currentLocale;
  }

  /**
   * 设置并持久化语言
   * @param locale 语言标识
   * @returns 生效语言
   */
  function setLocale(locale) {
    storeLocale(locale);
    return applyLocale(locale);
  }

  /**
   * 读取当前语言
   * @returns 语言标识
   */
  function getLocale() {
    return currentLocale;
  }

  /**
   * 读取受支持语言列表
   * @returns 语言列表
   */
  function getLocales() {
    return LOCALES.slice();
  }

  /**
   * 初始化语言控制
   */
  function init() {
    var selects = localeSelects();
    applyLocale(readStoredLocale());
    selects.forEach(function (select) {
      select.addEventListener('change', function () {
        setLocale(
          isValidLocale(select.value) ? select.value : DEFAULT_LOCALE,
        );
      });
    });
    observe();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.YunaI18n = {
    t: t,
    init: init,
    apply: applyLocale,
    setLocale: setLocale,
    getLocale: getLocale,
    getLocales: getLocales,
    translate: translateString,
    translateDom: translateDom,
    defaultLocale: DEFAULT_LOCALE,
  };
})(window);
