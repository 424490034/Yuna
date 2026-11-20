/**
 * 会话 HTML 导出：文档骨架与体积规划
 *
 * 口径：
 * - 先按字节预算规划消息条目，只保留预览与索引，不驻留全部段落；
 * - 末条超限时按剩余预算截断正文，其余消息计入省略；
 * - 流式写出与字符串构建共用同一规划结果，保证输出一致。
 */

import { escapeHtmlText, truncateTextToBytes, utf8ByteLength } from './htmlEscapeCore';
import { buildInlineStyle } from './htmlThemeCore';
import { renderSessionMessage, type RenderedMessage } from './htmlRenderCore';
import {
  HTML_MAX_BYTES,
  SIZE_NOTICE_RESERVE_BYTES,
  TRUNCATE_MARKER,
  resolveTurns,
  type HtmlSessionMessage,
} from './htmlSessionCore';

/** 目录条目的字节估算余量（分隔符与列表包装） */
const TOC_ENTRY_RESERVE_BYTES = 240;

/** 末条消息可截断的最小剩余字节数 */
const MIN_TRUNCATE_BUDGET_BYTES = 512;

/** 规划条目 */
export interface HtmlPlanEntry extends RenderedMessage {
  /** 消息下标 */
  index: number;
  /** 实际参与渲染的消息（末条可能已截断） */
  message: HtmlSessionMessage;
}

/** 规划结果 */
export interface HtmlPlan {
  /** 头部 HTML */
  head: string;
  /** 尾部 HTML */
  tail: string;
  /** 入选条目 */
  entries: HtmlPlanEntry[];
  /** 省略条数 */
  omitted: number;
  /** 是否命中体积上限 */
  sizeLimited: boolean;
  /** 体积上限 */
  maxBytes: number;
}

/**
 * 文档头部
 *
 * @param safeTitle 已转义标题
 * @returns 头部 HTML
 */
export function buildHtmlHead(safeTitle: string): string {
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
export function buildHtmlTail(): string {
  return [
    '</main>',
    '<footer>本文件由会话导出生成，未引用外部资源。</footer>',
    '</body>',
    '</html>',
  ].join('\n');
}

/** 估算单条消息占用字节 */
function estimateCost(rendered: RenderedMessage): number {
  return (
    utf8ByteLength(rendered.section) +
    utf8ByteLength(rendered.preview) +
    TOC_ENTRY_RESERVE_BYTES
  );
}

/**
 * 规划消息入选与截断
 *
 * @param messages 消息
 * @param title 标题
 * @param maxBytes 体积上限（缺省 2 MiB）
 * @returns 规划结果
 */
export function planHtmlDocument(
  messages: readonly HtmlSessionMessage[],
  title: string,
  maxBytes = HTML_MAX_BYTES,
): HtmlPlan {
  const safeTitle = escapeHtmlText(title || '会话导出');
  const head = buildHtmlHead(safeTitle);
  const tail = buildHtmlTail();
  const turns = resolveTurns(messages);
  const budget = Math.max(
    0,
    maxBytes - utf8ByteLength(head) - utf8ByteLength(tail) - SIZE_NOTICE_RESERVE_BYTES,
  );
  const entries: HtmlPlanEntry[] = [];
  let used = 0;
  let sizeLimited = false;
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index];
    const turn = turns[index] ?? 1;
    const rendered = renderSessionMessage(message, index, turn);
    const cost = estimateCost(rendered);
    if (used + cost <= budget) {
      entries.push({ ...rendered, section: '', index, message });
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
        const reducedMessage: HtmlSessionMessage = { ...message, content: reducedContent };
        const reduced = renderSessionMessage(reducedMessage, index, turn);
        const reducedCost = estimateCost(reduced);
        if (used + reducedCost <= budget) {
          entries.push({ ...reduced, section: '', index, message: reducedMessage });
          used += reducedCost;
        }
      }
    }
    sizeLimited = true;
    break;
  }

  return {
    head,
    tail,
    entries,
    omitted: messages.length - entries.length,
    sizeLimited,
    maxBytes,
  };
}

/**
 * 生成体积提示
 *
 * @param plan 规划结果
 * @returns 提示 HTML，未命中上限时为空串
 */
export function buildSizeNotice(plan: HtmlPlan): string {
  if (!plan.sizeLimited) {
    return '';
  }
  return (
    `<p class="notice" role="note">导出已达体积上限 ${plan.maxBytes} 字节` +
    (plan.omitted > 0 ? `，已省略 ${plan.omitted} 条消息。` : '，末条消息已截断。') +
    '</p>'
  );
}

/**
 * 重新渲染规划条目段落
 *
 * @param entry 规划条目
 * @returns 段落 HTML
 */
export function renderPlanEntry(entry: HtmlPlanEntry): string {
  return renderSessionMessage(entry.message, entry.index, entry.turn).section;
}
