import { mkdir, rename, writeFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { OPERATOR_PRINCIPAL_ID } from '../../auth/principal';
import type {
  MediaCreateInput,
  MediaFailureReason,
  MediaTaskStatus,
  MediaTaskStore,
  PersistedMediaTask,
} from './types';

/** 持久化文件版本 */
const STORE_VERSION = 1;

/** 合法任务状态 */
const VALID_STATUSES: readonly MediaTaskStatus[] = [
  'queued',
  'downloading',
  'paused',
  'merging',
  'completed',
  'failed',
  'cancelled',
];

/** 合法失败原因 */
const VALID_REASONS: readonly MediaFailureReason[] = [
  'media-protected',
  'media-unsupported',
  'media-limit',
  'media-invalid-request',
  'media-network',
  'media-parse',
  'media-ffmpeg',
  'media-cancelled',
  'media-interrupted',
];

/** 判断是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** 读取字符串字段 */
const readString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** 读取数字字段 */
const readNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

/**
 * 解析持久化请求
 * @param value 原始值
 * @returns 创建请求或 undefined
 */
const parseInput = (value: unknown): MediaCreateInput | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const url = readString(value.url);
  if (!url) {
    return undefined;
  }
  const input: MediaCreateInput = { url };
  if (value.kind === 'hls' || value.kind === 'dash') {
    input.kind = value.kind;
  }
  const dir = readString(value.dir);
  const filename = readString(value.filename);
  const referrer = readString(value.referrer);
  const userAgent = readString(value.userAgent);
  const sourcePage = readString(value.sourcePage);
  if (dir) input.dir = dir;
  if (filename) input.filename = filename;
  if (referrer) input.referrer = referrer;
  if (userAgent) input.userAgent = userAgent;
  if (sourcePage) input.sourcePage = sourcePage;
  if (isRecord(value.headers)) {
    const headers: Record<string, string> = {};
    for (const [name, headerValue] of Object.entries(value.headers)) {
      const text = readString(headerValue);
      if (text) headers[name] = text;
    }
    if (Object.keys(headers).length > 0) input.headers = headers;
  }
  if (Array.isArray(value.cookies)) {
    const cookies = value.cookies
      .map((item) => {
        if (!isRecord(item)) return undefined;
        const name = readString(item.name);
        const cookieValue = readString(item.value);
        return name && cookieValue ? { name, value: cookieValue } : undefined;
      })
      .filter((item): item is { name: string; value: string } => Boolean(item));
    if (cookies.length > 0) input.cookies = cookies;
  }
  return input;
};

/**
 * 解析单条持久化任务
 * @param value 原始值
 * @returns 任务或 undefined
 */
const parseTask = (value: unknown): PersistedMediaTask | undefined => {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = readString(value.id);
  const url = readString(value.url);
  const kind = value.kind === 'hls' || value.kind === 'dash' ? value.kind : undefined;
  const dir = readString(value.dir);
  const filename = readString(value.filename);
  const outputPath = readString(value.outputPath);
  const status =
    typeof value.status === 'string' &&
    VALID_STATUSES.includes(value.status as MediaTaskStatus)
      ? (value.status as MediaTaskStatus)
      : undefined;
  if (!id || !url || !kind || !dir || !filename || !outputPath || !status) {
    return undefined;
  }
  const failureReason =
    typeof value.failureReason === 'string' &&
    VALID_REASONS.includes(value.failureReason as MediaFailureReason)
      ? (value.failureReason as MediaFailureReason)
      : undefined;
  const input = parseInput(value.input) ?? { url, kind, dir, filename };
  const task: PersistedMediaTask = {
    id,
    ownerId: readString(value.ownerId) || OPERATOR_PRINCIPAL_ID,
    url,
    kind,
    dir,
    filename,
    outputPath,
    status,
    progress: readNumber(value.progress) ?? 0,
    downloadedBytes: readNumber(value.downloadedBytes) ?? 0,
    totalBytes: readNumber(value.totalBytes) ?? 0,
    durationMs: readNumber(value.durationMs) ?? 0,
    segmentsTotal: readNumber(value.segmentsTotal) ?? 0,
    segmentsCompleted: readNumber(value.segmentsCompleted) ?? 0,
    error: readString(value.error) ?? '',
    sourcePage: readString(value.sourcePage) ?? '',
    createdAt: readNumber(value.createdAt) ?? 0,
    updatedAt: readNumber(value.updatedAt) ?? 0,
    completedAt: readNumber(value.completedAt) ?? 0,
    input,
  };
  if (value.interrupted === true) task.interrupted = true;
  if (failureReason) task.failureReason = failureReason;
  return task;
};

/**
 * 解析持久化任务 JSON
 * @param raw 原始文本
 * @returns 合法任务列表
 */
export const parsePersistedMediaTasks = (raw: string): PersistedMediaTask[] => {
  try {
    const parsed: unknown = JSON.parse(raw);
    const tasks = isRecord(parsed) && Array.isArray(parsed.tasks) ? parsed.tasks : [];
    return tasks
      .map(parseTask)
      .filter((task): task is PersistedMediaTask => task !== undefined);
  } catch {
    return [];
  }
};

/**
 * 创建 JSON 媒体任务存储
 * 使用临时文件 + rename 原子写入，并通过 Promise 链串行化
 * @param filePath 存储文件路径
 * @returns 任务存储
 */
export const createJsonMediaTaskStore = (filePath: string): MediaTaskStore => {
  /** 写入链 */
  let chain: Promise<void> = Promise.resolve();
  /** 临时文件序号 */
  let sequence = 0;

  /** 读取任务列表 */
  const load = (): PersistedMediaTask[] => {
    try {
      return parsePersistedMediaTasks(readFileSync(filePath, 'utf8'));
    } catch {
      return [];
    }
  };

  /** 原子保存任务列表 */
  const save = (tasks: PersistedMediaTask[]): Promise<void> => {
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
      .catch(() => undefined);
    return chain;
  };

  /** 等待写入完成 */
  const flush = (): Promise<void> => chain;

  return { load, save, flush };
};
