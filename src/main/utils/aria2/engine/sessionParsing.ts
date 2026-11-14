import type { EngineSessionEntry } from './types';

/** 会话 GID 正则 */
export const GID_PATTERN = /^[0-9a-f]{16}$/i;

/**
 * 解码 base32 字符串
 * @param input base32 文本
 * @returns 十六进制字符串或 null
 */
const decodeBase32 = (input: string): string | null => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const char of input.toUpperCase()) {
    const index = alphabet.indexOf(char);
    if (index < 0) {
      return null;
    }
    bits += index.toString(2).padStart(5, '0');
  }
  const bytes: number[] = [];
  for (let offset = 0; offset + 8 <= bits.length; offset += 8) {
    bytes.push(Number.parseInt(bits.slice(offset, offset + 8), 2));
  }
  return bytes.length === 20 ? Buffer.from(bytes).toString('hex') : null;
};

/**
 * 提取磁力链接 info hash
 * @param source 资源行
 * @returns 40 位十六进制 info hash 或 null
 */
export const extractMagnetInfoHash = (source: string): string | null => {
  if (!source.trim().toLowerCase().startsWith('magnet:?')) {
    return null;
  }
  const query = source.trim().slice('magnet:?'.length);
  const xt = new URLSearchParams(query)
    .getAll('xt')
    .find((item) => item.toLowerCase().startsWith('urn:btih:'));
  if (!xt) {
    return null;
  }
  const value = xt.slice('urn:btih:'.length).trim();
  if (/^[a-f0-9]{40}$/i.test(value)) {
    return value.toLowerCase();
  }
  if (/^[a-z2-7]{32}$/i.test(value)) {
    return decodeBase32(value);
  }
  return null;
};

/**
 * 解析文本会话
 * @param text 会话内容
 * @returns 会话条目
 */
export const parseSessionEntries = (text: string): EngineSessionEntry[] => {
  const entries: EngineSessionEntry[] = [];
  let current: EngineSessionEntry | null = null;

  const flush = () => {
    if (current) {
      entries.push(current);
      current = null;
    }
  };

  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (!/^\s/.test(line)) {
      flush();
      current = {
        source: line,
        options: [],
        gid: null,
        infoHash: extractMagnetInfoHash(line),
        paused: false,
      };
      continue;
    }
    if (!current) {
      current = {
        source: '',
        options: [],
        gid: null,
        infoHash: null,
        paused: false,
      };
    }
    current.options.push(line);
    const option = line.trim();
    if (option.startsWith('gid=')) {
      const value = option.slice('gid='.length);
      current.gid = GID_PATTERN.test(value) ? value.toLowerCase() : null;
    } else if (option === 'pause=true') {
      current.paused = true;
    }
  }
  flush();
  return entries;
};

/**
 * 序列化会话条目
 * @param entries 会话条目
 * @returns 会话文本
 */
export const serializeSessionEntries = (
  entries: EngineSessionEntry[],
): string =>
  entries
    .map((entry) => `${entry.source}\n${entry.options.join('\n')}\n`)
    .join('\n');
