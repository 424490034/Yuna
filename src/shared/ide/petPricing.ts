// info 模型计价共享口径（主进程费用计算与渲染层配置抽屉共用）

/** 计价币种（全局统计币种与单条价目录入币种共用） */
export type PriceCurrency = 'USD' | 'CNY';

/** 默认全局币种（美元） */
export const DEFAULT_PRICING_CURRENCY: PriceCurrency = 'USD';

/** 默认汇率：1 USD = 6.6693 CNY（反向 0.1499 由倒数四舍五入得到） */
export const DEFAULT_USD_TO_CNY = 6.6693;

/** 汇率展示小数位（双向汇率输入框统一 4 位） */
export const PRICE_RATE_FRACTION_DIGITS = 4;

/** 加价模式：不加价 / 百分比 / 倍率 / 固定金额 */
export type PriceMarkupMode = 'none' | 'percent' | 'multiplier' | 'fixed';

/** 判定币种是否合法 */
export function isPriceCurrency(raw: unknown): raw is PriceCurrency {
  return raw === 'USD' || raw === 'CNY';
}

/** 归一化币种（非法值回落美元） */
export function normalizePriceCurrency(raw: unknown): PriceCurrency {
  return isPriceCurrency(raw) ? raw : DEFAULT_PRICING_CURRENCY;
}

/** 归一化美元兑人民币汇率（非法值回落默认；允许 0 表示未配置） */
export function normalizeUsdToCny(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw) || raw < 0) {
    return DEFAULT_USD_TO_CNY;
  }
  return raw;
}

/** 由美元兑人民币汇率派生人民币兑美元汇率（未配置返回 0） */
export function cnyToUsdRate(usdToCny: number): number {
  const rate = normalizeUsdToCny(usdToCny);
  return rate > 0 ? 1 / rate : 0;
}

/**
 * 金额跨币种换算
 * @param amount 原币种金额
 * @param from 原币种
 * @param to 目标币种
 * @param usdToCny 1 USD = ? CNY（<=0 表示未配置）
 * @returns 目标币种金额；同币种原样返回，未配置汇率返回 0
 */
export function convertPriceAmount(
  amount: number,
  from: PriceCurrency,
  to: PriceCurrency,
  usdToCny: number
): number {
  if (!Number.isFinite(amount) || amount === 0 || from === to) {
    return Number.isFinite(amount) ? amount : 0;
  }
  const rate = normalizeUsdToCny(usdToCny);
  if (rate <= 0) {
    return 0;
  }
  return from === 'USD' ? amount * rate : amount / rate;
}

/** 币种符号（金额展示统一使用） */
export function priceCurrencySymbol(currency: PriceCurrency): string {
  return currency === 'CNY' ? '¥' : '$';
}

/** 判定加价模式是否合法 */
export function isPriceMarkupMode(raw: unknown): raw is PriceMarkupMode {
  return raw === 'none' || raw === 'percent' || raw === 'multiplier' || raw === 'fixed';
}

/**
 * 归一化 provider key：去掉平台目录的 `ocp-` 前缀，
 * 使设置页选择的提供商与用量事件里的运行时 providerKey 同口径。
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
