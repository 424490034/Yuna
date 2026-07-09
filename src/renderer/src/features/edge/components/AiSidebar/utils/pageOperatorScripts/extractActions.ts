// info F37-AI浏览器智能体 页面操作 IIFE 脚本 - 元素详情获取构建器
// info 提供 executeGetElementDetail 的字符串片段

/**
 * 构建获取元素详情操作执行函数的字符串片段
 * @returns executeGetElementDetail 函数定义字符串
 */
export function buildGetElementDetailAction(): string {
  return `
  // info 获取元素详情操作
  function executeGetElementDetail() {
    const element = findElement(params.selector);
    if (!element) {
      return createError('ELEMENT_NOT_FOUND', '元素未找到，可能已从 DOM 移除');
    }
    if (!(element instanceof HTMLElement)) {
      return createError('ELEMENT_NOT_FOUND', '元素类型无效');
    }

    // info 获取属性
    // info 注：注入 webview 为纯 JS，禁止 TS 类型注解
    const attributes = {};
    const attrs = element.attributes;
    for (let i = 0; i < attrs.length; i++) {
      attributes[attrs[i].name] = attrs[i].value;
    }

    // info 获取关键计算样式
    const computedStyles = {};
    const style = window.getComputedStyle(element);
    const styleKeys = ['display', 'visibility', 'position', 'pointer-events', 'opacity', 'z-index', 'overflow'];
    for (const key of styleKeys) {
      const value = style.getPropertyValue(key);
      if (value) computedStyles[key] = value;
    }

    // info 获取边界矩形
    const rect = element.getBoundingClientRect();
    const boundingRect = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
      docX: Math.round(rect.x + window.scrollX),
      docY: Math.round(rect.y + window.scrollY),
    };

    // info 截断 outerHTML 和 innerText
    const outerHTML = element.outerHTML.slice(0, params.outerHtmlLimit);
    const innerText = (element.innerText || '').slice(0, params.innerTextLimit);

    return {
      success: true,
      tagName: element.tagName.toLowerCase(),
      outerHTML: outerHTML,
      innerText: innerText,
      attributes: attributes,
      computedStyles: computedStyles,
      boundingRect: boundingRect,
    };
  }
`;
}
