import type { CapturedElement } from '../types';

// info 元素选择脚本消息类型
export interface ElementSelectionScriptMessage {
  // info 操作类型
  type: 'add' | 'cancel';
  // info 捕获元素数据
  element?: CapturedElement;
}

// info 元素选择脚本消息前缀（通过 console.log 跨进程通信）
export const ElementSelectionMessagePrefix = '__YUAN_ELEMENT_SELECTION__:';

// info 创建可注入 WebView 的元素选择脚本
export function createElementSelectionScript(): string {
  return `
(() => {
  const rootId = '__yuan_element_selector__';
  const previous = window.__yuanElementSelectorCleanup;

  if (typeof previous === 'function') {
    previous();
  }

  const styleText = ` + JSON.stringify(`
    :host { all: initial; }
    .overlay {
      position: fixed;
      pointer-events: none;
      z-index: 2147483646;
      transition: opacity 50ms ease;
      box-sizing: border-box;
    }
    .box {
      position: absolute;
      pointer-events: none;
      box-sizing: border-box;
    }
    .margin-box {
      background: rgba(255, 165, 0, 0.16);
      border: 1px dashed rgba(255, 165, 0, 0.6);
    }
    .padding-box {
      background: rgba(128, 0, 128, 0.16);
      border: 1px solid rgba(128, 0, 128, 0.45);
    }
    .content-box {
      background: rgba(24, 144, 255, 0.12);
      border: 1px solid rgba(24, 144, 255, 0.85);
      box-shadow: inset 0 0 0 1px rgba(255, 255, 255, 0.22);
    }
    .corner {
      position: absolute;
      width: 4px;
      height: 4px;
      background: rgba(24, 144, 255, 0.95);
    }
    .corner.tl { top: -2px; left: -2px; }
    .corner.tr { top: -2px; right: -2px; }
    .corner.bl { bottom: -2px; left: -2px; }
    .corner.br { bottom: -2px; right: -2px; }
    .tooltip {
      position: fixed;
      pointer-events: none;
      z-index: 2147483647;
      padding: 6px 8px;
      border-radius: 6px;
      background: #1e1e1e;
      color: #f0f3f8;
      font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.28);
      max-width: 360px;
      white-space: nowrap;
    }
    .toolbar {
      position: fixed;
      left: 16px;
      bottom: 16px;
      z-index: 2147483647;
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-width: min(520px, calc(100vw - 32px));
      padding: 10px;
      border-radius: 8px;
      background: rgba(30, 30, 30, 0.92);
      color: #f0f3f8;
      font: 12px/1.45 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.32);
      backdrop-filter: blur(10px);
      transform: translateY(10px);
      opacity: 0;
      animation: yuanSelectorIn 200ms cubic-bezier(0.16, 1, 0.3, 1) forwards;
    }
    .selector {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: rgba(255, 255, 255, 0.82);
    }
    .actions {
      display: flex;
      gap: 8px;
    }
    .button {
      border: none;
      border-radius: 6px;
      padding: 5px 10px;
      font: 12px/1.45 system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      cursor: pointer;
    }
    .add { background: #52c41a; color: #ffffff; }
    .cancel { background: rgba(255, 255, 255, 0.12); color: rgba(255, 255, 255, 0.78); }
    @keyframes yuanSelectorIn {
      to { transform: translateY(0); opacity: 1; }
    }
  `) + `;

  const root = document.createElement('div');
  root.id = rootId;
  document.documentElement.appendChild(root);
  const shadow = root.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = styleText;
  shadow.appendChild(style);

  const overlay = document.createElement('div');
  overlay.className = 'overlay';

  const marginBox = document.createElement('div');
  marginBox.className = 'box margin-box';
  const paddingBox = document.createElement('div');
  paddingBox.className = 'box padding-box';
  const contentBox = document.createElement('div');
  contentBox.className = 'box content-box';

  ['tl', 'tr', 'bl', 'br'].forEach((name) => {
    const corner = document.createElement('span');
    corner.className = 'corner ' + name;
    contentBox.appendChild(corner);
  });

  overlay.append(marginBox, paddingBox, contentBox);
  shadow.appendChild(overlay);

  const tooltip = document.createElement('div');
  tooltip.className = 'tooltip';
  shadow.appendChild(tooltip);

  let currentElement = null;
  let lastMouseX = 0;
  let lastMouseY = 0;
  let toolbar = null;
  let frameId = 0;
  let isCleaned = false;
  const originalCursor = document.documentElement.style.cursor;

  const escapeSelectorValue = (value) => {
    if (window.CSS && typeof window.CSS.escape === 'function') {
      return window.CSS.escape(value);
    }

    const text = String(value);

    return Array.from(text)
      .map((char, index) => {
        const code = char.charCodeAt(0);
        const isControl = (code >= 1 && code <= 31) || code === 127;
        const isLeadingDigit = index === 0 && /[0-9]/.test(char);
        const isHyphenDigit = index === 1 && text.charAt(0) === '-' && /[0-9]/.test(char);

        if (code === 0) {
          return '�';
        }

        if (isControl || isLeadingDigit || isHyphenDigit) {
          return '\\\\' + code.toString(16) + ' ';
        }

        if (index === 0 && char === '-' && text.length === 1) {
          return '\\\\-';
        }

        if (/[a-zA-Z0-9_-]/.test(char) || code >= 128) {
          return char;
        }

        return '\\\\' + char;
      })
      .join('');
  };

  const truncate = (value, maxLength) => {
    const text = String(value || '');
    return text.length > maxLength ? text.slice(0, maxLength) : text;
  };

  const sensitiveNamePattern = /(password|passwd|pwd|token|secret|api[-_]?key|authorization|auth|credential|session[-_]?id|session|cookie|jwt|bearer)/i;

  const sanitizeSensitiveText = (value) => {
    return String(value || '')
      .replace(/(authorization\\s*[:=]\\s*bearer\\s+)([^\\s"'<>]+)/gi, '$1[已脱敏]')
      .replace(/(bearer\\s+)([^\\s"'<>]+)/gi, '$1[已脱敏]')
      .replace(/(authorization|token|api[-_]?key|secret|password|passwd|pwd|jwt|session[-_]?id|session|cookie)(\\s*[:=]\\s*)([^\\s"'<>]+)/gi, '$1$2[已脱敏]')
      .replace(/([A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,})/g, '[已脱敏]')
      .replace(/([A-Za-z0-9+/]{32,}={0,2})/g, '[已脱敏]');
  };

  const sanitizeElementClone = (element) => {
    const clone = element.cloneNode(true);
    const nodes = [clone, ...Array.from(clone.querySelectorAll('*'))];

    nodes.forEach((node) => {
      const isFormControl = node instanceof HTMLInputElement
        || node instanceof HTMLTextAreaElement
        || node instanceof HTMLSelectElement
        || node instanceof HTMLOptionElement;

      Array.from(node.attributes || []).forEach((attr) => {
        const attrName = attr.name.toLowerCase();
        const attrValue = attr.value || '';
        const isSensitiveAttr = isFormControl || sensitiveNamePattern.test(attrName) || sensitiveNamePattern.test(attrValue);

        if (attrName === 'value' || isSensitiveAttr) {
          node.setAttribute(attr.name, '[已脱敏]');
          return;
        }

        if (attrName === 'src' || attrName === 'href' || attrName === 'style') {
          node.setAttribute(attr.name, sanitizeSensitiveText(attrValue));
        }
      });

      if (isFormControl) {
        node.textContent = '[已脱敏]';
      }
    });

    clone.querySelectorAll('script, style').forEach((node) => node.remove());
    return clone;
  };

  const cleanHtml = (element) => {
    return truncate(
      sanitizeSensitiveText(sanitizeElementClone(element).outerHTML)
        .replace(/<script[\\s\\S]*?<\\/script>/gi, '')
        .replace(/<style[\\s\\S]*?<\\/style>/gi, '')
        .replace(/<!--[\\s\\S]*?-->/g, ''),
      8000,
    );
  };

  const isUniqueSelector = (selector) => {
    try {
      return document.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  };

  const getStableAttributeSelector = (element) => {
    // info P3: 优先级排序 - data-testid > data-test > data-cy > aria-label > name > role
    const attributeNames = ['data-testid', 'data-test', 'data-cy', 'aria-label', 'name', 'role'];

    for (const name of attributeNames) {
      const value = element.getAttribute(name);
      if (value && !sensitiveNamePattern.test(name) && !sensitiveNamePattern.test(value)) {
        return '[' + name + '="' + escapeSelectorValue(value) + '"]';
      }
    }

    return '';
  };

  // info P3: 判断 id 是否为动态生成（含随机数字、哈希等特征）
  const isDynamicId = (id) => {
    if (!id || id.length === 0) {
      return true;
    }
    // info 常见动态 id 模式：包含随机数字串、UUID、哈希值
    if (/:r[a-z0-9]+:/.test(id)) return true;
    if (/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/i.test(id)) return true;
    // info 使用字符类替代 \\w 和 \\d 避免 ESLint no-useless-escape 误报
    if (/^:[a-zA-Z0-9_]+$/.test(id)) return true;
    // info 连续 10 位以上数字才判定为动态 id（哈希/时间戳特征）
    // info 6 位会误判业务 id（如 product123456、order202401、user100000）
    if (/[0-9]{10,}/.test(id)) return true;
    return false;
  };

  const getStableClasses = (element) => {
    return Array.from(element.classList || [])
      .filter((name) => !sensitiveNamePattern.test(name))
      .filter((name) => !/^(active|selected|hover|focus|open|show|hide|disabled)$/i.test(name))
      .filter((name) => !/(^|[-_])(css|sc|emotion|chakra|mui|ant|hash)[-_]?[a-z0-9]{4,}/i.test(name))
      .slice(0, 3)
      .map((name) => '.' + escapeSelectorValue(name))
      .join('');
  };

  const getSimpleSelector = (element) => {
    const tag = element.tagName.toLowerCase();
    // info P3: 过滤动态 id，仅使用稳定的 id 作为选择器
    const idSelector = element.id && !sensitiveNamePattern.test(element.id) && !isDynamicId(element.id) ? '#' + escapeSelectorValue(element.id) : '';
    if (idSelector && isUniqueSelector(idSelector)) {
      return idSelector;
    }

    const attributeSelector = getStableAttributeSelector(element);
    if (attributeSelector && isUniqueSelector(tag + attributeSelector)) {
      return tag + attributeSelector;
    }

    return tag + getStableClasses(element);
  };

  const getSelectorPath = (element) => {
    const parts = [];
    let node = element;

    while (node && node.nodeType === Node.ELEMENT_NODE && node !== document.documentElement) {
      let selector = getSimpleSelector(node);
      const directSelector = selector.startsWith('#') ? selector : parts.length === 0 ? selector : selector + ' > ' + parts.join(' > ');

      if (isUniqueSelector(directSelector)) {
        parts.unshift(selector);
        break;
      }

      if (!selector.startsWith('#') && node.parentElement) {
        const siblings = Array.from(node.parentElement.children).filter((item) => item.tagName === node.tagName);
        if (siblings.length > 1) {
          selector += ':nth-of-type(' + (siblings.indexOf(node) + 1) + ')';
        }
      }

      parts.unshift(selector);
      if (selector.startsWith('#') || parts.length >= 6) {
        break;
      }
      node = node.parentElement;
    }

    return parts.join(' > ');
  };

  const toPixelNumber = (value) => {
    const parsed = Number.parseFloat(value || '0');
    return Number.isFinite(parsed) ? parsed : 0;
  };

  const getComputedStyleData = (element) => {
    const style = window.getComputedStyle(element);
    // info 基础样式属性
    const keys = [
      'display', 'position', 'width', 'height', 'margin', 'padding', 'color', 'fontSize',
      'textAlign', 'flex', 'grid', 'overflow', 'zIndex', 'border', 'background',
    ];
    // info P2: flex/grid 布局属性
    const layoutKeys = [
      'flex-direction', 'flex-wrap', 'justify-content', 'align-items',
      'grid-template-columns', 'gap', 'position', 'overflow-x', 'overflow-y',
      'transform', 'opacity', 'visibility', 'box-sizing',
    ];
    const allKeys = keys.concat(layoutKeys);
    return allKeys.reduce((acc, key) => {
      acc[key] = sanitizeSensitiveText(style.getPropertyValue(key));
      return acc;
    }, {});
  };

  const getSafeAttribute = (element, name) => {
    const value = element.getAttribute(name);
    if (!value || sensitiveNamePattern.test(name) || sensitiveNamePattern.test(value)) {
      return '';
    }

    return truncate(sanitizeSensitiveText(value), 240);
  };

  const getSafeText = (value, maxLength) => {
    return truncate(sanitizeSensitiveText(value || ''), maxLength);
  };

  const isSensitiveFormControl = (element) => {
    return element instanceof HTMLInputElement
      || element instanceof HTMLTextAreaElement
      || element instanceof HTMLSelectElement
      || element instanceof HTMLOptionElement;
  };

  const getElementSafeText = (element, maxLength) => {
    if (isSensitiveFormControl(element)) {
      return '[敏感字段已脱敏]';
    }

    const clone = sanitizeElementClone(element);
    return getSafeText(clone.innerText || clone.textContent || '', maxLength);
  };

  const getElementRole = (element) => {
    const explicitRole = getSafeAttribute(element, 'role');
    if (explicitRole) {
      return explicitRole;
    }

    const tag = element.tagName.toLowerCase();
    if (tag === 'a' && element.getAttribute('href')) return 'link';
    if (tag === 'button') return 'button';
    if (tag === 'textarea') return 'textbox';
    if (tag === 'select') return 'combobox';
    if (tag === 'img') return 'img';
    if (tag === 'option') return 'option';
    if (tag === 'form') return 'form';
    if (/^h[1-6]$/.test(tag)) return 'heading';

    if (element instanceof HTMLInputElement) {
      if (['button', 'submit', 'reset'].includes(element.type)) return 'button';
      if (element.type === 'checkbox') return 'checkbox';
      if (element.type === 'radio') return 'radio';
      if (element.type === 'range') return 'slider';
      return 'textbox';
    }

    return tag;
  };

  const getLabelText = (element) => {
    const id = element.getAttribute('id');
    if (id && !sensitiveNamePattern.test(id)) {
      const label = document.querySelector('label[for="' + escapeSelectorValue(id) + '"]');
      if (label) {
        return getElementSafeText(label, 240);
      }
    }

    const closestLabel = element.closest('label');
    return closestLabel ? getElementSafeText(closestLabel, 240) : '';
  };

  const getTextByIds = (ids) => {
    return ids
      .split(/\\s+/)
      .map((id) => {
        if (!id || sensitiveNamePattern.test(id)) {
          return '';
        }

        const node = document.getElementById(id);
        return node ? getElementSafeText(node, 240) : '';
      })
      .filter(Boolean)
      .join(' ');
  };

  const getAccessibleName = (element) => {
    const ariaLabel = getSafeAttribute(element, 'aria-label');
    if (ariaLabel) return ariaLabel;

    const labelledBy = getSafeAttribute(element, 'aria-labelledby');
    if (labelledBy) {
      const labelledText = getTextByIds(labelledBy);
      if (labelledText) return truncate(labelledText, 240);
    }

    const labelText = getLabelText(element);
    if (labelText) return labelText;

    const alt = getSafeAttribute(element, 'alt');
    if (alt) return alt;

    const title = getSafeAttribute(element, 'title');
    if (title) return title;

    const placeholder = getSafeAttribute(element, 'placeholder');
    if (placeholder) return placeholder;

    return getElementSafeText(element, 240);
  };

  const isElementVisible = (element) => {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    return rect.width > 0 && rect.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
  };

  const isInteractiveElement = (element) => {
    const tag = element.tagName.toLowerCase();
    const role = getElementRole(element);
    return ['button', 'link', 'textbox', 'checkbox', 'radio', 'combobox', 'menuitem', 'tab', 'option', 'slider'].includes(role)
      || ['button', 'a', 'input', 'textarea', 'select', 'option'].includes(tag)
      || element.hasAttribute('onclick');
  };

  const isFocusableElement = (element) => {
    const tabIndex = element.getAttribute('tabindex');
    return isInteractiveElement(element) || (tabIndex !== null && tabIndex !== '-1');
  };

  const getElementStates = (element) => {
    return {
      interactive: isInteractiveElement(element),
      focusable: isFocusableElement(element),
      disabled: element.hasAttribute('disabled') || element.getAttribute('aria-disabled') === 'true',
      checked: element instanceof HTMLInputElement ? element.checked : element.getAttribute('aria-checked') === 'true',
      selected: element instanceof HTMLOptionElement ? element.selected : element.getAttribute('aria-selected') === 'true',
      expanded: element.hasAttribute('aria-expanded') ? element.getAttribute('aria-expanded') === 'true' : undefined,
      pressed: element.hasAttribute('aria-pressed') ? element.getAttribute('aria-pressed') === 'true' : undefined,
      required: element.hasAttribute('required') || element.getAttribute('aria-required') === 'true',
      invalid: element.getAttribute('aria-invalid') === 'true',
      visible: isElementVisible(element),
    };
  };

  const getRelationSummary = (element) => {
    return {
      tagName: element.tagName.toLowerCase(),
      role: getElementRole(element),
      name: getAccessibleName(element),
      textPreview: getElementSafeText(element, 180),
    };
  };

  const getElementRelations = (element) => {
    const previousSibling = element.previousElementSibling ? getRelationSummary(element.previousElementSibling) : undefined;
    const nextSibling = element.nextElementSibling ? getRelationSummary(element.nextElementSibling) : undefined;

    return {
      parent: element.parentElement && element.parentElement !== document.body ? getRelationSummary(element.parentElement) : undefined,
      previousSibling,
      nextSibling,
      children: Array.from(element.children || [])
        .filter((child) => isElementVisible(child))
        .slice(0, 5)
        .map((child) => getRelationSummary(child)),
    };
  };

  const getDomSummary = (element, depth = 0) => {
    const tag = element.tagName.toLowerCase();
    const role = getElementRole(element);
    const name = getAccessibleName(element);
    const text = getElementSafeText(element, 120);
    const line = '<' + tag + ' role="' + role + '"' + (name ? ' name="' + name + '"' : '') + (text ? '> ' + text : '>');

    if (depth >= 1) {
      return line;
    }

    const childLines = Array.from(element.children || [])
      .filter((child) => isElementVisible(child))
      .slice(0, 4)
      .map((child) => '  ' + getDomSummary(child, depth + 1));

    return [line, ...childLines].join('\\n');
  };

  const getElementSemanticContext = (element) => {
    return {
      role: getElementRole(element),
      accessibleName: getAccessibleName(element),
      attributes: {
        ariaLabel: getSafeAttribute(element, 'aria-label') || undefined,
        labelText: getLabelText(element) || undefined,
        placeholder: getSafeAttribute(element, 'placeholder') || undefined,
        title: getSafeAttribute(element, 'title') || undefined,
        alt: getSafeAttribute(element, 'alt') || undefined,
        name: getSafeAttribute(element, 'name') || undefined,
        type: getSafeAttribute(element, 'type') || undefined,
      },
      states: getElementStates(element),
      relations: getElementRelations(element),
      domSummary: truncate(getDomSummary(element), 2000),
    };
  };

  const getPageHeadings = () => {
    return Array.from(document.querySelectorAll('h1, h2, h3'))
      .filter((heading) => isElementVisible(heading))
      .slice(0, 8)
      .map((heading) => ({
        level: Number.parseInt(heading.tagName.slice(1), 10),
        text: getElementSafeText(heading, 160),
      }))
      .filter((heading) => heading.text);
  };

  const getSectionHeading = (element) => {
    const container = element.closest('section, article, main, nav, form, aside, header, footer, [role="region"], [role="form"], [class*="card"], [class*="section"]');
    if (!container) {
      return '';
    }

    const heading = container.querySelector('h1, h2, h3, h4, h5, h6, legend, [role="heading"]');
    return heading ? getElementSafeText(heading, 180) : getAccessibleName(container);
  };

  const getNearbyText = (element) => {
    const sources = [
      element.parentElement,
      element.previousElementSibling,
      element.nextElementSibling,
    ];

    return truncate(
      sources
        .map((node) => (node ? getElementSafeText(node, 240) : ''))
        .filter(Boolean)
        .join(' | '),
      600,
    );
  };

  const getPageContext = (element) => {
    const description = document.querySelector('meta[name="description"], meta[property="og:description"]');

    return {
      title: getSafeText(document.title || '', 240),
      url: truncate(sanitizeSensitiveText(window.location.href || ''), 1000),
      description: description ? getSafeAttribute(description, 'content') || undefined : undefined,
      headings: getPageHeadings(),
      sectionHeading: getSectionHeading(element) || undefined,
      nearbyText: getNearbyText(element) || undefined,
    };
  };

  const createIntent = (category, label, confidence, reason) => ({
    category,
    label,
    confidence,
    reason,
  });

  const classifyElementIntent = (element, semantic) => {
    const role = semantic.role;
    const tag = element.tagName.toLowerCase();
    const type = semantic.attributes.type || '';
    const nameText = [semantic.accessibleName, semantic.relations.parent?.textPreview || '', semantic.relations.nextSibling?.textPreview || ''].join(' ').toLowerCase();

    // info P2: 组合角色判断 - 表单内的按钮视为提交按钮
    const isInForm = element.closest('form') !== null;
    // info P2: 上下文依赖 - 导航栏链接 vs 正文链接
    const isInNav = element.closest('nav, [role="navigation"]') !== null;
    // info P2: data-* 属性判断
    const hasDataAction = element.hasAttribute('data-action') || element.hasAttribute('data-toggle') || element.hasAttribute('data-dismiss');

    if (role === 'link' || tag === 'nav') {
      // info P2: 区分导航链接和正文链接
      if (isInNav) {
        return createIntent('navigation', '导航链接', 0.92, '元素位于导航区域内，用于页面内跳转或导航');
      }
      return createIntent('navigation', '导航或跳转元素', 0.9, '元素角色或标签表明它用于页面跳转或导航');
    }

    if (['checkbox', 'radio'].includes(role) || ['checkbox', 'radio'].includes(type)) {
      return createIntent('toggle-control', '开关或单选控件', 0.88, '元素用于切换布尔状态或选项状态');
    }

    if (['textbox', 'slider'].includes(role) || ['input', 'textarea'].includes(tag)) {
      return createIntent('form-field', '表单输入字段', 0.9, '元素可接收用户输入或表单值');
    }

    if (role === 'combobox' || role === 'option' || tag === 'select' || tag === 'option') {
      return createIntent('selection-control', '选择控件', 0.88, '元素用于从候选项中选择值');
    }

    if (role === 'button') {
      // info P2: 组合角色判断 - 表单内按钮为提交按钮
      if (isInForm && (type === 'submit' || !type)) {
        return createIntent('action-button', '表单提交按钮', 0.92, '按钮位于表单内，用于提交表单数据');
      }
      // info P2: data-* 属性判断
      if (hasDataAction) {
        return createIntent('action-button', '交互操作按钮', 0.9, '按钮携带 data-action 属性，用于触发特定交互');
      }
      const label = /search|查询|搜索/.test(nameText) ? '搜索或提交按钮' : '操作按钮';
      return createIntent('action-button', label, 0.86, '元素角色表明它会触发一个页面动作');
    }

    if (role === 'img' || ['img', 'video', 'audio', 'picture'].includes(tag)) {
      return createIntent('media', '媒体内容', 0.84, '元素用于展示图片、视频或其他媒体内容');
    }

    if (/error|错误|warning|警告|alert|提示|失败/.test(nameText) || role === 'alert') {
      return createIntent('feedback-message', '反馈或错误提示', 0.82, '元素文本或角色表明它在反馈状态信息');
    }

    if (getElementSafeText(element, 80) || ['heading', 'paragraph'].includes(role) || ['p', 'span', 'div', 'section', 'article'].includes(tag)) {
      return createIntent('content', '页面内容', 0.68, '元素主要承载可阅读内容');
    }

    return createIntent('unknown', '未识别元素', 0.4, '缺少足够语义线索判断元素用途');
  };

  const createAction = (action, label, reason, requiresInput) => ({
    action,
    label,
    reason,
    requiresInput: requiresInput || undefined,
  });

  const getPossibleActions = (semantic, intent) => {
    const safeActions = [
      createAction('scrollIntoView', '滚动到该元素', '可帮助用户定位页面中的该元素'),
      createAction('explain', '解释该元素', '可根据语义和页面上下文说明元素用途'),
    ];

    if (!semantic.states.visible || semantic.states.disabled) {
      return safeActions;
    }

    if (intent.category === 'form-field') {
      return [
        createAction('type', '输入文本', '该元素是可输入字段', true),
        createAction('fill', '填写字段', '可作为表单字段填写目标', true),
        createAction('press', '发送键盘按键', '输入字段可响应键盘操作', true),
        ...safeActions,
      ];
    }

    if (intent.category === 'selection-control') {
      return [
        createAction('select', '选择选项', '该元素用于选择候选项', true),
        createAction('click', '打开或选择', '选择控件通常可点击展开或选择'),
        ...safeActions,
      ];
    }

    if (['action-button', 'navigation', 'toggle-control'].includes(intent.category)) {
      return [
        createAction('click', '点击该元素', '该元素可触发动作、跳转或切换状态'),
        createAction('hover', '悬停查看状态', '悬停可能展示提示或菜单'),
        createAction('press', '使用键盘激活', '可交互元素通常支持 Enter 或 Space 激活'),
        ...safeActions,
      ];
    }

    if (intent.category === 'content' || intent.category === 'feedback-message') {
      return [
        createAction('summarize', '总结内容', '该元素主要包含可阅读文本'),
        createAction('copyText', '复制文本', '该元素包含可引用文本'),
        ...safeActions,
      ];
    }

    if (intent.category === 'media') {
      return [
        createAction('explain', '解释媒体内容', '可结合替代文本和上下文说明媒体用途'),
        ...safeActions,
      ];
    }

    return safeActions;
  };

  const isPickableElement = (target) => {
    if (!(target instanceof Element)) {
      return false;
    }

    if (target === root || root.contains(target)) {
      return false;
    }

    if (target === document.documentElement || target === document.body) {
      return false;
    }

    if (['SCRIPT', 'STYLE', 'LINK', 'META', 'TITLE', 'HEAD', 'NOSCRIPT', 'TEMPLATE', 'DEFS'].includes(target.tagName)) {
      return false;
    }

    const rect = target.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  };

  const getPickableEventTarget = (event) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : [];

    for (const item of path) {
      if (item === document || item === window) {
        break;
      }

      if (isPickableElement(item)) {
        return item;
      }
    }

    return isPickableElement(event.target) ? event.target : null;
  };

  const extractElementData = (element) => {
    const rect = element.getBoundingClientRect();
    const isSensitiveField = element instanceof HTMLInputElement
      || element instanceof HTMLTextAreaElement
      || element instanceof HTMLSelectElement
      || element instanceof HTMLOptionElement;
    const textContent = isSensitiveField ? '[敏感字段已脱敏]' : sanitizeSensitiveText(element.innerText || element.textContent || '');
    const semantic = getElementSemanticContext(element);
    const elementIntent = classifyElementIntent(element, semantic);

    return {
      selector: getSelectorPath(element),
      tagName: element.tagName.toLowerCase(),
      outerHTML: cleanHtml(element),
      innerText: truncate(textContent, 2000),
      computedStyles: getComputedStyleData(element),
      classList: Array.from(element.classList || []).filter((name) => !sensitiveNamePattern.test(name)),
      semantic,
      pageContext: getPageContext(element),
      elementIntent,
      possibleActions: getPossibleActions(semantic, elementIntent),
      boundingRect: {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        // info P2: 文档坐标（视口坐标 + 滚动偏移）
        docX: Math.round(rect.left + window.scrollX),
        docY: Math.round(rect.top + window.scrollY),
      },
    };
  };

  const setBoxRect = (box, left, top, width, height) => {
    box.style.left = left + 'px';
    box.style.top = top + 'px';
    box.style.width = Math.max(0, width) + 'px';
    box.style.height = Math.max(0, height) + 'px';
  };

  const updateOverlay = (element, mouseX, mouseY) => {
    const rect = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const marginTop = toPixelNumber(style.marginTop);
    const marginRight = toPixelNumber(style.marginRight);
    const marginBottom = toPixelNumber(style.marginBottom);
    const marginLeft = toPixelNumber(style.marginLeft);
    const paddingTop = toPixelNumber(style.paddingTop);
    const paddingRight = toPixelNumber(style.paddingRight);
    const paddingBottom = toPixelNumber(style.paddingBottom);
    const paddingLeft = toPixelNumber(style.paddingLeft);

    overlay.style.display = 'block';
    overlay.style.left = rect.left - marginLeft + 'px';
    overlay.style.top = rect.top - marginTop + 'px';
    overlay.style.width = rect.width + marginLeft + marginRight + 'px';
    overlay.style.height = rect.height + marginTop + marginBottom + 'px';

    setBoxRect(marginBox, 0, 0, rect.width + marginLeft + marginRight, rect.height + marginTop + marginBottom);
    setBoxRect(paddingBox, marginLeft, marginTop, rect.width, rect.height);
    setBoxRect(
      contentBox,
      marginLeft + paddingLeft,
      marginTop + paddingTop,
      rect.width - paddingLeft - paddingRight,
      rect.height - paddingTop - paddingBottom,
    );

    const classNames = Array.from(element.classList || []);
    const classPreview = classNames.slice(0, 3).map((name) => '.' + name).join(' ');
    const extra = classNames.length > 3 ? ' +' + (classNames.length - 3) : '';
    tooltip.textContent = getSimpleSelector(element) + '  ' + Math.round(rect.width) + ' × ' + Math.round(rect.height) + (classPreview ? '  ' + classPreview + extra : '');

    tooltip.style.display = 'block';
    const tooltipRect = tooltip.getBoundingClientRect();
    const x = Math.min(Math.max(8, mouseX + 10), window.innerWidth - tooltipRect.width - 8);
    const y = mouseY + tooltipRect.height + 20 > window.innerHeight ? mouseY - tooltipRect.height - 10 : mouseY + 10;
    tooltip.style.left = x + 'px';
    tooltip.style.top = Math.max(8, y) + 'px';
  };

  const hideHover = () => {
    overlay.style.display = 'none';
    tooltip.style.display = 'none';
  };

  const postMessage = (payload) => {
    // info 使用 console.log 通过 webview console-message 事件跨进程通信
    console.log('${ElementSelectionMessagePrefix}' + JSON.stringify(payload));
  };

  const cleanup = () => {
    if (isCleaned) {
      return;
    }

    isCleaned = true;
    window.cancelAnimationFrame(frameId);
    document.removeEventListener('mousemove', handleMouseMove, true);
    document.removeEventListener('click', handleClick, true);
    document.removeEventListener('keydown', handleKeyDown, true);
    window.removeEventListener('scroll', handleViewportChange, true);
    window.removeEventListener('resize', handleViewportChange, true);
    document.documentElement.style.cursor = originalCursor;
    root.remove();
    window.__yuanElementSelectorCleanup = undefined;
  };

  const handleAdd = (element) => {
    postMessage({ type: 'add', element });
    cleanup();
  };

  const handleCancel = () => {
    postMessage({ type: 'cancel' });
    cleanup();
  };

  const showToolbar = (element) => {
    hideHover();
    if (toolbar) {
      toolbar.remove();
    }

    toolbar = document.createElement('div');
    toolbar.className = 'toolbar';

    const selector = document.createElement('div');
    selector.className = 'selector';
    selector.textContent = element.selector;

    const actions = document.createElement('div');
    actions.className = 'actions';

    const addButton = document.createElement('button');
    addButton.className = 'button add';
    addButton.type = 'button';
    addButton.textContent = '添加到对话';
    addButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      handleAdd(element);
    });

    const cancelButton = document.createElement('button');
    cancelButton.className = 'button cancel';
    cancelButton.type = 'button';
    cancelButton.textContent = '取消';
    cancelButton.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      handleCancel();
    });

    actions.append(addButton, cancelButton);
    toolbar.append(selector, actions);
    shadow.appendChild(toolbar);
  };

  function handleMouseMove(event) {
    if (toolbar) {
      return;
    }

    const target = getPickableEventTarget(event);
    if (!target) {
      hideHover();
      currentElement = null;
      return;
    }

    currentElement = target;
    lastMouseX = event.clientX;
    lastMouseY = event.clientY;
    window.cancelAnimationFrame(frameId);
    frameId = window.requestAnimationFrame(() => updateOverlay(target, event.clientX, event.clientY));
  }

  function handleViewportChange() {
    if (!currentElement || toolbar) {
      return;
    }

    if (!currentElement.isConnected || !isPickableElement(currentElement)) {
      currentElement = null;
      hideHover();
      return;
    }

    window.cancelAnimationFrame(frameId);
    frameId = window.requestAnimationFrame(() => updateOverlay(currentElement, lastMouseX, lastMouseY));
  }

  function handleClick(event) {
    if (toolbar) {
      return;
    }

    const target = getPickableEventTarget(event) || currentElement;
    if (!target) {
      return;
    }

    currentElement = target;
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    showToolbar(extractElementData(target));
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      handleCancel();
    }
  }

  document.documentElement.style.cursor = 'crosshair';
  document.addEventListener('mousemove', handleMouseMove, true);
  document.addEventListener('click', handleClick, true);
  document.addEventListener('keydown', handleKeyDown, true);
  window.addEventListener('scroll', handleViewportChange, true);
  window.addEventListener('resize', handleViewportChange, true);
  window.__yuanElementSelectorCleanup = cleanup;
})();`;
}

// info 创建禁用元素选择脚本
export function createDisableElementSelectionScript(): string {
  return `
(() => {
  if (typeof window.__yuanElementSelectorCleanup === 'function') {
    window.__yuanElementSelectorCleanup();
  }
})();`;
}
