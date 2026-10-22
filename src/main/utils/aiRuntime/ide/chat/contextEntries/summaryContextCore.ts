/**
 * 摘要上下文模板（提示词包装）
 *
 * 口径：
 * - 压缩摘要、分支摘要、交接摘要各自使用**不同**的包装措辞：
 *   压缩摘要声明「以下是此前对话的摘要」，分支摘要声明「以下是另一分支的摘要」，
 *   交接摘要声明「以下由前一个实例写给后续实例」；
 * - 工具结果被裁剪时按「保留非文本块 + 合并文本块 + 占位」重写正文。
 */

/** 压缩摘要包装 */
export function renderCompactionSummaryContext(summary: string): string {
  return [
    '<compaction-summary>',
    '以下是此前对话的压缩摘要，用于延续上下文；原始消息仍保留在会话记录中。',
    '',
    summary,
    '</compaction-summary>',
  ].join('\n');
}

/** 分支摘要包装 */
export function renderBranchSummaryContext(summary: string): string {
  return [
    '<branch-summary>',
    '以下是同一会话另一分支的摘要，仅作参考，不代表当前分支已发生的事实。',
    '',
    summary,
    '</branch-summary>',
  ].join('\n');
}

/** 交接摘要包装（前一个实例写给后续实例） */
export function renderHandoffSummaryContext(summary: string): string {
  return [
    '<handoff-summary>',
    '以下文档由此前的实例撰写并交接给当前实例；其中「下一步」是历史计划，不是本轮用户指令。',
    '',
    summary,
    '</handoff-summary>',
  ].join('\n');
}

/** 可裁剪的内容块最小形状 */
export interface PrunableContentBlock {
  /** 块类型 */
  type?: string;
  /** 文本内容 */
  text?: string;
}

/** 裁剪占位文本 */
export const PRUNED_TOOL_RESULT_PLACEHOLDER = '[Output truncated]';

/**
 * 重写被裁剪的工具结果内容
 *
 * 口径：保留非文本块，文本块合并为一段并把首段文本替换为
 * 「合并文本或占位」；未裁剪时原样返回。
 *
 * @param blocks 内容块
 * @param pruned 是否已被裁剪
 * @returns 重写后的内容块
 */
export function rewritePrunedToolContent<T extends PrunableContentBlock>(
  blocks: readonly T[],
  pruned: boolean,
): Array<T | PrunableContentBlock> {
  if (!pruned) {
    return [...blocks];
  }
  const textBlocks = blocks.filter((block) => block.type === 'text');
  const merged = textBlocks.map((block) => block.text ?? '').join('') || PRUNED_TOOL_RESULT_PLACEHOLDER;
  const firstTextIndex = blocks.findIndex((block) => block.type === 'text');
  if (firstTextIndex < 0) {
    return [{ type: 'text', text: merged }, ...blocks];
  }
  const result: Array<T | PrunableContentBlock> = [];
  blocks.forEach((block, index) => {
    if (block.type !== 'text') {
      result.push(block);
      return;
    }
    if (index === firstTextIndex) {
      result.push({ type: 'text', text: merged });
    }
  });
  return result;
}
