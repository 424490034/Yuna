// info 模型计价共享口径（主进程费用计算与渲染层配置抽屉共用）

/** 加价模式：不加价 / 百分比 / 倍率 / 固定金额 */
export type PriceMarkupMode = 'none' | 'percent' | 'multiplier' | 'fixed';

/** 判定加价模式是否合法 */
export function isPriceMarkupMode(raw: unknown): raw is PriceMarkupMode {
  return raw === 'none' || raw === 'percent' || raw === 'multiplier' || raw === 'fixed';
}

/**
 * 归一化 provider key：去掉平台目录的 `ocp-` 前缀，
 * 使设置页选择的提供商与用量事件里的运行时 providerKey 同源。
 */
export function normalizeProviderKey(raw: string): string {
  return String(raw ?? '').trim().replace(/^ocp-/, '');
}

/**
 * 归一化模型 key：取复合 id 的最后一段。
 * 例如 `custom-x/deepseek-chat` 与 `platform/deepseek-chat` 都归一为 `deepseek-chat`。
 * 以 `/` 结尾的命名空间前缀保持原样，供历史前缀匹配兼容。
 */
export function normalizeModelKey(raw: string): string {
  const text = String(raw ?? '').trim();
  if (!text) {
    return '';
  }
  const slash = text.lastIndexOf('/');
  return slash >= 0 && slash < text.length - 1 ? text.slice(slash + 1) : text;
}

/** 对单个单价应用加价（加价在峰谷价确定后执行） */
export function applyPriceMarkup(
  unit: number,
  mode: PriceMarkupMode | undefined,
  value: number | undefined
): number {
  const amount = typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0;
  if (mode === 'percent') {
    return unit * (1 + amount / 100);
  }
  if (mode === 'multiplier') {
    return unit * amount;
  }
  if (mode === 'fixed') {
    return unit + amount;
  }
  return unit;
}
