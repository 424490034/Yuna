import type { SpeedTestProvider, SpeedTestResult, SpeedTestSettings } from './types';

/** 测速依赖 */
export interface SpeedTestDeps {
  /** fetch 实现，便于测试注入 */
  fetchImpl?: typeof fetch;
  /** 当前时间 */
  now?: () => number;
}

/** 默认单次上传数据量（字节） */
const UPLOAD_CHUNK_BYTES = 1024 * 1024;

/**
 * 读取响应体并累计字节数
 * @param response 响应
 * @param deadline 截止时间戳
 * @param maxBytes 最大字节数
 * @returns 读取字节数
 */
const readResponseBytes = async (
  response: Response,
  deadline: number,
  maxBytes: number,
): Promise<number> => {
  if (!response.body) {
    return (await response.arrayBuffer()).byteLength;
  }
  const reader = response.body.getReader();
  let total = 0;
  try {
    while (Date.now() < deadline && total < maxBytes) {
      const chunk = await reader.read();
      if (chunk.done) {
        break;
      }
      total += chunk.value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Math.min(total, maxBytes);
};

/**
 * 测量下载速度
 * @param provider 提供方
 * @param settings 测速配置
 * @param fetchImpl fetch 实现
 * @param deadline 截止时间戳
 * @param maxBytes 最大字节数
 * @returns 下载速度（字节/秒）
 */
const measureDownload = async (
  provider: SpeedTestProvider,
  settings: SpeedTestSettings,
  fetchImpl: typeof fetch,
  deadline: number,
  maxBytes: number,
): Promise<number> => {
  if (!provider.download) {
    return 0;
  }
  const url = new URL(provider.download.url);
  if (provider.download.sizeParam) {
    url.searchParams.set(provider.download.sizeParam, String(maxBytes));
  }
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.max(1, settings.maxDurationSec * 1000),
  );
  try {
    const response = await fetchImpl(url.toString(), {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      return 0;
    }
    const bytes = await readResponseBytes(response, deadline, maxBytes);
    const elapsed = Math.max(1, Date.now() - startedAt);
    return Math.floor((bytes * 1000) / elapsed);
  } catch {
    return 0;
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * 测量上传速度
 * @param provider 提供方
 * @param settings 测速配置
 * @param fetchImpl fetch 实现
 * @returns 上传速度（字节/秒）
 */
const measureUpload = async (
  provider: SpeedTestProvider,
  settings: SpeedTestSettings,
  fetchImpl: typeof fetch,
): Promise<number> => {
  if (!provider.upload) {
    return 0;
  }
  const bytes = Math.min(
    UPLOAD_CHUNK_BYTES,
    Math.max(64 * 1024, Math.floor((settings.maxDataMB * 1024 * 1024) / 16)),
  );
  const body = new Uint8Array(bytes);
  const startedAt = Date.now();
  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    Math.max(1, settings.maxDurationSec * 1000),
  );
  try {
    const response = await fetchImpl(provider.upload.url, {
      method: 'POST',
      body,
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) {
      return 0;
    }
    const elapsed = Math.max(1, Date.now() - startedAt);
    return Math.floor((bytes * 1000) / elapsed);
  } catch {
    return 0;
  } finally {
    clearTimeout(timeout);
  }
};

/**
 * 解析测速提供方
 * @param settings 测速配置
 * @returns 提供方
 */
const resolveProvider = (
  settings: SpeedTestSettings,
): SpeedTestProvider | null =>
  settings.providers.find(
    (provider) => provider.id === settings.selectedProviderId,
  ) ??
  settings.providers[0] ??
  null;

/**
 * 执行测速
 * 没有可用提供方时返回明确失败，不伪造测速数据
 * @param settings 测速配置
 * @param deps 依赖
 * @returns 测速结果
 */
export const runSpeedTest = async (
  settings: SpeedTestSettings,
  deps: SpeedTestDeps = {},
): Promise<SpeedTestResult> => {
  const now = deps.now ?? Date.now;
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const provider = resolveProvider(settings);
  const measuredAt = now();
  if (!provider) {
    return {
      ok: false,
      providerId: '',
      download: 0,
      upload: 0,
      durationMs: 0,
      reason: 'no-provider',
      measuredAt,
    };
  }
  if (!provider.download && !provider.upload) {
    return {
      ok: false,
      providerId: provider.id,
      download: 0,
      upload: 0,
      durationMs: 0,
      reason: 'provider-unsupported',
      measuredAt,
    };
  }
  if (typeof fetchImpl !== 'function') {
    return {
      ok: false,
      providerId: provider.id,
      download: 0,
      upload: 0,
      durationMs: 0,
      reason: 'fetch-unavailable',
      measuredAt,
    };
  }

  const startedAt = now();
  const maxBytes = settings.maxDataMB * 1024 * 1024;
  const deadline = startedAt + settings.maxDurationSec * 1000;
  const download = await measureDownload(
    provider,
    settings,
    fetchImpl,
    deadline,
    maxBytes,
  );
  const upload = await measureUpload(provider, settings, fetchImpl);
  const durationMs = Math.max(0, now() - startedAt);
  const ok = download > 0 || upload > 0;
  return {
    ok,
    providerId: provider.id,
    download,
    upload,
    durationMs,
    reason: ok ? '' : 'measurement-empty',
    measuredAt,
  };
};
