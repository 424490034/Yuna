// info F37-AI浏览器智能体 页面操作 IIFE 脚本 - 点击与悬停操作构建器
// info 提供 executeClick / executeHover 的字符串片段
// info 采纳 page-agent actions.ts 的 W3C 完整事件序列，确保点击/悬停在 React/SPA/复杂组件上同步生效

/**
 * 构建点击操作执行函数的字符串片段
 * 采纳 page-agent clickElement 的 W3C 事件序列：
 * scrollIntoViewIfNeeded → hit-test 找最内层元素 → pointerover/enter → mouseover/enter →
 * pointerdown → mousedown → focus → pointerup → mouseup → click，每步 waitFor 同步
 * @returns executeClick 函数定义字符串
 */
export function buildClickAction(): string {
  return `
async function executeClick() {
    var element = findElement(params.selector);
    if (!element) {
      return createError('ELEMENT_NOT_FOUND', '元素未找到，可能已从 DOM 移除');
    }
    if (!(element instanceof HTMLElement)) {
      return createError('ELEMENT_NOT_INTERACTIVE', '元素不可交互');
    }

    // info F37 安全修复：密码字段和文件上传防护
    if (element instanceof HTMLInputElement && element.type === 'password') {
      return createError('FORBIDDEN_ACTION', '禁止操作密码输入框');
    }
    if (element instanceof HTMLInputElement && element.type === 'file') {
      return createError('FORBIDDEN_ACTION', '禁止操作文件上传控件');
    }

    // info F37 修复：检测元素是否禁用（对齐 US-2 场景3 验收标准）
    if ('disabled' in element && element.disabled) {
      return createError('ELEMENT_NOT_INTERACTIVE', '元素已禁用，无法点击');
    }

    var beforeUrl = document.URL;
    try {
      // info 0. 清除上一个元素的焦点/hover 状态（近似 page-agent blurLastClickedElement）
      blurActiveElementIfAny(element);

      // info 1. 滚动到元素可见位置（优先 scrollIntoViewIfNeeded）
      scrollIntoViewIfNeeded(element);

      // info 2. hit-test 找点击坐标处最内层元素（匹配真实浏览器行为）
      var hitRect = element.getBoundingClientRect();
      var x = hitRect.left + hitRect.width / 2;
      var y = hitRect.top + hitRect.height / 2;
      var hitTarget = document.elementFromPoint(x, y);
      var target = (hitTarget instanceof HTMLElement && element.contains(hitTarget)) ? hitTarget : element;

      // info 3. 完整 W3C 点击序列（复用共享函数，含 hover→down→focus→up→click）
      performFullClickSequence(target, element);

      // info 4. 等待页面响应（MutationObserver，最多 3 秒）
      await waitForPageResponse();
    } catch (err) {
      return createError('ELEMENT_NOT_INTERACTIVE', '点击元素失败：' + (err && err.message || String(err)));
    }

    var afterUrl = document.URL;
    var navigated = beforeUrl !== afterUrl;
    // info 检测 _blank 链接（对齐 page-agent，提示模型链接在新标签页打开，本页未导航）
    var isBlankLink = element.tagName === 'A' && element.getAttribute('target') === '_blank';
    var blankLinkUrl = isBlankLink ? (element.getAttribute('href') || '') : '';
    return {
      success: true,
      clickedElement: getElementDescription(element),
      navigated: navigated,
      newUrl: navigated ? afterUrl : undefined,
      blankLinkUrl: isBlankLink ? blankLinkUrl : undefined,
      pageChange: isBlankLink
        ? '链接在新标签页打开，可通过 navigate 到 "' + blankLinkUrl + '" 在新标签页查看内容'
        : (navigated ? '页面发生导航' : '页面可能发生局部更新'),
    };
  }
  `;
}

/**
 * 构建悬停操作执行函数的字符串片段
 * 采纳 page-agent 完整 pointer/mouse 事件序列，确保依赖 hover 的菜单/提示能展开
 * @returns executeHover 函数定义字符串
 */
export function buildHoverAction(): string {
  return `
  // info 悬停操作（完整 pointer/mouse 事件序列）
  async function executeHover() {
    const element = findElement(params.selector);
    if (!element) {
      return createError('ELEMENT_NOT_FOUND', '元素未找到，可能已从 DOM 移除');
    }
    if (!(element instanceof HTMLElement)) {
      return createError('ELEMENT_NOT_INTERACTIVE', '元素不可悬停');
    }

    try {
      // info 滚动到元素可见位置
      scrollIntoViewIfNeeded(element);

      // info 计算元素中心坐标
      const rect = element.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const centerY = rect.top + rect.height / 2;

      // info 完整 hover 事件序列：pointerover/enter → mouseover/enter → mousemove
      const pointerOpts = { bubbles: true, cancelable: true, clientX: centerX, clientY: centerY, pointerType: 'mouse' };
      const mouseOpts = { bubbles: true, cancelable: true, clientX: centerX, clientY: centerY, button: 0 };

      element.dispatchEvent(new PointerEvent('pointerover', pointerOpts));
      element.dispatchEvent(new PointerEvent('pointerenter', Object.assign({}, pointerOpts, { bubbles: false })));
      element.dispatchEvent(new MouseEvent('mouseover', mouseOpts));
      element.dispatchEvent(new MouseEvent('mouseenter', Object.assign({}, mouseOpts, { bubbles: false })));
      element.dispatchEvent(new MouseEvent('mousemove', mouseOpts));

      // info 等待页面响应（hover 展开菜单等）
      await waitForPageResponse();
      return {
        success: true,
        hoveredElement: getElementDescription(element),
      };
    } catch (err) {
      return createError('ELEMENT_NOT_INTERACTIVE', '悬停失败：' + (err && err.message || String(err)));
    }
  }
`;
}
