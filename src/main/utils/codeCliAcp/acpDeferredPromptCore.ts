// info ACP 跨 prompt 后台结果合并纯核心：合并为前置文本块并去重空结果

import type { AcpPromptBlock } from '../../../shared/types/codeCliAcp';

/**
 * 合并暂存后台结果与本次用户 prompt
 *
 * 口径：结果文本作为前置块交给下一轮（模型可见），用户输入保持原块顺序；
 * 空文本丢弃，重复文本只保留一份（同一结果多次合并不重复注入）。
 *
 * @param blocks 本次用户 prompt 块
 * @param deferredTexts 暂存后台结果文本
 * @returns 合并后的 prompt 块
 */
export function mergeAcpDeferredPromptBlocks(
  blocks: readonly AcpPromptBlock[],
  deferredTexts: readonly string[],
): AcpPromptBlock[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const raw of deferredTexts) {
    const text = typeof raw === 'string' ? raw.trim() : '';
    if (!text || seen.has(text)) {
      continue;
    }
    seen.add(text);
    merged.push(text);
  }
  if (merged.length === 0) {
    return [...blocks];
  }
  return [{ type: 'text', text: merged.join('\n\n') }, ...blocks];
}
