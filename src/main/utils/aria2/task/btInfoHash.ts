/** base32 字母表 */
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/**
 * base32 字符串转十六进制
 * @param value 32 位 base32 字符串
 * @returns 40 位十六进制字符串或空
 */
const base32ToHex = (value: string): string | null => {
  const normalized = value.toUpperCase();
  let bits = 0;
  let accumulator = 0;
  const bytes: number[] = [];
  for (const char of normalized) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index < 0) {
      return null;
    }
    accumulator = (accumulator << 5) | index;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((accumulator >>> bits) & 0xff);
    }
  }
  if (bytes.length !== 20) {
    return null;
  }
  return bytes.map((byte) => byte.toString(16).padStart(2, '0')).join('');
};

/**
 * 规范化 BitTorrent info hash
 * @param value 原始 hash
 * @returns 40 位小写十六进制字符串或空
 */
export const normalizeBtInfoHash = (value: string): string | null => {
  const trimmed = value.trim();
  if (/^[a-f0-9]{40}$/i.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^[a-z2-7]{32}$/i.test(trimmed)) {
    return base32ToHex(trimmed);
  }
  return null;
};

/**
 * 从磁力链接提取 info hash
 * 仅接受 v1 btih，v2 btmh 不参与 BT 去重
 * @param uri 磁力链接
 * @returns info hash 或空
 */
export const extractMagnetInfoHash = (uri: string): string | null => {
  if (!/^magnet:\?/i.test(uri.trim())) {
    return null;
  }
  const queryIndex = uri.indexOf('?');
  if (queryIndex < 0) {
    return null;
  }
  const params = new URLSearchParams(uri.slice(queryIndex + 1));
  for (const topic of params.getAll('xt')) {
    if (!/^urn:btih:/i.test(topic)) {
      continue;
    }
    const normalized = normalizeBtInfoHash(topic.slice('urn:btih:'.length));
    if (normalized) {
      return normalized;
    }
  }
  return null;
};

/**
 * 规范化文件选择序号
 * @param values 原始序号
 * @returns 去重并升序排列的序号
 */
export const normalizeSelection = (values: readonly number[]): number[] =>
  [...new Set(values)].sort((left, right) => left - right);

/**
 * 判断两组文件选择是否一致
 * @param left 左侧选择
 * @param right 右侧选择
 * @returns 是否一致
 */
export const selectionsEqual = (
  left: readonly number[],
  right: readonly number[],
): boolean =>
  left.length === right.length &&
  left.every((value, index) => value === right[index]);

/**
 * 解析 aria2 select-file 选项
 * 支持逗号分隔的单个序号与闭区间
 * @param value 选项值
 * @returns 文件序号列表
 */
export const parseSelectFileOption = (
  value: string | undefined,
): number[] => {
  if (!value) {
    return [];
  }
  const result: number[] = [];
  for (const part of value.split(',')) {
    const trimmed = part.trim();
    if (!trimmed) {
      continue;
    }
    const range = trimmed.match(/^(\d+)-(\d+)$/);
    if (range) {
      const start = Number(range[1]);
      const end = Number(range[2]);
      if (Number.isFinite(start) && Number.isFinite(end) && start <= end) {
        for (let index = start; index <= end; index += 1) {
          result.push(index);
        }
      }
      continue;
    }
    const single = Number(trimmed);
    if (Number.isFinite(single) && single > 0) {
      result.push(single);
    }
  }
  return normalizeSelection(result);
};
