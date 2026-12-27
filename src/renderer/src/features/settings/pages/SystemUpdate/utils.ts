import type {
  AutoUpdateInfo,
  AutoUpdateProgress,
  AutoUpdateRpcResponse,
  AutoUpdateStatus,
} from './types';

/** 转为普通对象，非对象返回 null */
function toRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** 读取有限数值，非法值回退默认值 */
function readFiniteNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/** 百分比限制在 0 到 100 之间 */
export function clampPercent(value: number): number {
  return Math.min(100, Math.max(0, Number.isFinite(value) ? value : 0));
}

/** 解析可用版本信息 */
function parseInfo(value: unknown): AutoUpdateInfo | null {
  const record = toRecord(value);
  if (
    !record ||
    typeof record.version !== 'string' ||
    record.version.trim() === ''
  ) {
    return null;
  }
  return {
    version: record.version,
    ...(typeof record.releaseDate === 'string'
      ? { releaseDate: record.releaseDate }
      : {}),
    ...(typeof record.releaseNotes === 'string'
      ? { releaseNotes: record.releaseNotes }
      : {}),
  };
}

/** 解析下载进度 */
function parseProgress(value: unknown): AutoUpdateProgress {
  const record = toRecord(value);
  return {
    percent: clampPercent(readFiniteNumber(record?.percent)),
    bytesPerSecond: Math.max(0, readFiniteNumber(record?.bytesPerSecond)),
    total: Math.max(0, readFiniteNumber(record?.total)),
    transferred: Math.max(0, readFiniteNumber(record?.transferred)),
  };
}

/** 将 RPC 响应或推送负载解析为 UI 状态，无法识别时返回 null */
export function parseAutoUpdateStatus(
  payload: unknown,
): AutoUpdateStatus | null {
  const record = toRecord(payload) as AutoUpdateRpcResponse | null;
  if (!record || typeof record.state !== 'string') {
    return null;
  }
  switch (record.state) {
    case 'idle':
      return { state: 'idle' };
    case 'checking':
      return { state: 'checking' };
    case 'available': {
      const info = parseInfo(record.info);
      return info
        ? { state: 'available', info }
        : { state: 'error', message: '无法读取新版本信息' };
    }
    case 'not-available':
      return record.reason === 'unsupported'
        ? { state: 'not-available', reason: 'unsupported' }
        : { state: 'not-available' };
    case 'downloading':
      return { state: 'downloading', progress: parseProgress(record.progress) };
    case 'paused':
      return { state: 'paused', progress: parseProgress(record.progress) };
    case 'downloaded': {
      const downloadPath =
        typeof record.downloadPath === 'string'
          ? record.downloadPath
          : undefined;
      return {
        state: 'downloaded',
        ...(typeof record.platform === 'string'
          ? { platform: record.platform }
          : {}),
        ...(typeof record.isSigned === 'boolean'
          ? { isSigned: record.isSigned }
          : {}),
        ...(downloadPath ? { downloadPath } : {}),
      };
    }
    case 'error': {
      const message =
        (typeof record.message === 'string' && record.message.trim()) ||
        (typeof record.error === 'string' && record.error.trim()) ||
        '更新失败';
      return { state: 'error', message };
    }
    default:
      return null;
  }
}

/** 是否为新状态推送负载 */
export function isAutoUpdateStatus(
  payload: unknown,
): payload is AutoUpdateStatus {
  return parseAutoUpdateStatus(payload) !== null;
}

/** 将开发态更新器错误归为“不支持自动更新”，与 IDE 面板文案一致 */
export function normalizeUpdateStatus(
  status: AutoUpdateStatus,
): AutoUpdateStatus {
  if (
    status.state === 'error' &&
    /update check skipped|dev mode.*not packaged/i.test(status.message)
  ) {
    return { state: 'not-available', reason: 'unsupported' };
  }
  return status;
}

/** 将失败的更新 RPC 映射为界面状态 */
export function createUpdateFailureStatus(
  raw: string,
  fallback: string,
): AutoUpdateStatus {
  if (raw === 'updater-unavailable') {
    return { state: 'not-available', reason: 'unsupported' };
  }
  if (raw === 'update-not-ready') {
    return { state: 'error', message: '更新文件尚未就绪，请重新下载' };
  }
  return { state: 'error', message: raw || fallback || '更新操作失败' };
}

/** 将请求抛出的异常转换为界面错误状态 */
export function createThrownFailureStatus(
  error: unknown,
  fallback: string,
): AutoUpdateStatus {
  return {
    state: 'error',
    message: error instanceof Error && error.message ? error.message : fallback,
  };
}

/** 取 RPC 错误说明，缺失时使用回退文案 */
export function resolveRpcError(
  response: AutoUpdateRpcResponse | null | undefined,
  fallback: string,
): string {
  if (response && response.ok === false && response.error) {
    return response.error;
  }
  return fallback;
}

/** 字节数格式化为可读大小 */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB'];
  let size = bytes;
  let unitIndex = 0;
  while (size >= 1024 && unitIndex < units.length - 1) {
    size /= 1024;
    unitIndex += 1;
  }
  return `${size.toFixed(unitIndex === 0 ? 0 : 1)} ${units[unitIndex]}`;
}
