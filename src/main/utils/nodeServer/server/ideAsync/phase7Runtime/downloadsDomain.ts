/**
 * 下载域 — 复用宿主下载服务，提供状态查询、真实启动与取消。
 */

import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import {
  createDownloadService,
  DownloadServiceError,
  type DownloadService,
} from '../../../../aiRuntime/ide/downloads/downloadServiceCore';
import {
  DEFAULT_MAX_DOWNLOAD_BYTES,
} from '../../../../aiRuntime/ide/downloads/downloadTypes';
import {
  Phase7RuntimeDomainError,
  type Phase7DomainAction,
  type Phase7DomainContext,
  type Phase7DomainDefinition,
} from './types';
import {
  readBoundedNumber,
  readOptionalBoolean,
  readOptionalString,
  readRequiredString,
} from './support';

/** 按根目录缓存的下载服务实例 */
const services = new Map<string, DownloadService>();

/** 解析下载根目录（显式配置优先，否则落到临时目录） */
function resolveDownloadRoot(payload: Record<string, unknown>): string {
  /** 显式配置的根目录 */
  const configured = readOptionalString(payload, 'rootDir');
  if (!configured) {
    return path.resolve(path.join(os.tmpdir(), 'yuna-phase7-downloads'));
  }
  if (configured.includes('\0') || configured.includes('://') || !path.isAbsolute(configured)) {
    throw new Phase7RuntimeDomainError('unsafe-input', 'rootDir must be an absolute local path');
  }
  return path.resolve(configured);
}

/** 获取指定根目录的下载服务 */
function getDownloadService(rootDir: string): DownloadService {
  /** 已缓存的下载服务 */
  const cached = services.get(rootDir);
  if (cached) {
    return cached;
  }
  /** 新建的下载服务 */
  const created = createDownloadService({ rootDir });
  services.set(rootDir, created);
  return created;
}

/** 把下载服务异常映射为结构化错误 */
function toDownloadError(error: unknown): Phase7RuntimeDomainError {
  if (error instanceof DownloadServiceError) {
    if (error.code === 'path-escape') {
      return new Phase7RuntimeDomainError('unsafe-input', error.message);
    }
    if (error.code === 'duplicate-id' || error.code === 'max-active') {
      return new Phase7RuntimeDomainError('denied', error.message);
    }
    if (error.code === 'closed') {
      return new Phase7RuntimeDomainError('domain-error', error.message);
    }
    return new Phase7RuntimeDomainError('invalid-payload', error.message);
  }
  return new Phase7RuntimeDomainError(
    'domain-error',
    error instanceof Error ? error.message : String(error),
  );
}

/** 校验下载 URL 仅允许 HTTP(S) */
function validateDownloadUrl(value: string): string {
  /** 解析后的 URL */
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Phase7RuntimeDomainError('invalid-payload', 'url is not a valid URL');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Phase7RuntimeDomainError(
      'unsafe-input',
      `only http/https download urls are allowed: ${parsed.protocol}`,
    );
  }
  return parsed.toString();
}

/** 读取并校验目标路径（根目录约束交给下载服务） */
function readDestPath(payload: Record<string, unknown>): string {
  /** 目标路径原文 */
  const destPath = readRequiredString(payload, 'destPath');
  if (destPath.includes('\0') || destPath.includes('://')) {
    throw new Phase7RuntimeDomainError('unsafe-input', 'destPath must be a local file path');
  }
  return destPath;
}

/** 读取下载服务状态（可按 taskId 查询单个任务） */
function readDownloadsStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 下载根目录 */
  const rootDir = resolveDownloadRoot(context.payload);
  /** 对应根目录的下载服务 */
  const service = getDownloadService(rootDir);
  /** 指定任务标识 */
  const taskId = readOptionalString(context.payload, 'taskId');
  if (taskId) {
    return { domain: 'downloads', rootDir, task: service.status(taskId) };
  }
  /** 活跃任务 */
  const active = service.list();
  /** 历史任务 */
  const history = service.history();
  return {
    domain: 'downloads',
    rootDir,
    activeCount: active.length,
    historyCount: history.length,
    active,
    history,
  };
}

/** 启动真实下载任务 */
function startDownload(context: Phase7DomainContext): Record<string, unknown> {
  /** 下载根目录 */
  const rootDir = resolveDownloadRoot(context.payload);
  /** 校验后的 URL */
  const url = validateDownloadUrl(readRequiredString(context.payload, 'url'));
  /** 校验后的目标路径 */
  const destPath = readDestPath(context.payload);
  /** 任务标识（缺省生成） */
  const id = readOptionalString(context.payload, 'id') ?? randomUUID();
  /** 单任务字节上限 */
  const maxBytes = readBoundedNumber(
    context.payload,
    'maxBytes',
    1,
    DEFAULT_MAX_DOWNLOAD_BYTES,
  );
  /** 下载超时毫秒 */
  const timeoutMs = readBoundedNumber(context.payload, 'timeoutMs', 100, 600_000);
  /** 是否允许断点续传 */
  const resume = readOptionalBoolean(context.payload, 'resume');
  /** 对应根目录的下载服务 */
  const service = getDownloadService(rootDir);
  try {
    /** 初始任务快照 */
    const task = service.start({
      id,
      url,
      destPath,
      ...(maxBytes ? { maxBytes } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
      ...(resume !== undefined ? { resume } : {}),
    });
    return { domain: 'downloads', rootDir, task };
  } catch (error) {
    throw toDownloadError(error);
  }
}

/** 取消排队中或进行中的任务 */
function cancelDownload(context: Phase7DomainContext): Record<string, unknown> {
  /** 下载根目录 */
  const rootDir = resolveDownloadRoot(context.payload);
  /** 任务标识 */
  const id = readRequiredString(context.payload, 'id');
  /** 对应根目录的下载服务 */
  const service = getDownloadService(rootDir);
  /** 是否成功取消 */
  const cancelled = service.cancel(id);
  return { domain: 'downloads', rootDir, id, cancelled };
}

/** 下载域动作表 */
const downloadsActions: Record<string, Phase7DomainAction> = {
  status: readDownloadsStatus,
  health: readDownloadsStatus,
  start: startDownload,
  cancel: cancelDownload,
};

/** 下载域定义 */
export const downloadsDomain: Phase7DomainDefinition = { actions: downloadsActions };
