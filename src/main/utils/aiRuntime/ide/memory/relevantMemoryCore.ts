/**
 * relevantMemoryCore — 相关性记忆精选核心（洋葱圈纯函数）
 * findRelevantMemories 的启发式打分兜底、正文截断（120 行/12KB）与
 * "Relevant memories" 上下文块组装（块预算 16KB）语义还原
 */

import type { MemoryType } from './memoryTypesCore';
import {
  memoryTypeToWeibullType,
  weibullDecayFactor,
  type WeibullMemoryType,
} from './weibullDecay';
import {
  shouldEvictLowTrust,
  trustWeight,
  type TrustTier,
  type Veracity,
} from './memoryTrustCore';

/** 单条记忆正文行数上限 */
const MEMORY_BODY_MAX_LINES = 120;

/** 单条记忆正文字节上限 */
const MEMORY_BODY_MAX_BYTES = 12 * 1024;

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
  /** 来源可信度分层（frontmatter 透传；缺省 STATED） */
  trustTier?: TrustTier;
  /** 语义可信度（frontmatter 透传；缺省 unknown） */
  veracity?: Veracity;
  /** Weibull 衰减类型覆盖（缺省按记忆类型映射） */
  weibullType?: WeibullMemoryType;
};

/**
 * 启发式打分（确定性）：关键词重合 ×3 + 文件名重合 ×4 + 类型权重 ×2 + Weibull 新鲜度 ×2，
 * 结果再乘写入可信度权重；声明为 false 或 IMPORTED 超龄的低信度记忆直接归零淘汰
 */
export function scoreMemoryCandidate(input: MemoryScoreInput): number {
  const queryTokens = input.query
    .toLowerCase()
    .split(/[^\w\u4e00-\u9fa5]+/)
    .filter((t) => t.length > 1);
  const nameLower = input.name.toLowerCase();
  const nameHits = queryTokens.filter((t) => nameLower.includes(t)).length;
  const trustTier = input.trustTier ?? 'STATED';
  const veracity = input.veracity ?? 'unknown';
  if (shouldEvictLowTrust(trustTier, veracity, input.ageDays)) {
    return 0;
  }
  const weibullType = input.weibullType ?? memoryTypeToWeibullType(input.type);
  const freshness = weibullDecayFactor(input.ageDays * 24, weibullType);
  const base =
    input.keywordHits * 3 +
    nameHits * 4 +
    TYPE_WEIGHTS[input.type] * 2 +
    freshness * 2;
  return base * trustWeight(trustTier, veracity);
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
 * 记忆正文截断（120 行 / 12KB；截断附英文标记，输出语言约定）
 */
export function truncateMemoryBody(content: string): string {
  const lines = content.split('\n');
  let out = lines.slice(0, MEMORY_BODY_MAX_LINES).join('\n');
  if (lines.length > MEMORY_BODY_MAX_LINES) {
    out += `\n... (truncated at ${MEMORY_BODY_MAX_LINES} lines)`;
  }
  if (Buffer.byteLength(out, 'utf8') > MEMORY_BODY_MAX_BYTES) {
    out = `${truncateUtf8Safe(out, MEMORY_BODY_MAX_BYTES)}\n... (truncated at 12KB)`;
  }
  return out;
}

/** Relevant memories 块条目 */
export type RelevantMemoryEntry = {
  name: string;
  content: string;
  /** 文件更新时间（毫秒；注入块展示 updated ISO 时间） */
  mtimeMs?: number;
  /** 展示用相对路径（缺省用 name） */
  relPath?: string;
};

/**
 * 组装 "Relevant memories" 注入块（
 * 引导句 + 逐条「Memory N: 相对路径 (updated ISO)」+ md 围栏；默认无总预算全量注入，
 * 预算仅作为调用方可选兜底）
 */
export function buildRelevantMemoryBlock(
  entries: RelevantMemoryEntry[],
  budgetBytes: number = Number.POSITIVE_INFINITY,
  label: string = 'Relevant memories',
): string {
  if (entries.length === 0) {
    return '';
  }
  const header =
    `## ${label}\n` +
    'The following memory files were selected from persistent memory because they may help with this request.';
  const sections: string[] = [header];
  let used = Buffer.byteLength(header, 'utf8');
  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i];
    const body = truncateMemoryBody(entry.content);
    const rel = entry.relPath ?? entry.name;
    const updated = entry.mtimeMs
      ? ` (updated ${new Date(entry.mtimeMs).toISOString()})`
      : '';
    const section = `### Memory ${i + 1}: ${rel}${updated}\n\`\`\`md\n${body}\n\`\`\``;
    const cost = Buffer.byteLength(section, 'utf8') + 2;
    if (used + cost > budgetBytes) {
      break;
    }
    sections.push(section);
    used += cost;
  }
  return sections.length > 1 ? sections.join('\n\n') : '';
}
