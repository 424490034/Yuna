/**
 * agentTypeCore — 统计/成本代理来源归一（纯函数，无 IO）
 *
 * 口径：
 * - 仅接受已定义类型（main/subagent/advisor）；
 * - 大小写与空白按用途名既有规范处理（去首尾空白 + 小写）；
 * - 未知/空值统一归入 unknown，避免脏类型污染聚合；
 * - 非空未知原始文本保留用于诊断，不丢弃来源信息。
 */

/** 已定义代理来源（不含未知归并桶） */
export type KnownAgentType = 'main' | 'subagent' | 'advisor';

/** 代理来源维度：主代理 / 子代理 / 顾问 / 未知（脏值统一归并） */
export type AgentType = KnownAgentType | 'unknown';

/** 代理来源归一结果（保留原始文本用于诊断） */
export interface NormalizedAgentType {
  /** 归一后的代理来源（未知/空值统一为 unknown） */
  agentType: AgentType;
  /** 原始文本（仅归一为 unknown 且原始值非空时保留） */
  raw?: string;
}

/**
 * 归一代理来源取值
 *
 * 已定义类型按去空白 + 小写匹配；未知/空值统一为 unknown，
 * 非空未知原始文本保留用于诊断。
 *
 * @param value 外部读取的未知值
 * @returns 归一结果（含需诊断的原始文本）
 */
export function normalizeAgentTypeValue(value: unknown): NormalizedAgentType {
  if (typeof value === 'string') {
    const raw = value.trim();
    const normalized = raw.toLowerCase();
    // info 已定义类型（含归一后的未知桶）不保留原始文本
    if (
      normalized === 'main' ||
      normalized === 'subagent' ||
      normalized === 'advisor' ||
      normalized === 'unknown'
    ) {
      return { agentType: normalized };
    }
    // info 非空未知值保留原始文本，便于诊断脏类型来源
    if (raw) {
      return { agentType: 'unknown', raw };
    }
  }
  return { agentType: 'unknown' };
}

/**
 * 归一代理来源类型
 *
 * @param value 外部读取的未知值
 * @returns 已定义类型或 unknown
 */
export function normalizeAgentType(value: unknown): AgentType {
  return normalizeAgentTypeValue(value).agentType;
}
