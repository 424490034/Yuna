/**
 * 会话 HTML 导出构建
 *
 * 口径：
 * - 输出单文件 HTML，样式全部内联，可直接由浏览器打开或分享；
 * - 目录锚点、折叠块与展开全部均为原生 HTML，不依赖脚本；
 * - 文本只做转义，不做脱敏（脱敏由调用方在传入前完成）；
 * - 超出体积上限时截断末条消息并注明剩余未导出的条数。
 */

import {
  escapeHtmlText,
  truncateTextToBytes,
  utf8ByteLength,
} from './htmlEscapeCore';
import { buildInlineStyle } from './htmlThemeCore';
import { renderSessionMessage, renderToc, type RenderedMessage } from './htmlRenderCore';
import {
  HTML_MAX_BYTES,
  SIZE_NOTICE_RESERVE_BYTES,
  TRUNCATE_MARKER,
  resolveTurns,
  type HtmlSessionMessage,
} from './htmlSessionCore';

export type { HtmlSessionMessage, HtmlSessionToolCall } from './htmlSessionCore';
export { HTML_MAX_BYTES } from './htmlSessionCore';

/** 目录条目的字节估算余量（分隔符与列表包装） */
const TOC_ENTRY_RESERVE_BYTES = 240;

/** 末条消息可截断的最小剩余字节数 */
const MIN_TRUNCATE_BUDGET_BYTES = 512;

/**
 * 文档头部
 *
 * @param safeTitle 已转义标题
 * @returns 头部 HTML
 */
function buildHead(safeTitle: string): string {
  return [
    '<!DOCTYPE html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8" />',
    '<meta name="viewport" content="width=device-width, initial-scale=1" />',
    '<meta name="color-scheme" content="light dark" />',
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; base-uri \'none\'; form-action \'none\'" />',
    `<title>${safeTitle}</title>`,
    '<style>',
    buildInlineStyle(),
    '</style>',
    '</head>',
    '<body>',
    '<main>',
    `<h1>${safeTitle}</h1>`,
    '<p class="subtitle">单文件会话导出 · 目录锚点与折叠内容均由原生 HTML 提供</p>',
  ].join('\n');
}

/**
 * 文档尾部
 *
 * @returns 尾部 HTML
 */
function buildTail(): string {
  return [
    '</main>',
    '<footer>本文件由会话导出生成，未引用外部资源。</footer>',
    '</body>',
    '</html>',
  ].join('\n');
}

/**
 * 估算单条消息占用字节
 *
 * @param rendered 渲染结果
 * @returns 估算字节数
 */
function estimateCost(rendered: RenderedMessage): number {
  return (
    utf8ByteLength(rendered.section) +
    utf8ByteLength(rendered.preview) +
    TOC_ENTRY_RESERVE_BYTES
  );
}

/**
 * 生成会话 HTML
 *
 * @param messages 消息
 * @param title 标题
 * @returns HTML 文本
 */
export function buildSessionHtml(
  messages: readonly HtmlSessionMessage[],
  title: string,
): string {
  const safeTitle = escapeHtmlText(title || '会话导出');
  const head = buildHead(safeTitle);
  const tail = buildTail();
  const turns = resolveTurns(messages);
  const budget = Math.max(
    0,
    HTML_MAX_BYTES - utf8ByteLength(head) - utf8ByteLength(tail) - SIZE_NOTICE_RESERVE_BYTES,
  );
  const entries: RenderedMessage[] = [];
  let used = 0;
  let sizeLimited = false;
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const turn = turns[index] ?? 1;
    const rendered = renderSessionMessage(message, index, turn);
    const cost = estimateCost(rendered);
    if (used + cost <= budget) {
      entries.push(rendered);
      used += cost;
      continue;
    }
    // info 剩余空间足够时截断当前消息正文，保留尽量多的上下文
    const remaining = budget - used;
    if (remaining > MIN_TRUNCATE_BUDGET_BYTES) {
      const overflow = cost - remaining;
      const keepBytes = utf8ByteLength(message.content) - overflow - utf8ByteLength(TRUNCATE_MARKER);
      if (keepBytes > 0) {
        const reducedContent = truncateTextToBytes(message.content, keepBytes, TRUNCATE_MARKER).text;
        const reduced = renderSessionMessage({ ...message, content: reducedContent }, index, turn);
        const reducedCost = estimateCost(reduced);
        if (used + reducedCost <= budget) {
          entries.push(reduced);
          used += reducedCost;
        }
      }
    }
    sizeLimited = true;
    break;
  }

  const omitted = messages.length - entries.length;
  const notice = sizeLimited
    ? `<p class="notice" role="note">导出已达体积上限 ${HTML_MAX_BYTES} 字节` +
      (omitted > 0 ? `，已省略 ${omitted} 条消息。` : '，末条消息已截断。') +
      '</p>'
    : '';
  return [
    head,
    renderToc(entries),
    entries.map((entry) => entry.section).join('\n'),
    notice,
    tail,
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}
