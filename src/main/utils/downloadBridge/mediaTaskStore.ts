import { mkdir, rename, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type {
  MediaDownloadRequest,
  MediaDownloadStatus,
  MediaTaskStore,
  PersistedMediaDownloadTask,
} from './mediaDownloadTypes';

/** 持久化文件版本 */
const STORE_VERSION = 1;

/** 合法任务状态 */
const VALID_STATUSES: readonly MediaDownloadStatus[] = [
  'queued',
  'downloading',
  'paused',
  'completed',
  'failed',
  'cancelled',
];

/** 持久化文件结构 */
interface PersistedFilePayload {
  /** 版本号 */
  version?: unknown;
  /** 任务列表 */
  tasks?: unknown;
}

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取字符串字段 */
const readString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** 读取有限数字字段 */
const readNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/** 读取可空数字字段 */
const readNullableNumber = (value: unknown): number | null | undefined =>
  value === null ? null : readNumber(value);

/**
 * 校验持久化请求
 * @param value 原始值
 * @returns 合法请求或 undefined
 */
const parseRequest = (value: unknown): MediaDownloadRequest | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const url = readString(value.url);
  const dir = readString(value.dir);
  if (!url || !dir) {
    return undefined;
  }
  const request: MediaDownloadRequest = { url, dir };
  const filename = readString(value.filename);
  const referrer = readString(value.referrer);
  const userAgent = readString(value.userAgent);
  if (filename) {
    request.filename = filename;
  }
  if (referrer) {
    request.referrer = referrer;
  }
  if (userAgent) {
    request.userAgent = userAgent;
  }
  if (isRecord(value.headers)) {
    const headers: Record<string, string> = {};
    for (const [name, headerValue] of Object.entries(value.headers)) {
      const text = readString(headerValue);
      if (text) {
        headers[name] = text;
      }
    }
    if (Object.keys(headers).length > 0) {
      request.headers = headers;
    }
  }
  if (isRecord(value.media)) {
    const kind = value.media.kind;
    if (kind === 'hls' || kind === 'dash') {
      request.media = { kind };
      const masterUrl = readString(value.media.masterUrl);
      const sourcePage = readString(value.media.sourcePage);
      if (masterUrl) {
        request.media.masterUrl = masterUrl;
      }
      if (sourcePage) {
        request.media.sourcePage = sourcePage;
      }
    }
  }
  return request;
};

/**
 * 校验单条持久化任务
 * @param value 原始值
 * @returns 合法任务或 undefined
 */
const parseTask = (value: unknown): PersistedMediaDownloadTask | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = readString(value.id);
  const url = readString(value.url);
  const kind = value.kind === 'hls' || value.kind === 'dash' ? value.kind : undefined;
  const outputPath = readString(value.outputPath);
  const filename = readString(value.filename);
  const status =
    typeof value.status === 'string' &&
    VALID_STATUSES.includes(value.status as MediaDownloadStatus)
      ? (value.status as MediaDownloadStatus)
      : undefined;
  const downloadedBytes = readNumber(value.downloadedBytes);
  const speed = readString(value.speed);
  const progress = readString(value.progress);
  const progressPercent = readNullableNumber(value.progressPercent);
  const durationMs = readNumber(value.durationMs);
  const processedMs = readNumber(value.processedMs);
  const error = readString(value.error);
  const sourcePage = readString(value.sourcePage);
  const createdAt = readNumber(value.createdAt);
  const finishedAt = readNumber(value.finishedAt);
  const request = parseRequest(value.request);
  if (
    !id ||
    !url ||
    !kind ||
    !outputPath ||
    !filename ||
    !status ||
    downloadedBytes === undefined ||
    speed === undefined ||
    progress === undefined ||
    progressPercent === undefined ||
    durationMs === undefined ||
    processedMs === undefined ||
    error === undefined ||
    sourcePage === undefined ||
    createdAt === undefined ||
    finishedAt === undefined ||
    !request
  ) {
    return undefined;
  }
  const task: PersistedMediaDownloadTask = {
    id,
    url,
    kind,
    outputPath,
    filename,
    status,
    downloadedBytes,
    speed,
    progress,
    progressPercent,
    durationMs,
    processedMs,
    error,
    sourcePage,
    createdAt,
    finishedAt,
    request,
  };
  if (value.interrupted === true) {
    task.interrupted = true;
  }
  return task;
};

/**
 * 解析持久化文件文本
 * @param raw 原始文本
 * @returns 合法任务列表（损坏内容返回空列表）
 */
export const parsePersistedMediaTasks = (raw: string): PersistedMediaDownloadTask[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    const payload: PersistedFilePayload = isRecord(parsed) ? parsed : {};
    const list = Array.isArray(payload.tasks) ? payload.tasks : [];
    return list
      .map(parseTask)
      .filter((task): task is PersistedMediaDownloadTask => task !== undefined);
  } catch {
    return [];
  }
};

/**
 * 创建原子 JSON 任务存储
 * 写入先落临时文件再重命名，并通过 Promise 链串行化避免并发覆盖
 * @param filePath 存储文件路径
 * @returns 任务存储
 */
export const createMediaTaskStore = (filePath: string): MediaTaskStore => {
  // 串行写入链
  let chain: Promise<void> = Promise.resolve();
  // 临时文件序号
  let sequence = 0;

  /**
   * 读取任务列表
   * @returns 任务列表
   */
  const load = (): PersistedMediaDownloadTask[] => {
    try {
      return parsePersistedMediaTasks(readFileSync(filePath, 'utf8'));
    } catch {
      return [];
    }
  };

  /**
   * 原子写入任务列表
   * @param tasks 任务列表
   * @returns 写入完成 Promise
   */
  const save = (tasks: PersistedMediaDownloadTask[]): Promise<void> => {
    // 同步序列化，锁定调用时的任务快照
    let payload = '';
    try {
      payload = JSON.stringify({ version: STORE_VERSION, tasks });
    } catch {
      return Promise.resolve();
    }
    sequence += 1;
    const tempPath = `${filePath}.${process.pid}.${sequence}.tmp`;
    chain = chain
      .then(async () => {
        await mkdir(path.dirname(filePath), { recursive: true });
        await writeFile(tempPath, payload, 'utf8');
        await rename(tempPath, filePath);
      })
      .catch((error: unknown) => {
        console.warn(
          '[MediaTaskStore] 持久化媒体任务失败:',
          error instanceof Error ? error.message : String(error),
        );
      });
    return chain;
  };

  /**
   * 等待挂起写入完成
   * @returns 完成 Promise
   */
  const flush = (): Promise<void> => chain;

  return { load, save, flush };
};
