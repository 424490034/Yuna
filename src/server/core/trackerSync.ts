import { HttpError } from './errors';
import { parseTrackerText } from './settings';

/** Tracker 源请求超时（毫秒） */
const TRACKER_SYNC_TIMEOUT_MS = 10000;

/** Tracker 源响应上限（字节） */
const MAX_TRACKER_RESPONSE_BYTES = 1024 * 1024;

/**
 * 校验 Tracker 源地址，仅允许 http/https
 * @param raw 原始地址
 * @returns 归一化后的地址
 */
const normalizeSourceUrl = (raw: string): string => {
  const value = raw.trim();
  if (!value) {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 源地址不能为空');
  }

  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 源地址格式错误：${value}`,
    );
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new HttpError(
      400,
      'INVALID_TRACKER_URL',
      `Tracker 源仅支持 http/https：${parsed.protocol}`,
    );
  }
  if (!parsed.hostname) {
    throw new HttpError(400, 'INVALID_TRACKER_URL', 'Tracker 源地址缺少主机名');
  }
  return parsed.toString();
};

/**
 * 读取响应文本并限制大小
 * @param response 响应对象
 * @returns 响应文本
 */
const readLimitedText = async (response: Response): Promise<string> => {
  if (!response.body) {
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_TRACKER_RESPONSE_BYTES) {
      throw new HttpError(
        400,
        'TRACKER_LIST_TOO_LARGE',
        'Tracker 源响应超过 1MB 上限',
      );
    }
    return text;
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    if (!value) {
      continue;
    }
    total += value.byteLength;
    if (total > MAX_TRACKER_RESPONSE_BYTES) {
      await reader.cancel();
      throw new HttpError(
        400,
        'TRACKER_LIST_TOO_LARGE',
        'Tracker 源响应超过 1MB 上限',
      );
    }
    chunks.push(value);
  }
  return new TextDecoder('utf-8').decode(Buffer.concat(chunks));
};

/**
 * 拉取远程 Tracker 列表
 * @param rawUrl Tracker 源地址
 * @returns 去空后的条目，尚未做协议校验
 */
export const fetchTrackerList = async (rawUrl: string): Promise<string[]> => {
  const url = normalizeSourceUrl(rawUrl);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TRACKER_SYNC_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      signal: controller.signal,
      redirect: 'follow',
      headers: { accept: 'text/plain, */*' },
    });
    if (!response.ok) {
      throw new HttpError(
        502,
        'TRACKER_SYNC_FAILED',
        `Tracker 源返回 HTTP ${response.status}`,
      );
    }

    const text = await readLimitedText(response);
    const trackers = parseTrackerText(text);
    if (trackers.length === 0) {
      throw new HttpError(400, 'INVALID_TRACKER_LIST', 'Tracker 源未返回有效条目');
    }
    return trackers;
  } catch (error) {
    if (error instanceof HttpError) {
      throw error;
    }
    const reason = controller.signal.aborted
      ? '请求超时'
      : error instanceof Error
        ? error.message
        : '请求失败';
    throw new HttpError(
      502,
      'TRACKER_SYNC_FAILED',
      `拉取 Tracker 列表失败：${reason}`,
    );
  } finally {
    clearTimeout(timer);
  }
};
