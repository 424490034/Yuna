// info 模型发现 reasoning 梯度解析：兼容扁平方言（supported_reasoning_levels）与
// info OpenRouter 风格对象形态（reasoning.supported_efforts / default_effort），纯函数无副作用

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
 * 判断模型元数据是否携带可用 reasoning 梯度（native 也算声明）。
 * @param ladder 梯度
 * @returns 是否携带
 */
export function hasDiscoveredReasoningLadder(
  ladder: DiscoveredReasoningLadder | undefined,
): ladder is DiscoveredReasoningLadder {
  return ladder !== undefined;
}
