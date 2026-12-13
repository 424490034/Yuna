import { decodeResponseBody } from './webCharsetCore';

export type CacheEntry<T> = {
  value: T;
  expiresAt: number;
  insertedAt: number;
};

export const DEFAULT_TIMEOUT_SECONDS = 30;
export const DEFAULT_CACHE_TTL_MINUTES = 15;
const DEFAULT_CACHE_MAX_ENTRIES = 100;

// Chrome 131 稳定版发布日（2024-11-12，毫秒）
const CHROME_131_MS = 1_731_369_600_000;
// Chrome 稳定版每四周一个主版本
const CHROME_RELEASE_MS = 28 * 86_400_000;

// 由时间推导当前 Chrome 主版本号（不早于 131）
export function chromeMajorAt(nowMs: number): number {
  if (!Number.isFinite(nowMs) || nowMs <= CHROME_131_MS) {
    return 131;
  }
  return 131 + Math.floor((nowMs - CHROME_131_MS) / CHROME_RELEASE_MS);
}

// 构造指定主版本的 Chrome 浏览器 UA
export function chromeUserAgent(major: number): string {
  return `Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
}

// UA 阶梯：curl → 文本机器人 → 当前 Chrome 稳定版（末级为浏览器）
export function agentLadder(nowMs: number = Date.now()): string[] {
  return [
    'curl/8.0',
    'Mozilla/5.0 (compatible; TextBot/1.0)',
    chromeUserAgent(chromeMajorAt(nowMs)),
  ];
}

// 解析实际发送的 UA：显式覆盖优先，否则取阶梯的当前浏览器级
export function resolveFetchUserAgent(
  override: string | undefined,
  nowMs: number = Date.now(),
): string {
  const trimmed = override?.trim();
  return trimmed || chromeUserAgent(chromeMajorAt(nowMs));
}

// 是否为声明浏览器内核的 UA
function claimsBrowser(agent: string): boolean {
  return agent.includes('AppleWebKit/') || agent.includes('Gecko/');
}

// 浏览器 UA 随导航请求发送的首部；非浏览器 UA 不发送，避免指纹矛盾
export function navigationHeaders(agent: string): Record<string, string> {
  if (!claimsBrowser(agent)) {
    return {};
  }
  return {
    'Sec-Fetch-Dest': 'document',
    'Sec-Fetch-Mode': 'navigate',
    'Sec-Fetch-Site': 'none',
    'Sec-Fetch-User': '?1',
    'Upgrade-Insecure-Requests': '1',
  };
}

export function resolveTimeoutSeconds(value: unknown, fallback: number): number {
  const parsed = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  return Math.max(1, Math.floor(parsed));
}

export function resolveCacheTtlMs(value: unknown, fallbackMinutes: number): number {
  const minutes =
    typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : fallbackMinutes;
  return Math.round(minutes * 60_000);
}

export function normalizeCacheKey(value: string): string {
  return value.trim().toLowerCase();
}

export function readCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
): { value: T; cached: boolean } | null {
  const entry = cache.get(key);
  if (!entry) {
    return null;
  }
  if (Date.now() > entry.expiresAt) {
    cache.delete(key);
    return null;
  }
  return { value: entry.value, cached: true };
}

export function writeCache<T>(
  cache: Map<string, CacheEntry<T>>,
  key: string,
  value: T,
  ttlMs: number,
) {
  if (ttlMs <= 0) {
    return;
  }
  if (cache.size >= DEFAULT_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next();
    if (!oldest.done) {
      cache.delete(oldest.value);
    }
  }
  cache.set(key, {
    value,
    expiresAt: Date.now() + ttlMs,
    insertedAt: Date.now(),
  });
}

export function withTimeout(signal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  if (timeoutMs <= 0) {
    return signal ?? new AbortController().signal;
  }
  const controller = new AbortController();
  const timer = setTimeout(controller.abort.bind(controller), timeoutMs);
  if (signal) {
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        controller.abort();
      },
      { once: true },
    );
  }
  controller.signal.addEventListener(
    "abort",
    () => {
      clearTimeout(timer);
    },
    { once: true },
  );
  return controller.signal;
}

export type ReadResponseTextResult = {
  text: string;
  truncated: boolean;
  bytesRead: number;
};

export async function readResponseText(
  res: Response,
  options?: { maxBytes?: number },
): Promise<ReadResponseTextResult> {
  const maxBytesRaw = options?.maxBytes;
  const maxBytes =
    typeof maxBytesRaw === "number" && Number.isFinite(maxBytesRaw) && maxBytesRaw > 0
      ? Math.floor(maxBytesRaw)
      : undefined;

  const body = (res as unknown as { body?: unknown }).body;
  const contentType = res.headers.get("content-type");
  if (
    maxBytes &&
    body &&
    typeof body === "object" &&
    "getReader" in body &&
    typeof (body as { getReader: () => unknown }).getReader === "function"
  ) {
    const reader = (body as ReadableStream<Uint8Array>).getReader();
    let bytesRead = 0;
    let truncated = false;
    const chunks: Uint8Array[] = [];

    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) {
          break;
        }
        if (!value || value.byteLength === 0) {
          continue;
        }

        let chunk = value;
        if (bytesRead + chunk.byteLength > maxBytes) {
          const remaining = Math.max(0, maxBytes - bytesRead);
          if (remaining <= 0) {
            truncated = true;
            break;
          }
          chunk = chunk.subarray(0, remaining);
          truncated = true;
        }

        bytesRead += chunk.byteLength;
        chunks.push(chunk);

        if (truncated || bytesRead >= maxBytes) {
          truncated = true;
          break;
        }
      }
    } catch {
      // Best-effort: return whatever bytes we have so far.
    } finally {
      if (truncated) {
        try {
          await reader.cancel();
        } catch {
          // ignore
        }
      }
    }

    const joined = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)));
    return { text: decodeResponseBody(joined, contentType), truncated, bytesRead };
  }

  try {
    const bytes = new Uint8Array(await res.arrayBuffer());
    return { text: decodeResponseBody(bytes, contentType), truncated: false, bytesRead: bytes.byteLength };
  } catch {
    return { text: "", truncated: false, bytesRead: 0 };
  }
}
