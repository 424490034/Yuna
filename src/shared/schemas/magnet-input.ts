/** 裸 infoHash 长度（40 位十六进制） */
const BARE_INFO_HASH = /^[0-9a-f]{40}$/i;

/** v1 infoHash 长度（40 位十六进制或 32 位 Base32） */
const V1_INFO_HASH = /^(?:[0-9a-f]{40}|[a-z2-7]{32})$/i;

/** v2 多哈希标识 */
const V2_MULTIHASH = /^urn:btmh:[0-9a-f]{8,}$/i;

/** v1 哈希标识 */
const V1_URN = /^urn:btih:/i;

/** 磁力标识 */
export type MagnetIdentity =
  | { kind: 'v1'; hash: string }
  | { kind: 'v2'; hash: string };

/**
 * 将裸 infoHash 转换为磁力链接
 * @param input 原始输入
 * @returns 磁力链接或 null
 */
export const infoHashToMagnetUri = (input: string): string | null => {
  const value = input.trim();
  if (!BARE_INFO_HASH.test(value)) {
    return null;
  }
  return `magnet:?xt=urn:btih:${value.toLowerCase()}`;
};

/**
 * 解析磁力链接的哈希标识
 * 同时存在 v1 与 v2 时按 v1 处理，仅 v2 时返回 v2
 * @param raw 磁力链接
 * @returns 哈希标识或 null
 */
export const parseMagnetIdentity = (raw: string): MagnetIdentity | null => {
  if (!/^magnet:\?/i.test(raw)) {
    return null;
  }
  let params: URLSearchParams;
  try {
    params = new URLSearchParams(raw.slice('magnet:?'.length));
  } catch {
    return null;
  }
  const topics = params.getAll('xt');
  let v2Hash: string | null = null;
  for (const topic of topics) {
    if (V1_URN.test(topic)) {
      const hash = topic.replace(V1_URN, '');
      if (V1_INFO_HASH.test(hash)) {
        return { kind: 'v1', hash };
      }
      continue;
    }
    if (V2_MULTIHASH.test(topic)) {
      v2Hash = topic;
    }
  }
  return v2Hash ? { kind: 'v2', hash: v2Hash } : null;
};

/**
 * 逐行展开裸 infoHash，保留空行与无法识别的内容
 * @param input 多行输入
 * @returns 展开后的多行文本
 */
export const normalizeMagnetInputLines = (input: string): string =>
  input
    .split('\n')
    .map((line) => infoHashToMagnetUri(line) ?? line)
    .join('\n');
