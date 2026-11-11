/**
 * 会话 HTML 导出：工具内容渲染
 *
 * 口径：
 * - 工具调用与输出使用原生 details 折叠；
 * - 长内容先展示预览，保留展开全部入口；
 * - 单字段上限与单条预算共同限制体积。
 */

import { escapeHtmlText, truncateTextToChars } from './htmlEscapeCore';
import {
  MAX_TOOL_CALLS_PER_MESSAGE,
  MAX_TOOL_INPUT_CHARS,
  MAX_TOOL_OUTPUT_CHARS,
  MAX_TOOL_TOTAL_CHARS,
  TOOL_PREVIEW_CHARS,
  TRUNCATE_MARKER,
  type HtmlSessionToolCall,
} from './htmlSessionCore';

/** 工具字段渲染结果 */
interface RenderedToolField {
  /** 字段 HTML（空串表示无内容） */
  html: string;
  /** 实际占用的字符数 */
  used: number;
}

/**
 * 工具字段（参数或输出）
 *
 * @param label 字段名
 * @param source 原始文本
 * @param limit 单字段字符上限
 * @returns 字段 HTML 与占用字符数
 */
function renderToolField(label: string, source: string, limit: number): RenderedToolField {
  if (source.length === 0) {
    return { html: '', used: 0 };
  }
  const capped = truncateTextToChars(source, limit, TRUNCATE_MARKER);
  const preview = truncateTextToChars(capped.text, TOOL_PREVIEW_CHARS, '\n…');
  const lines = [
    '<div class="tool-row">',
    `<span class="tool-label">${escapeHtmlText(label)}</span>`,
    `<pre class="tool-preview">${escapeHtmlText(preview.text)}</pre>`,
  ];
  if (preview.truncated) {
    const limitNote = capped.truncated ? `，超出单字段上限 ${limit} 字符` : '';
    lines.push(
      `<details class="tool-full"><summary>展开全部（${capped.text.length} 字符${limitNote}）</summary>` +
        `<pre>${escapeHtmlText(capped.text)}</pre></details>`,
    );
  } else if (capped.truncated) {
    lines.push(`<p class="truncate-note">内容超过单字段上限 ${limit} 字符，已截断。</p>`);
  }
  lines.push('</div>');
  return { html: lines.join('\n'), used: capped.text.length };
}

/**
 * 工具调用折叠块
 *
 * @param toolCalls 工具调用列表
 * @returns 折叠块 HTML
 */
export function renderToolCalls(toolCalls: readonly HtmlSessionToolCall[]): string {
  if (toolCalls.length === 0) {
    return '';
  }
  const visible = toolCalls.slice(0, MAX_TOOL_CALLS_PER_MESSAGE);
  const blocks: string[] = [];
  let remaining = MAX_TOOL_TOTAL_CHARS;
  for (const call of visible) {
    if (remaining <= 0) {
      break;
    }
    const inputField = renderToolField(
      '参数',
      call.input ?? '',
      Math.min(MAX_TOOL_INPUT_CHARS, remaining),
    );
    remaining -= inputField.used;
    const outputField = renderToolField(
      '输出',
      call.output ?? '',
      Math.min(MAX_TOOL_OUTPUT_CHARS, Math.max(0, remaining)),
    );
    remaining -= outputField.used;
    const success = call.success !== false;
    blocks.push(
      [
        '<details class="tool">',
        `<summary><span class="tool-name">${escapeHtmlText(call.name || '未知工具')}</span>` +
          `<span class="badge ${success ? 'badge-ok' : 'badge-fail'}">${success ? '成功' : '失败'}</span>` +
          '<span class="tool-hint">点击展开</span></summary>',
        '<div class="tool-body">',
        inputField.html,
        outputField.html,
        '</div>',
        '</details>',
      ]
        .filter((line) => line.length > 0)
        .join('\n'),
    );
  }
  const notes: string[] = [];
  if (visible.length < toolCalls.length) {
    notes.push(`<p class="truncate-note">另有 ${toolCalls.length - visible.length} 次工具调用未展示。</p>`);
  }
  if (remaining <= 0) {
    notes.push('<p class="truncate-note">工具内容达到单条预算，超出部分已截断。</p>');
  }
  return [...blocks, ...notes].join('\n');
}

/**
 * 工具角色消息（整段输出折叠）
 *
 * @param content 工具输出
 * @returns 折叠块 HTML
 */
export function renderToolMessage(content: string): string {
  const field = renderToolField('输出', content, MAX_TOOL_OUTPUT_CHARS);
  if (field.html.length === 0) {
    return '';
  }
  return [
    '<details class="tool">',
    '<summary><span class="tool-name">工具输出</span><span class="tool-hint">点击展开</span></summary>',
    '<div class="tool-body">',
    field.html,
    '</div>',
    '</details>',
  ].join('\n');
}
