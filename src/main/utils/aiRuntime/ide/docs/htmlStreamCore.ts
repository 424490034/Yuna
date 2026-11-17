/**
 * 会话 HTML 流式写出
 *
 * 口径：
 * - 先按体积预算规划条目，只驻留单条消息渲染结果；
 * - 头、目录、正文、提示与尾依次写入选定目标，避免整份 HTML 常驻内存；
 * - 输出与字符串构建逐字节一致（含分块间的换行）。
 */

import { utf8ByteLength } from './htmlEscapeCore';
import {
  buildSizeNotice,
  planHtmlDocument,
  renderPlanEntry,
} from './htmlDocumentCore';
import { renderToc } from './htmlRenderCore';
import { composeSessionHtmlMessages } from './htmlSessionCollectCore';
import { HTML_MAX_BYTES, type HtmlSessionMessage } from './htmlSessionCore';

/** 分块写出目标 */
export interface HtmlChunkSink {
  /** 写出一个分块（可返回 Promise） */
  write(chunk: string): unknown;
}

/** 流式写出入参 */
export interface WriteSessionHtmlStreamInput {
  /** 消息 */
  messages: readonly HtmlSessionMessage[];
  /** 标题 */
  title: string;
  /** 写出目标 */
  sink: HtmlChunkSink;
  /** 体积上限（缺省 2 MiB） */
  maxBytes?: number;
}

/** 流式写出结论 */
export interface WriteSessionHtmlStreamResult {
  /** 写出字节数 */
  bytes: number;
  /** 省略条数 */
  omitted: number;
  /** 是否命中体积上限 */
  sizeLimited: boolean;
}

/**
 * 流式写出会话 HTML
 *
 * @param input 写出入参
 * @returns 写出结论
 */
export async function writeSessionHtmlStream(
  input: WriteSessionHtmlStreamInput,
): Promise<WriteSessionHtmlStreamResult> {
  const composed = composeSessionHtmlMessages({ messages: input.messages });
  const plan = planHtmlDocument(composed, input.title, input.maxBytes ?? HTML_MAX_BYTES);
  let bytes = 0;
  let hasPart = false;

  /** 写出分块并累计字节 */
  const emit = async (chunk: string): Promise<void> => {
    if (chunk.length === 0) {
      return;
    }
    bytes += utf8ByteLength(chunk);
    await Promise.resolve(input.sink.write(chunk));
  };

  /** 开始新的大段落（非首段前补换行） */
  const startPart = async (): Promise<void> => {
    if (hasPart) {
      await emit('\n');
    }
    hasPart = true;
  };

  await startPart();
  await emit(plan.head);

  const toc = renderToc(plan.entries);
  if (toc.length > 0) {
    await startPart();
    await emit(toc);
  }

  if (plan.entries.length > 0) {
    await startPart();
    for (let index = 0; index < plan.entries.length; index += 1) {
      if (index > 0) {
        await emit('\n');
      }
      await emit(renderPlanEntry(plan.entries[index]));
    }
  }

  const notice = buildSizeNotice(plan);
  if (notice.length > 0) {
    await startPart();
    await emit(notice);
  }

  await startPart();
  await emit(plan.tail);

  return { bytes, omitted: plan.omitted, sizeLimited: plan.sizeLimited };
}
