import { localized, t } from '../../i18n';
import { getByteUnitBase } from '../../utils/byteUnits';

/** 分片大小选项卡 */
export const PIECE_LENGTH_OPTIONS: ReadonlyArray<{
  /** 选项值 */
  value: string;
  /** 展示文案 */
  label: string;
}> = localized([
  { value: 'auto', label: "Auto" },
  ...[16, 32, 64, 128, 256, 512, 1024, 2048, 4096, 8192, 16384].map((kib) => ({
    value: String(kib * 1024),
    label: `${kib} KiB`,
  })),
]);

/**
 * 按行拆分并去除空白
 * @param value 原始文本
 * @returns 行列表
 */
export const splitLines = (value: string): string[] =>
  value
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

/**
 * 格式化字节数
 * @param bytes 字节数
 * @returns 可读文本
 */
export const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const base = getByteUnitBase();
  const units = base === 1024
    ? ['B', 'KiB', 'MiB', 'GiB', 'TiB']
    : ['B', 'KB', 'MB', 'GB', 'TB'];
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(base)),
  );
  const value = bytes / base ** index;
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
};

/**
 * 计算百分比
 * @param processed 已处理
 * @param total 总量
 * @returns 0-100 百分比
 */
export const percentOf = (processed: number, total: number): number => {
  if (total <= 0) {
    return processed > 0 ? 100 : 0;
  }
  return Math.min(100, Math.max(0, (processed / total) * 100));
};

/**
 * 读取错误信息
 * @param error 错误对象
 * @returns 错误文案
 */
export const getErrorMessage = (error: unknown): string => {
  if (typeof error === 'object' && error !== null) {
    const record = error as {
      response?: { data?: { message?: unknown } };
      message?: unknown;
    };
    const serverMessage = record.response?.data?.message;
    if (typeof serverMessage === 'string' && serverMessage) {
      return serverMessage;
    }
    if (typeof record.message === 'string' && record.message) {
      return record.message;
    }
  }
  return t("Operation failed");
};
