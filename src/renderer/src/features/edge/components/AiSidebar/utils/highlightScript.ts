// info F37-AI浏览器智能体 元素索引高亮脚本（注入 webview 内部页面）
// info 对齐 page-agent highlight：在页面上给可交互元素贴 [index] 视觉标签
// info 模型操作时用户可见哪些元素被索引、当前操作哪个元素

// info 高亮容器 ID（用于移除时定位）
export const HIGHLIGHT_ROOT_ID = '__yuan_edge_agent_highlight__';

/**
 * 创建元素高亮注入脚本
 * 接收元素列表（index + selector + boundingRect），在对应位置贴 [index] 标签
 * @param elements 元素列表 JSON（含 index/selector/boundingRect）
 * @returns 注入脚本字符串（纯 JS，无 TS 注解）
 */
export function createHighlightScript(elements: unknown): string {
  const elementsJson = JSON.stringify(elements);
  return `
(() => {
  const rootId = ${JSON.stringify(HIGHLIGHT_ROOT_ID)};
  // info 已存在则先移除（每步重新高亮）
  const existing = document.getElementById(rootId);
  if (existing) existing.remove();

  const elements = ${elementsJson};
  if (!Array.isArray(elements) || elements.length === 0) return;

  const root = document.createElement('div');
  root.id = rootId;
  root.setAttribute('data-yuan-agent-highlight', 'true');
  document.documentElement.appendChild(root);

  const shadow = root.attachShadow({ mode: 'closed' });
  const style = document.createElement('style');
  style.textContent = ${JSON.stringify(`
    .label {
      position: fixed;
      z-index: 2147483646;
      padding: 1px 5px;
      border-radius: 4px 4px 4px 0;
      background: rgba(24, 144, 255, 0.92);
      color: #ffffff;
      font: 11px/1.4 ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      pointer-events: none;
      box-shadow: 0 2px 6px rgba(0, 0, 0, 0.25);
      white-space: nowrap;
      transform: translateY(-100%);
    }
    .label.danger {
      background: rgba(245, 34, 45, 0.92);
    }
  `)};
  shadow.appendChild(style);

  // info 遍历元素，按 boundingRect 贴标签
  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    if (!el || !el.boundingRect) continue;
    const rect = el.boundingRect;
    // info 跳过视口外的元素（仅高亮可见区域）
    if (rect.x + rect.width < 0 || rect.x > window.innerWidth) continue;
    if (rect.y + rect.height < 0 || rect.y > window.innerHeight) continue;
    if (rect.width <= 0 || rect.height <= 0) continue;

    const label = document.createElement('div');
    label.className = 'label' + (el.isDangerous ? ' danger' : '');
    label.textContent = '[' + el.index + ']';
    label.style.left = Math.max(0, Math.round(rect.x)) + 'px';
    label.style.top = Math.max(0, Math.round(rect.y)) + 'px';
    shadow.appendChild(label);
  }

  // info 暴露移除函数
  window.__yuanAgentHighlight = {
    remove: function() {
      root.remove();
      delete window.__yuanAgentHighlight;
    },
  };
})();
`;
}

/**
 * 创建移除高亮的注入脚本
 * @returns 注入脚本字符串
 */
export function createHighlightRemoveScript(): string {
  return `
(() => {
  if (window.__yuanAgentHighlight && typeof window.__yuanAgentHighlight.remove === 'function') {
    window.__yuanAgentHighlight.remove();
  } else {
    const root = document.getElementById(${JSON.stringify(HIGHLIGHT_ROOT_ID)});
    if (root) root.remove();
  }
})();
`;
}
