import { deadline } from '@deepseek-ai/dsh-timeout';

import type { SegmentKeyFetcher } from '../mediaDownload/segmentDecryptor';

/** 密钥请求超时（毫秒） */
const KEY_TIMEOUT_MS = 30_000;

/**
 * 创建 AES-128 密钥抓取器
 * @param headers 透传请求头
 * @param maxBytes 密钥最大字节
 * @returns 密钥抓取器
 */
export const createMediaKeyFetcher = (
  headers: Record<string, string>,
  maxBytes: number,
): SegmentKeyFetcher => async (uri: string): Promise<Buffer> => {
  const requestDeadline = deadline(undefined, KEY_TIMEOUT_MS, 'MEDIA_KEY_FETCH_TIMEOUT');
  try {
    const response = await fetch(uri, {
      headers,
      cache: 'no-store',
      signal: requestDeadline.signal,
    });
    if (!response.ok) {
      throw new Error(`AES-128 密钥请求失败（${response.status}）`);
    }
    const declared = Number(response.headers.get('content-length') ?? 0);
    if (declared > maxBytes) {
      throw new Error('AES-128 密钥超出大小限制');
    }
    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length > maxBytes) {
      throw new Error('AES-128 密钥超出大小限制');
    }
    return buffer;
  } finally {
    requestDeadline[Symbol.dispose]();
  }
};
