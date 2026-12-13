/**
 * thinkingDisplayCore — 思考展示模式解析（第 05 期流选项 thinkingProgressUpdates）。
 *
 * Anthropic adaptive thinking 支持 display：`updates` 展示模型在工具调用间写的进度更新，
 * `omitted` 隐藏思考摘要。隐藏优先于进度更新；都未开启时返回 undefined（保持 provider 默认）。
 * 纯函数、无 IO，供请求整形层消费。
 */

// info 思考展示模式（Anthropic thinking.display 语义值）
export type ThinkingDisplayMode = 'updates' | 'omitted';

// info 思考展示解析选项
export interface ThinkingDisplayOptions {
  // info 展示工具调用间进度更新而非思考摘要
  thinkingProgressUpdates?: boolean;
  // info 隐藏思考摘要（优先于进度更新）
  hideThinkingSummary?: boolean;
}

// info 解析思考展示模式：隐藏优先，其次进度更新；都未开启返回 undefined
export function resolveThinkingDisplay(
  options: ThinkingDisplayOptions | undefined,
): ThinkingDisplayMode | undefined {
  if (options?.hideThinkingSummary === true) {
    return 'omitted';
  }
  if (options?.thinkingProgressUpdates === true) {
    return 'updates';
  }
  return undefined;
}
