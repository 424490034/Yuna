/**
 * webExtractTask — 可在主线程或 worker 线程执行的正文提取任务
 *
 * 只做纯本地提取（站点规则/Readability/基础清洗/纯文本），远端提取器仍由主线程编排；
 * 提取完成后按 URL 选择器切片，再按输出预算截断，避免大正文回传序列化。
 */
import type { ReaderChainResult } from './readerChainCore';
import { extractWithLocalReaderChain } from './readerPipeline';
import { sliceUrlBody, type UrlReadSelector } from './urlReadSelectorCore';
import type { ExtractMode } from '../utils/webFetchUtils';

// 正文输出预算下限
const MIN_EXTRACT_MAX_CHARS = 1;

// 提取任务入参
export interface WebExtractTaskRequest {
  // 目标页面地址（站点规则与相对链接基准）
  url: string;
  // 页面 HTML
  html: string;
  // 提取模式
  extractMode: ExtractMode;
  // 是否启用 Readability
  readabilityEnabled: boolean;
  // 是否启用站点特化规则
  siteReadersEnabled: boolean;
  // 输出字符预算（切片后截断）
  maxChars: number;
  // URL 尾部行范围/原始选择器
  selector: UrlReadSelector;
  // 流式提取得到的正文（可选，作为基础清洗级复用）
  streamText?: string;
  // 流式提取得到的标题
  streamTitle?: string;
}

// 提取任务结果（附带选择器命中行数）
export interface WebExtractTaskResult extends ReaderChainResult {
  // 选择器命中行数
  selectedLines: number;
}

// 归一输出预算
function resolveTaskMaxChars(value: number): number {
  if (!Number.isFinite(value)) {
    return MIN_EXTRACT_MAX_CHARS;
  }
  return Math.max(MIN_EXTRACT_MAX_CHARS, Math.floor(value));
}

// 按选择器切片并限制输出长度
function boundTaskResult(
  result: ReaderChainResult,
  selector: UrlReadSelector,
  maxChars: number,
): WebExtractTaskResult {
  // info none/raw 无需按行切片，直接按预算截断
  if (selector.kind === 'none' || selector.kind === 'raw') {
    return {
      ...result,
      text: result.text.length > maxChars ? result.text.slice(0, maxChars) : result.text,
      selectedLines: 0,
    };
  }
  const sliced = sliceUrlBody(result.text, selector);
  return {
    ...result,
    text: sliced.text.length > maxChars ? sliced.text.slice(0, maxChars) : sliced.text,
    selectedLines: sliced.selectedLines,
  };
}

/**
 * 执行正文提取任务（主线程与 worker 共用）。
 * @param request 提取任务入参
 * @returns 选择器切片并裁剪后的提取结果
 */
export async function runWebExtractTask(
  request: WebExtractTaskRequest,
): Promise<WebExtractTaskResult> {
  const maxChars = resolveTaskMaxChars(request.maxChars);
  const result = await extractWithLocalReaderChain({
    url: request.url,
    html: request.html,
    extractMode: request.extractMode,
    readabilityEnabled: request.readabilityEnabled,
    siteReadersEnabled: request.siteReadersEnabled,
    ...(request.streamText ? { streamText: request.streamText } : {}),
    ...(request.streamTitle ? { streamTitle: request.streamTitle } : {}),
  });
  return boundTaskResult(result, request.selector, maxChars);
}
