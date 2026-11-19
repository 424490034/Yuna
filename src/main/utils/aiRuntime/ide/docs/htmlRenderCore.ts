/**
 * 会话 HTML 导出：消息与目录渲染
 *
 * 口径：
 * - 每条消息固定锚点，目录按轮次与角色跳转；
 * - 工具调用与工具输出使用原生 details 折叠，长内容保留展开全部；
 * - 所有用户与工具文本均经文本/属性转义后再进入模板。
 */

import { escapeHtmlAttribute, escapeHtmlText, truncateTextToChars } from './htmlEscapeCore';
import { renderToolCalls, renderToolMessage } from './htmlToolRenderCore';
import {
  ANCHOR_PREFIX,
  MAX_MESSAGE_CONTENT_CHARS,
  ROLE_LABEL,
  TOC_PREVIEW_CHARS,
  TRUNCATE_MARKER,
  roleClassName,
  type HtmlSessionMessage,
} from './htmlSessionCore';

/** 单条消息渲染结果 */
export interface RenderedMessage {
  /** 锚点 id */
  anchorId: string;
  /** 轮次 */
  turn: number;
  /** 角色 */
  role: string;
  /** 消息段落 HTML */
  section: string;
  /** 目录预览文本 */
  preview: string;
}

/**
 * 正文转段落 HTML
 *
 * @param content 正文
 * @returns 段落 HTML
 */
function renderParagraphs(content: string): string {
  return content
    .split(/\r?\n/)
    .map((line) => `<p>${escapeHtmlText(line) || '&nbsp;'}</p>`)
    .join('\n');
}

/**
 * 正文块（超长截断并注明）
 *
 * @param content 正文
 * @returns 正文 HTML
 */
function renderContent(content: string): string {
  const capped = truncateTextToChars(content, MAX_MESSAGE_CONTENT_CHARS, TRUNCATE_MARKER);
  if (capped.text.length === 0) {
    return '';
  }
  const note = capped.truncated
    ? `<p class="truncate-note">正文超过 ${MAX_MESSAGE_CONTENT_CHARS} 字符，已截断。</p>`
    : '';
  return ['<div class="content">', renderParagraphs(capped.text), note, '</div>']
    .filter((line) => line.length > 0)
    .join('\n');
}

/**
 * 目录预览文本
 *
 * @param message 消息
 * @returns 单行预览
 */
function toMessagePreview(message: HtmlSessionMessage): string {
  const firstLine =
    message.content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .find((line) => line.length > 0) ?? '';
  if (firstLine.length > 0) {
    return truncateTextToChars(firstLine, TOC_PREVIEW_CHARS).text;
  }
  const callCount = message.toolCalls?.length ?? 0;
  return callCount > 0 ? `工具调用 ${callCount} 次` : '（空）';
}

/**
 * 渲染单条消息
 *
 * @param message 消息
 * @param index 消息下标（用于唯一锚点）
 * @param turn 轮次
 * @returns 渲染结果
 */
export function renderSessionMessage(
  message: HtmlSessionMessage,
  index: number,
  turn: number,
): RenderedMessage {
  const anchorId = `${ANCHOR_PREFIX}${index + 1}`;
  const label = ROLE_LABEL[message.role] ?? message.role;
  const time = message.at ? new Date(message.at).toISOString() : '';
  const body =
    message.role === 'tool' ? renderToolMessage(message.content) : renderContent(message.content);
  const image = message.imageDataUrl
    ? `<figure class="attachment"><img class="attachment-image" src="${escapeHtmlAttribute(message.imageDataUrl)}" alt="附件图片" /></figure>`
    : '';
  const tools = message.role === 'tool' ? '' : renderToolCalls(message.toolCalls ?? []);
  const heading = [
    `<a class="anchor" href="#${anchorId}" aria-label="本消息锚点">#</a>`,
    `<span class="role">${escapeHtmlText(label)}</span>`,
    `<span class="turn">第 ${turn} 轮</span>`,
    time ? `<span class="time">${escapeHtmlText(time)}</span>` : '',
  ].join('');
  const section = [
    `<section class="message role-${roleClassName(message.role)}" id="${anchorId}">`,
    `<h2>${heading}</h2>`,
    body,
    image,
    tools,
    '</section>',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
  return { anchorId, turn, role: message.role, section, preview: toMessagePreview(message) };
}

/**
 * 目录（按轮次与角色跳转）
 *
 * @param entries 已渲染消息
 * @returns 目录 HTML
 */
export function renderToc(entries: readonly RenderedMessage[]): string {
  if (entries.length === 0) {
    return '';
  }
  const items = entries.map(
    (entry) =>
      `<li class="toc-item"><a href="#${entry.anchorId}">` +
      `<span class="toc-turn">第 ${entry.turn} 轮</span>` +
      `<span class="toc-role">${escapeHtmlText(ROLE_LABEL[entry.role] ?? entry.role)}</span>` +
      `<span class="toc-preview">${escapeHtmlText(entry.preview)}</span></a></li>`,
  );
  const firstByRole = new Map<string, string>();
  for (const entry of entries) {
    if (!firstByRole.has(entry.role)) {
      firstByRole.set(entry.role, entry.anchorId);
    }
  }
  const jump = [...firstByRole.entries()]
    .map(([role, anchorId]) => `<a href="#${anchorId}">${escapeHtmlText(ROLE_LABEL[role] ?? role)}</a>`)
    .join(' · ');
  return [
    '<nav class="toc" aria-label="会话目录">',
    '<div class="toc-title">目录</div>',
    `<ol class="toc-list">\n${items.join('\n')}\n</ol>`,
    jump.length > 0 ? `<div class="role-jump">按角色跳转：${jump}</div>` : '',
    '</nav>',
  ]
    .filter((line) => line.length > 0)
    .join('\n');
}
