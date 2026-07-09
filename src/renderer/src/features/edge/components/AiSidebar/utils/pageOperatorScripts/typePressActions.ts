// info F37-AI浏览器智能体 页面操作 IIFE 脚本 - 文本输入与按键操作构建器
// info 提供 executeType / executePress 的字符串片段

/**
 * 构建文本输入操作执行函数的字符串片段
 * @returns executeType 函数定义字符串
 */
export function buildTypeAction(): string {
  return `
  // info 文本输入操作（React/Vue 受控组件兼容）
  async function executeType() {
    const element = findElement(params.selector);
    if (!element) {
      return createError('ELEMENT_NOT_FOUND', '输入框未找到，可能已从 DOM 移除');
    }
    if (!(element instanceof HTMLElement)) {
      return createError('ELEMENT_NOT_INTERACTIVE', '元素不可交互');
    }

    // info 检查元素是否可编辑
    const isInput = element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement;
    const isContentEditable = element.getAttribute('contenteditable') === 'true';
    if (!isInput && !isContentEditable) {
      return createError('ELEMENT_NOT_INTERACTIVE', '元素不是可编辑的输入框');
    }
    if (isInput && (element.readOnly || element.disabled)) {
      return createError('ELEMENT_NOT_INTERACTIVE', '输入框只读或禁用');
    }

    // info F37 安全修复：密码字段防护（产品需求文档 5.2 节）
    if (isInput && element.type === 'password') {
      return createError('FORBIDDEN_ACTION', '禁止操作密码输入框');
    }
    // info F37 安全修复：文件上传防护（产品需求文档 5.2 节）
    if (isInput && element.type === 'file') {
      return createError('FORBIDDEN_ACTION', '禁止操作文件上传控件');
    }

    try {
      // info 采纳 page-agent inputTextElement：先 blur 旧焦点 + 完整 W3C 点击聚焦（而非仅 focus）
      // info 完整点击序列对依赖 click 才展开 autocomplete/弹出建议的输入框更兼容
      blurActiveElementIfAny(element);
      scrollIntoViewIfNeeded(element);
      performFullClickSequence(element, element);

      let inputMethod = 'direct';
      let actualText = params.text;

      if (isInput) {
        // info clearBefore=false 时追加到已有内容（对齐测试用例 TC-12-05）
        if (!params.clearBefore) {
          const existingValue = element.value || '';
          actualText = existingValue + params.text;
        }

        // info 检查 maxlength 截断（基于最终内容长度）
        const maxLengthAttr = element.getAttribute('maxlength');
        if (maxLengthAttr) {
          const maxLen = parseInt(maxLengthAttr, 10);
          if (!isNaN(maxLen) && actualText.length > maxLen) {
            actualText = actualText.slice(0, maxLen);
          }
        }

        // info 清空已有内容（clearBefore=true 时）
        if (params.clearBefore) {
          element.value = '';
        }

        if (params.useNativeSetter) {
          // info React/Vue 受控组件兼容：用 getNativeValueSetter（iframe 安全，从元素自身原型取 setter）
          const nativeSetter = getNativeValueSetter(element);
          if (nativeSetter) {
            nativeSetter.call(element, actualText);
            inputMethod = 'native-setter';
          } else {
            element.value = actualText;
            inputMethod = 'direct';
          }
        } else {
          element.value = actualText;
          inputMethod = 'direct';
        }

        // info 触发 input 和 change 事件
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      } else if (isContentEditable) {
        // info contenteditable 元素：采纳 page-agent 双方案（synthetic events + execCommand 兜底）
        if (!params.clearBefore) {
          const existingText = element.textContent || '';
          actualText = existingText + params.text;
        }

        // info Plan A：synthetic beforeinput + input（React contenteditable / Quill 兼容）
        var planASucceeded = false;
        if (params.clearBefore) {
          if (element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'deleteContent' }))) {
            element.innerText = '';
            element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'deleteContent' }));
          }
        }
        if (element.dispatchEvent(new InputEvent('beforeinput', { bubbles: true, cancelable: true, inputType: 'insertText', data: actualText }))) {
          element.innerText = actualText;
          element.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: actualText }));
        }
        planASucceeded = element.innerText.trim() === actualText.trim();

        // info Plan B：execCommand 兜底（Plan A 失败时，Quill/Slate.js 兼容）
        if (!planASucceeded) {
          element.focus();
          var doc = element.ownerDocument;
          var selection = (doc.defaultView || window).getSelection();
          var range = doc.createRange();
          range.selectNodeContents(element);
          if (selection) {
            selection.removeAllRanges();
            selection.addRange(range);
          }
          try {
            doc.execCommand('delete', false);
            doc.execCommand('insertText', false, actualText);
            inputMethod = 'execcommand';
          } catch (e) {
            element.innerText = actualText;
            inputMethod = 'direct';
          }
        } else {
          inputMethod = 'synthetic';
        }

        element.dispatchEvent(new Event('change', { bubbles: true }));
      }

      // info 采纳 page-agent inputTextElement 结尾 blur：触发失焦校验、关闭搜索建议下拉等
      // info 仅对 input/textarea blur；contenteditable 保持焦点以免编辑器状态丢失
      if (isInput && typeof element.blur === 'function') {
        try { element.blur(); } catch (e) {}
      }

      await waitForPageResponse();
      return {
        success: true,
        typedElement: getElementDescription(element),
        typedText: actualText,
        inputMethod: inputMethod,
      };
    } catch (err) {
      return createError('CSP_BLOCKED', '输入文本失败：' + (err && err.message || String(err)));
    }
  }
`;
}

/**
 * 构建按键操作执行函数的字符串片段
 * @returns executePress 函数定义字符串
 */
export function buildPressAction(): string {
  return `
  // info 按键操作
  async function executePress() {
    // info 注：注入 webview 为纯 JS，禁止 TS 类型注解
    let targetElement = null;

    if (params.selector) {
      // info 指定了目标元素
      targetElement = findElement(params.selector);
      if (!targetElement) {
        return createError('ELEMENT_NOT_FOUND', '目标元素未找到');
      }
    } else {
      // info 未指定元素，使用当前焦点元素
      targetElement = document.activeElement;
      if (!targetElement || targetElement === document.body) {
        return createError('NO_FOCUSED_ELEMENT', '页面无焦点元素，请先点击元素或传入 elementIndex');
      }
    }

    if (!(targetElement instanceof HTMLElement)) {
      return createError('ELEMENT_NOT_INTERACTIVE', '目标元素不可交互');
    }

    try {
      targetElement.focus();

      // info 触发 keydown/keyup 事件
      const keyOptions = { bubbles: true, cancelable: true, key: params.key };
      targetElement.dispatchEvent(new KeyboardEvent('keydown', keyOptions));
      targetElement.dispatchEvent(new KeyboardEvent('keyup', keyOptions));

      await waitForPageResponse();
      return {
        success: true,
        pressedKey: params.key,
        targetElement: getElementDescription(targetElement),
      };
    } catch (err) {
      return createError('ELEMENT_NOT_INTERACTIVE', '按键失败：' + (err && err.message || String(err)));
    }
  }
`;
}
