/** 全部为零的默认模型费用常量，用于初始化或兜底 */
export const PI_AI_MODEL_ZERO_COST = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
} as const;

/** AI 模型的各项费用费率 */
export type PiAiModelCostRates = {
  /** 输入 token 单价 */
  input: number;
  /** 输出 token 单价 */
  output: number;
  /** 缓存读取单价 */
  cacheRead: number;
  /** 缓存写入单价 */
  cacheWrite: number;
};

/**
 * 将任意输入规范化为有效的模型费用费率对象
 * 对缺失或非法的数值字段用 0 填充
 * @param existing - 待规范化的费用数据，可能为任意类型
 * @returns 所有字段均为有效有限数字的费用费率对象
 */
export function normalizePiAiModelCost(existing: unknown): PiAiModelCostRates {
  // 输入不是有效对象时返回全零默认值
  if (!existing || typeof existing !== 'object') {
    return { ...PI_AI_MODEL_ZERO_COST };
  }

  const record = existing as Record<string, unknown>;

  /** 从未知值中提取有效有限数字，非法值兜底为 0 */
  const num = (value: unknown) =>
    typeof value === 'number' && Number.isFinite(value) ? value : 0;

  return {
    input: num(record.input),
    output: num(record.output),
    cacheRead: num(record.cacheRead),
    cacheWrite: num(record.cacheWrite),
  };
}

/**
 * 构建一个 models.json 中的模型条目对象
 * 默认使用 id 作为 name，费用初始化为零
 * @param id - 模型唯一标识
 * @param name - 模型显示名称，默认与 id 相同
 * @returns 包含 id、name 和默认费用的模型条目
 */
export function piAiModelsJsonModelEntry(
  id: string,
  name: string = id,
): { id: string; name: string; cost: PiAiModelCostRates } {
  return { id, name, cost: normalizePiAiModelCost(undefined) };
}
