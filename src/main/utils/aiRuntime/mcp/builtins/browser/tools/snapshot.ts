// info 浏览器 MCP 工具 - 页面快照(snapshot)
// info 通过 CDP 执行 JS 生成 AI 友好的文本快照,交互元素带编号

import type { IBrowserController } from '../types';
import { errorResponse, successResponse } from './utils';

// info 快照脚本:遍历 DOM,为交互元素编号,生成 AI 可读文本
// info ROOT_ELEMENT 在运行时被替换为 document.body 或 document.querySelector(...)
const SNAPSHOT_SCRIPT = `(() => {
  const out = [];
  let n = 0;
  const skip = new Set(['SCRIPT','STYLE','NOSCRIPT','SVG','PATH','META','LINK','BR','HR']);

  function vis(e) {
    if (!e.getBoundingClientRect) return false;
    const r = e.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) return false;
    const s = getComputedStyle(e);
    return s.display !== 'none' && s.visibility !== 'hidden';
  }

  function walk(node) {
    if (node.nodeType === 3) {
      const t = node.textContent.trim();
      if (t) out.push(t);
      return;
    }
    if (node.nodeType !== 1) return;
    if (skip.has(node.tagName)) return;
    if (!vis(node)) return;

    const tag = node.tagName;
    const r = ++n;

    if (tag === 'A' && node.href) {
      const t = node.textContent.trim();
      if (t) out.push('[' + r + '] link: ' + t + ' (' + node.href + ')');
      return;
    }
    if (tag === 'BUTTON' || (tag === 'INPUT' && (node.type === 'submit' || node.type === 'button'))) {
      out.push('[' + r + '] button: ' + (node.textContent.trim() || node.value || ''));
      return;
    }
    if (tag === 'INPUT') {
      if (node.type === 'hidden') return;
      out.push('[' + r + '] input(' + (node.type || 'text') + '): ' + (node.name || node.placeholder || ''));
      return;
    }
    if (tag === 'TEXTAREA') {
      out.push('[' + r + '] textarea: ' + (node.name || node.placeholder || ''));
      return;
    }
    if (tag === 'SELECT') {
      const sel = node.options && node.options[node.selectedIndex];
      out.push('[' + r + '] select: ' + (sel ? sel.text : node.name || ''));
      return;
    }
    if (tag === 'IMG' && node.alt) {
      out.push('[' + r + '] img: ' + node.alt);
      return;
    }
    if (/^H[1-6]$/.test(tag)) {
      const level = tag[1];
      out.push('\\n' + '#'.repeat(+level) + ' ' + node.textContent.trim() + '\\n');
      return;
    }

    for (const c of node.childNodes) walk(c);
  }

  walk(ROOT_ELEMENT);
  return out.join('\\n');
})()`;

// info snapshot 工具定义
export const snapshotToolDefinition = {
  name: 'snapshot',
  description:
    '获取当前页面的 AI 友好文本快照,交互元素(链接/按钮/输入框)带编号引用。' +
    '比原始 HTML 更紧凑,适合 AI 分析页面结构。使用 selector 可限定范围。',
  inputSchema: {
    type: 'object',
    properties: {
      selector: {
        type: 'string',
        description: 'CSS 选择器限定快照范围(如 "#search" 仅搜索区域)',
      },
      maxChars: {
        type: 'number',
        description: '返回内容最大字符数(默认无限制)',
      },
      privateMode: {
        type: 'boolean',
        description: '目标隐私窗口(默认 false)',
      },
      tabId: {
        type: 'string',
        description: '目标标签 ID',
      },
    },
  },
};

// info snapshot 处理器
export async function handleSnapshot(controller: IBrowserController, args: Record<string, unknown>) {
  try {
    const selector = args.selector as string | undefined;
    const maxChars = args.maxChars as number | undefined;
    const privateMode = (args.privateMode as boolean) ?? false;
    const tabId = args.tabId as string | undefined;

    // info 构造 root 表达式(selector 或 document.body)
    const rootExpr = selector
      ? `(document.querySelector(${JSON.stringify(selector)}) || document.body)`
      : 'document.body';

    // info 替换脚本中的 ROOT_ELEMENT
    const script = SNAPSHOT_SCRIPT.replace('ROOT_ELEMENT', rootExpr);

    // info 通过 controller.execute 执行快照脚本
    const result = await controller.execute(script, {
      timeout: 10000,
      privateMode,
      tabId,
    });

    let content = typeof result === 'string' ? result : (JSON.stringify(result) ?? '');
    if (maxChars && content.length > maxChars) {
      content = content.slice(0, maxChars) + '\n... [已截断,限制 ' + maxChars + ' 字符]';
    }

    return successResponse(content);
  } catch (error) {
    return errorResponse(error instanceof Error ? error : String(error));
  }
}