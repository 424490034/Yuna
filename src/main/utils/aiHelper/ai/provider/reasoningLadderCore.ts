// info 模型发现 reasoning 梯度解析：兼容扁平方言（supported_reasoning_levels）与
// info OpenRouter 风格对象形态（reasoning.supported_efforts / default_effort），纯函数无副作用

import type { ThinkingLadderConfig } from '../../../aiRuntime/core/thinkingLadderCore';

// info 合法梯度来源集合（持久化读回时校验）
const REASONING_LADDER_SOURCES: ReadonlySet<string> = new Set([
  'flat',
  'object',
  'native',
  'none',
]);

// info reasoning 梯度来源：flat=扁平方言；object=对象形态；native=仅声明原生推理
export type DiscoveredReasoningLadderSource = 'flat' | 'object' | 'native' | 'none';

// info 发现到的 reasoning 梯度
export interface DiscoveredReasoningLadder {
  // info 可选 effort 梯度（小写归一、去重保序）
  efforts: string[];
  // info 默认 effort
  defaultEffort?: string;
  // info 是否强制必须携带 effort（mandatory）
  requiresEffort: boolean;
  // info 梯度来源
  source: DiscoveredReasoningLadderSource;
}

// info 解析入参为模型列表原始条目（可含嵌套 metadata）
export interface ExtractReasoningLadderInput {
  // info 原始条目
  readonly record: Record<string, unknown>;
}

// info 读取普通对象（数组/null/原始值返回 undefined）
function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

// info 读取字段：嵌套 metadata 优先，其次顶层条目
function pickField(
  record: Record<string, unknown>,
  metadata: Record<string, unknown> | undefined,
  key: string,
): unknown {
  const nested = metadata?.[key];
  return nested !== undefined ? nested : record[key];
}

// info 归一单个 effort（非空字符串去空白转小写）
function normalizeEffort(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : undefined;
}

// info 归一 effort 列表项：字符串直取，对象读取 effort 字段
function normalizeEffortItem(value: unknown): string | undefined {
  if (typeof value === 'string') {
    return normalizeEffort(value);
  }
  const item = asRecord(value);
  return item ? normalizeEffort(item.effort) : undefined;
}

// info 归一 effort 列表（去重保序；非数组/空数组返回 undefined）
function normalizeEffortLevels(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) {
    return undefined;
  }
  const efforts: string[] = [];
  const seen = new Set<string>();
  for (const item of value) {
    const effort = normalizeEffortItem(item);
    if (effort !== undefined && !seen.has(effort)) {
      seen.add(effort);
      efforts.push(effort);
    }
  }
  return efforts.length > 0 ? efforts : undefined;
}

/**
 * 从模型列表原始条目解析 reasoning 梯度：
 * 1) reasoning=false → 不产梯度；
 * 2) 扁平 supported_reasoning_levels 优先于对象 supported_efforts；
 * 3) reasoning=true 且无梯度 → native；
 * 4) reasoning_required=true 映射 requiresEffort。
 * @param input 原始条目
 * @returns 梯度；无梯度/未声明返回 undefined
 */
export function extractDiscoveredReasoningLadder(
  input: ExtractReasoningLadderInput,
): DiscoveredReasoningLadder | undefined {
  const record = input.record;
  const metadata = asRecord(record.metadata);
  const reasoning = pickField(record, metadata, 'reasoning');
  // info 显式关闭推理：不支持也没有梯度
  if (reasoning === false) {
    return undefined;
  }
  const reasoningObject = asRecord(reasoning);
  const requiresEffort = pickField(record, metadata, 'reasoning_required') === true;

  // info 扁平方言优先
  const flatLevels = normalizeEffortLevels(
    pickField(record, metadata, 'supported_reasoning_levels'),
  );
  if (flatLevels) {
    const defaultEffort = normalizeEffort(
      pickField(record, metadata, 'default_reasoning_level'),
    );
    return {
      efforts: flatLevels,
      ...(defaultEffort !== undefined ? { defaultEffort } : {}),
      requiresEffort,
      source: 'flat',
    };
  }

  // info 对象形态（OpenRouter 风格）
  const objectLevels = normalizeEffortLevels(reasoningObject?.supported_efforts);
  if (objectLevels) {
    const defaultEffort = normalizeEffort(reasoningObject?.default_effort);
    return {
      efforts: objectLevels,
      ...(defaultEffort !== undefined ? { defaultEffort } : {}),
      requiresEffort,
      source: 'object',
    };
  }

  // info 仅声明原生推理、未给出梯度
  if (reasoning === true) {
    return { efforts: [], requiresEffort, source: 'native' };
  }
  return undefined;
}

/**
 * 归一持久化读回的 reasoning 梯度（磁盘数据可能残缺；非法整体返回 undefined）。
 * efforts 缺失但有 source 时保留空梯度（native 只声明原生推理）。
 * @param value 原始值
 * @returns 归一梯度；非对象/来源非法返回 undefined
 */
export function normalizeDiscoveredReasoningLadder(
  value: unknown,
): DiscoveredReasoningLadder | undefined {
  // info 仅接受普通对象，其余（数组/原始值/null）整体丢弃
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const efforts = normalizeEffortLevels(record.efforts) ?? [];
  const defaultEffort = normalizeEffort(record.defaultEffort);
  // info 来源非法时按是否有梯度回退，避免旧缓存缺字段导致整条丢弃
  const rawSource = typeof record.source === 'string' ? record.source : '';
  const source = REASONING_LADDER_SOURCES.has(rawSource)
    ? (rawSource as DiscoveredReasoningLadderSource)
    : efforts.length > 0
      ? 'flat'
      : 'native';
  return {
    efforts,
    ...(defaultEffort !== undefined ? { defaultEffort } : {}),
    requiresEffort: record.requiresEffort === true,
    source,
  };
}

/**
 * 将发现梯度适配为思考阶梯配置（不改 06 元数据核心，作为可选适配层供能力消费）。
 * native 无梯度时仍声明 effort 模式（可用档位为空，由消费方降级）。
 * @param ladder 发现梯度
 * @returns 思考阶梯配置；未声明推理返回 undefined
 */
export function toThinkingLadderConfig(
  ladder: DiscoveredReasoningLadder | undefined,
): ThinkingLadderConfig | undefined {
  if (!ladder || ladder.source === 'none') {
    return undefined;
  }
  return {
    mode: 'effort',
    efforts: [...ladder.efforts],
    ...(ladder.defaultEffort !== undefined ? { defaultLevel: ladder.defaultEffort } : {}),
    ...(ladder.requiresEffort ? { requiresEffort: true } : {}),
  };
}

/**
 * 判断模型元数据是否携带可用 reasoning 梯度（native 也算声明）。
 * @param ladder 梯度
 * @returns 是否携带
 */
export function hasDiscoveredReasoningLadder(
  ladder: DiscoveredReasoningLadder | undefined,
): ladder is DiscoveredReasoningLadder {
  return ladder !== undefined;
}
