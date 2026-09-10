/**
 * relevantMemoryCore — 相关性记忆精选核心（洋葱圈纯函数）
 * 基准：原版 findRelevantMemories 的启发式打分兜底、正文截断（120 行/12KB）与
 * "Relevant memories" 上下文块组装（块预算 16KB）语义还原
 */

import type { MemoryType } from './memoryTypesCore';

/** 单条记忆正文行数上限 */
const MEMORY_BODY_MAX_LINES = 120;

/** 单条记忆正文字节上限 */
const MEMORY_BODY_MAX_BYTES = 12 * 1024;

/** Relevant memories 块总预算（字节） */
export const RELEVANT_MEMORY_BLOCK_BUDGET_BYTES = 16 * 1024;

/** 类型权重（user 最高：用户级记忆长期有效） */
const TYPE_WEIGHTS: Record<MemoryType, number> = {
  user: 3,
  feedback: 2.5,
  project: 2,
  reference: 1.5,
  session: 1,
};

/** 打分入参 */
export type MemoryScoreInput = {
  query: string;
  name: string;
  type: MemoryType;
  ageDays: number;
  /** 查询与描述/正文的关键词重合数 */
  keywordHits: number;
};

/**
 * 启发式打分（确定性）：关键词重合 ×3 + 文件名重合 ×4 + 类型权重 ×2 − 新鲜度衰减
 */
export function scoreMemoryCandidate(input: MemoryScoreInput): number {
  const queryTokens = input.query
    .toLowerCase()
    .split(/[^\w\u4e00-\u9fa5]+/)
    .filter((t) => t.length > 1);
  const nameLower = input.name.toLowerCase();
  const nameHits = queryTokens.filter((t) => nameLower.includes(t)).length;
  const freshnessDecay = Math.min(input.ageDays, 365) / 365;
  return (
    input.keywordHits * 3 +
    nameHits * 4 +
    TYPE_WEIGHTS[input.type] * 2 -
    freshnessDecay * 2
  );
}

/**
 * UTF-8 字节安全截断：按字节上限截取并回退到最近完整字符边界（避免多字节序列中间切断产生 U+FFFD）
 */
export function truncateUtf8Safe(content: string, maxBytes: number): string {
  if (Buffer.byteLength(content, 'utf8') <= maxBytes) {
    return content;
  }
  const buf = Buffer.from(content, 'utf8');
  let end = maxBytes;
  // info 最多回退 3 字节：跳过落在多字节序列中间的尾字节（UTF-8 首字节特征 0b11xxxxxx / 0b0xxxxxxx）
  while (end > 0 && (buf[end] & 0xc0) === 0x80) {
    end -= 1;
  }
  return buf.subarray(0, end).toString('utf8');
}

/**
 * 记忆正文截断（120 行 / 12KB；截断附警告行）
 */
export function truncateMemoryBody(content: string): string {
  const lines = content.split('\n');
  let out = lines.slice(0, MEMORY_BODY_MAX_LINES).join('\n');
  if (lines.length > MEMORY_BODY_MAX_LINES) {
    out += `\n…（正文超 ${MEMORY_BODY_MAX_LINES} 行已截断）`;
  }
  if (Buffer.byteLength(out, 'utf8') > MEMORY_BODY_MAX_BYTES) {
    out = `${truncateUtf8Safe(out, MEMORY_BODY_MAX_BYTES)}\n…（正文超 12KB 已截断）`;
  }
  return out;
}

/** Relevant memories 块条目 */
export type RelevantMemoryEntry = { name: string; content: string };

/**
 * 组装 "Relevant memories" 注入块（逐条截断；总量超预算时按序丢弃后续条目）
 */
export function buildRelevantMemoryBlock(
  entries: RelevantMemoryEntry[],
  budgetBytes: number = RELEVANT_MEMORY_BLOCK_BUDGET_BYTES,
): string {
  if (entries.length === 0) {
    return '';
  }
  const sections: string[] = ['#### Relevant memories', ''];
  let used = Buffer.byteLength(sections.join('\n'), 'utf8');
  for (const entry of entries) {
    const body = truncateMemoryBody(entry.content);
    const section = `【${entry.name}】\n${body}`;
    const cost = Buffer.byteLength(section, 'utf8') + 2;
    if (used + cost > budgetBytes) {
      break;
    }
    sections.push(section);
    used += cost;
  }
  return sections.length > 2 ? sections.join('\n\n') : '';
}
