/**
 * 会话 HTML 导出构建
 *
 * 口径：
 * - 输出单文件 HTML，样式全部内联，可直接由浏览器打开或分享；
 * - 目录锚点、折叠块与展开全部均为原生 HTML，不依赖脚本；
 * - 文本只做转义，不做脱敏（脱敏由调用方在传入前完成）；
 * - 超出体积上限时截断末条消息并注明剩余未导出的条数；
 * - 子会话与附件先装配为普通消息，再统一参与体积规划。
 */

import { renderToc } from './htmlRenderCore';
import {
  buildSizeNotice,
  planHtmlDocument,
  renderPlanEntry,
} from './htmlDocumentCore';
import {
  composeSessionHtmlMessages,
  type HtmlAttachment,
  type HtmlSubSession,
} from './htmlSessionCollectCore';
import { HTML_MAX_BYTES, type HtmlSessionMessage } from './htmlSessionCore';

export type { HtmlSessionMessage, HtmlSessionToolCall } from './htmlSessionCore';
export { HTML_MAX_BYTES } from './htmlSessionCore';

/** 构建选项 */
export interface BuildSessionHtmlOptions {
  /** 体积上限（缺省 2 MiB） */
  maxBytes?: number;
  /** 子会话 */
  subSessions?: readonly HtmlSubSession[];
  /** 附件 */
  attachments?: readonly HtmlAttachment[];
}

/**
 * 生成会话 HTML
 *
 * @param messages 消息
 * @param title 标题
 * @param options 构建选项
 * @returns HTML 文本
 */
export function buildSessionHtml(
  messages: readonly HtmlSessionMessage[],
  title: string,
  options: BuildSessionHtmlOptions = {},
): string {
  const composed = composeSessionHtmlMessages({
    messages,
    subSessions: options.subSessions,
    attachments: options.attachments,
  });
  const plan = planHtmlDocument(composed, title, options.maxBytes ?? HTML_MAX_BYTES);
  return [
    plan.head,
    renderToc(plan.entries),
    plan.entries.map((entry) => renderPlanEntry(entry)).join('\n'),
    buildSizeNotice(plan),
    plan.tail,
  ]
    .filter((part) => part.length > 0)
    .join('\n');
}
