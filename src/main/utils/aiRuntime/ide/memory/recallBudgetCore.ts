/**
 * recallBudgetCore — 召回 token 预算（洋葱圈纯函数）
 * 由「行数/字节截断」升级为「token 预算丢尾」：按顺序累计条目 token 成本，
 * 超出预算的尾部条目整条丢弃（保留高分条目，避免注入块挤占上下文）。
 */

/** 默认召回 token 预算（与注入块总预算同量级） */
export const DEFAULT_RECALL_TOKEN_BUDGET = 4000;

/** 拉丁字符每 token 估算字符数 */
const CHARS_PER_TOKEN = 4;

/**
 * 文本 token 估算（确定性启发式）：
 * CJK 字符按 1 token/字，其余字符按 4 字符/token 向上取整
 */
export function estimateTokens(text: string): number {
  if (!text) {
    return 0;
  }
  let cjk = 0;
  let other = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    // info CJK 统一表意文字与常用标点按单 token 计
    if (
      (code >= 0x3000 && code <= 0x9fff) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjk += 1;
    } else {
      other += 1;
    }
  }
  return cjk + Math.ceil(other / CHARS_PER_TOKEN);
}

/** 条目正文预算（token） */
export interface RecallBudgetItem {
  name: string;
  content: string;
  relPath?: string;
  mtimeMs?: number;
}

/**
 * 单条记忆注入成本（token；含标题行与 md 围栏，与注入块口径一致）
 * index 为条目在块内的序号（从 1 开始）
 */
export function estimateMemoryEntryTokens(
  entry: RecallBudgetItem,
  index: number,
  truncatedBody: string,
): number {
  const rel = entry.relPath ?? entry.name;
  const updated = entry.mtimeMs
    ? ` (updated ${new Date(entry.mtimeMs).toISOString()})`
    : '';
  const section = `### Memory ${index}: ${rel}${updated}\n\`\`\`md\n${truncatedBody}\n\`\`\``;
  return estimateTokens(section) + 2;
}

/** 预算内条目选择结果 */
export interface RecallBudgetSelection<T> {
  /** 预算内保留的条目（保持原顺序） */
  kept: T[];
  /** 因预算丢弃的条目数 */
  dropped: number;
  /** 实际消耗 token */
  usedTokens: number;
}

/**
 * 按 token 预算丢尾：顺序累计成本，首个超预算条目触发整体截断（其后条目一并丢弃）
 * budget 非有限正数时不截断
 */
export function applyRecallTokenBudget<T>(
  items: readonly T[],
  budget: number,
  tokensOf: (item: T, index: number) => number,
): RecallBudgetSelection<T> {
  if (!Number.isFinite(budget) || budget <= 0) {
    return { kept: [...items], dropped: 0, usedTokens: 0 };
  }
  const kept: T[] = [];
  let used = 0;
  for (let index = 0; index < items.length; index += 1) {
    const cost = Math.max(0, tokensOf(items[index], index + 1));
    if (used + cost > budget) {
      return { kept, dropped: items.length - kept.length, usedTokens: used };
    }
    kept.push(items[index]);
    used += cost;
  }
  return { kept, dropped: 0, usedTokens: used };
}
