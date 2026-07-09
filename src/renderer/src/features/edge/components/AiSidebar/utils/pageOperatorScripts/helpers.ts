// info F37-AI浏览器智能体 页面操作 IIFE 脚本 - 共享辅助函数构建器
// info 提供 findElement / getElementDescription / waitForPageResponse / createError 的字符串片段
// info 这些函数在 IIFE 脚本内部定义，供各操作执行函数调用

/**
 * 构建共享辅助函数的字符串片段
 * 这些函数在 IIFE 脚本内部定义，供各操作执行函数调用
 * @returns 辅助函数定义字符串
 */
export function buildHelperFunctions(): string {
  return `
  // info ===== 内联 DOM 工具函数（WebView 内部页面独立 DOM 环境，无法引用外部模块）=====

  // info 通过 selector 定位元素（支持 Shadow DOM 穿透）
  function findElement(selector) {
    if (!selector) return null;
    // info 先尝试普通查询
    let el = document.querySelector(selector);
    if (el) return el;
    // info 普通 querySelector 无法穿透 Shadow DOM，递归遍历 Shadow Root
    function queryDeep(root) {
      const allElements = root.querySelectorAll('*');
      for (let i = 0; i < allElements.length; i++) {
        const e = allElements[i];
        if (e.shadowRoot) {
          const found = e.shadowRoot.querySelector(selector);
          if (found) return found;
          const deepFound = queryDeep(e.shadowRoot);
          if (deepFound) return deepFound;
        }
      }
      return null;
    }
    return queryDeep(document);
  }

  // info 获取元素的描述信息（用于结果返回）
  function getElementDescription(element) {
    const tag = element.tagName.toLowerCase();
    const id = element.id ? '#' + element.id : '';
    const className = element.className && typeof element.className === 'string'
      ? '.' + element.className.split(' ').filter(function(c) { return c; }).slice(0, 2).join('.')
      : '';
    const text = (element.textContent || '').trim().slice(0, 30);
    return tag + id + className + (text ? '(' + text + ')' : '');
  }

  // info 等待页面响应（MutationObserver + URL/滚动变化检测，按 action 类型区分超时）
  // info press/hover 等轻量操作使用短超时（800ms），click/type/scroll 使用长超时（3000ms）
  // info R2 修复：press 不再被迫等待 3 秒，避免 IPC 双超时竞态
  function waitForPageResponse() {
    return new Promise(function(resolve) {
      let resolved = false;

      // info 根据操作类型决定超时时间
      var actionType = (params && params.action) || '';
      var isLightAction = actionType === 'press' || actionType === 'hover';
      var timeout = isLightAction ? 800 : 3000;

      // info 记录操作前的页面状态（用于检测 URL/滚动变化）
      var beforeUrl = document.URL;
      var beforeScrollY = window.scrollY;

      var observer = new MutationObserver(function() {
        if (!resolved) {
          resolved = true;
          observer.disconnect();
          if (typeof clearInterval !== 'undefined') clearInterval(checkInterval);
          // info 延迟 100ms 让页面完成渲染
          setTimeout(resolve, 100);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true, attributes: true });

      // info 额外检测：URL 变化或滚动位置变化（对于 press Enter 触发导航/搜索等场景）
      var checkInterval = setInterval(function() {
        if (document.URL !== beforeUrl || Math.abs(window.scrollY - beforeScrollY) > 50) {
          if (!resolved) {
            resolved = true;
            observer.disconnect();
            clearInterval(checkInterval);
            setTimeout(resolve, 100);
          }
        }
      }, 200);

      setTimeout(function() {
        if (!resolved) {
          resolved = true;
          observer.disconnect();
          if (typeof clearInterval !== 'undefined') clearInterval(checkInterval);
          resolve();
        }
      }, timeout);
    });
  }

  // info 滚动元素到可见位置（采纳 page-agent scrollIntoViewIfNeeded）
  // info 优先原生 scrollIntoViewIfNeeded，否则 scrollIntoView 居中
  function scrollIntoViewIfNeeded(element) {
    if (typeof element.scrollIntoViewIfNeeded === 'function') {
      element.scrollIntoViewIfNeeded();
    } else {
      element.scrollIntoView({ behavior: 'auto', block: 'center', inline: 'nearest' });
    }
  }

  // info 清除当前焦点元素（近似 page-agent blurLastClickedElement）
  // info yuan 每次 action 是独立 IIFE，无法跨调用持有"上一个点击元素"引用，
  // info 改为在 click/type 开始前 blur 当前 activeElement，清掉残留的 hover/焦点状态
  function blurActiveElementIfAny(except) {
    try {
      var active = document.activeElement;
      if (active && active !== except && active !== document.body && typeof active.blur === 'function') {
        active.blur();
      }
    } catch (e) {}
  }

  // info 完整 W3C 点击事件序列（采纳 page-agent clickElement）
  // info 供 click 和 type 复用：type 前先完整点击聚焦，对依赖 click 才弹 autocomplete 的输入框更兼容
  // info target 为事件派发目标（hit-test 后的最内层元素），focusTarget 为实际聚焦元素
  function performFullClickSequence(target, focusTarget) {
    var rect = target.getBoundingClientRect();
    var x = rect.left + rect.width / 2;
    var y = rect.top + rect.height / 2;
    var pointerOpts = { bubbles: true, cancelable: true, clientX: x, clientY: y, pointerType: 'mouse' };
    var mouseOpts = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
    // info hover 阶段：pointer 先于 mouse（W3C 顺序）
    target.dispatchEvent(new PointerEvent('pointerover', pointerOpts));
    target.dispatchEvent(new PointerEvent('pointerenter', Object.assign({}, pointerOpts, { bubbles: false })));
    target.dispatchEvent(new MouseEvent('mouseover', mouseOpts));
    target.dispatchEvent(new MouseEvent('mouseenter', Object.assign({}, mouseOpts, { bubbles: false })));
    // info 按下阶段
    target.dispatchEvent(new PointerEvent('pointerdown', pointerOpts));
    target.dispatchEvent(new MouseEvent('mousedown', mouseOpts));
    // info 聚焦（最近可聚焦祖先，匹配浏览器行为）
    focusTarget.focus({ preventScroll: true });
    // info 释放阶段
    target.dispatchEvent(new PointerEvent('pointerup', pointerOpts));
    target.dispatchEvent(new MouseEvent('mouseup', mouseOpts));
    // info click 激活
    target.click();
  }

  // info 获取 input/textarea 的原生 value setter（iframe 安全，React/Vue 受控组件兼容）
  // info 采纳 page-agent getNativeValueSetter，从元素自身原型取 setter
  function getNativeValueSetter(element) {
    var proto = Object.getPrototypeOf(element);
    var desc = Object.getOwnPropertyDescriptor(proto, 'value');
    return desc ? desc.set : null;
  }

  // info 创建错误响应
  function createError(errorCode, errorMessage) {
    return { success: false, error: errorMessage, errorCode: errorCode };
  }
`;
}
