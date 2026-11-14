/** 容量单位倍数 */
const SIZE_UNITS: Record<string, number> = {
  '': 1,
  K: 1024,
  M: 1024 ** 2,
  G: 1024 ** 3,
  T: 1024 ** 4,
};

/**
 * 解析配置中的数值
 * aria2 会返回 64M、1M 等带单位字符串，统一转换为字节数
 * @param value 原始配置值
 * @returns 数值，无法解析时返回空字符串
 */
export const parseConfigNumber = (value: unknown): number | '' => {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : '';
  }
  if (typeof value !== 'string') {
    return '';
  }

  const matched = /^([0-9]+(?:\.[0-9]+)?)\s*([KMGT]?)(?:I?B)?$/i.exec(
    value.trim(),
  );
  if (!matched) {
    return '';
  }

  const amount = Number(matched[1]);
  if (!Number.isFinite(amount)) {
    return '';
  }
  const unit = matched[2].toUpperCase();
  return Math.round(amount * (SIZE_UNITS[unit] ?? 1));
};
