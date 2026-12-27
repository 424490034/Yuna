/**
 * 应用更新下载中心传输辅助
 *
 * 口径：目录、文件名、请求头与既有任务解析集中在此，主流程只负责状态机。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import type EngineClient from '../../aria2/core/EngineClient';
import { getTaskSourceRegistry } from '../../aria2/taskSourceRegistry';
import { DownloadCenterUnavailableError } from './aria2Task';

/** 下载中心任务列表候选字段 */
interface CenterTaskSummary {
  /** 任务 gid */
  gid?: unknown;
  /** 任务状态 */
  status?: unknown;
  /** 任务文件，含原始下载地址 */
  files?: unknown;
}

/**
 * 将 electron-updater 请求头转为 aria2 可消费的纯文本头
 * @param headers 原始请求头
 * @returns 有效请求头
 */
export function normalizeHeaders(
  headers?: Record<string, unknown> | null,
): Record<string, string> | undefined {
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers ?? {})) {
    if (typeof value === 'string') {
      if (value) result[name] = value;
    } else if (typeof value === 'number') {
      result[name] = String(value);
    } else if (Array.isArray(value)) {
      const joined = value.filter(
        (item): item is string => typeof item === 'string',
      );
      if (joined.length > 0) result[name] = joined.join(', ');
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
}

/**
 * 解析安装包在下载中心内的文件名
 * @param url 安装包地址
 * @param version 目标版本
 * @returns 安全的单文件名
 */
export function resolveUpdateFileName(url: string, version: string): string {
  let raw = '';
  try {
    raw = decodeURIComponent(path.posix.basename(new URL(url).pathname));
  } catch {
    raw = '';
  }
  const sanitized = [...raw]
    .map((char) => {
      const code = char.charCodeAt(0);
      if (code < 32 || '<>:"/\\|?*'.includes(char)) return '_';
      return char;
    })
    .join('')
    .replace(/[. ]+$/g, '')
    .slice(0, 150);
  if (sanitized && path.extname(sanitized)) return sanitized;
  const safeVersion =
    version.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 50) || 'update';
  return `Yuna_Setup_${safeVersion}${sanitized ? `_${sanitized}` : '.exe'}`;
}

/**
 * 读取下载中心当前默认下载目录
 * @param engine 下载中心引擎客户端
 * @returns 绝对目录路径（已创建）
 */
export async function resolveDownloadDirectory(
  engine: EngineClient,
): Promise<string> {
  let directory = '';
  try {
    if (typeof engine.getGlobalOption === 'function') {
      const options = await engine.getGlobalOption();
      if (typeof options.dir === 'string') directory = options.dir;
    }
  } catch {
    // info 引擎全局选项读取失败时继续按用户配置回退
  }
  if (!directory) {
    try {
      const { Aria2Application } = await import('../../aria2/Aria2Application');
      const configured = Aria2Application.configManager?.getUserConfig('dir');
      if (typeof configured === 'string') directory = configured;
    } catch {
      // info 配置管理器尚未初始化时回退系统下载目录
    }
  }
  if (!directory) {
    try {
      const { app } = await import('electron');
      directory = app.getPath('downloads');
    } catch {
      // info 无 Electron 环境时统一报不可用
    }
  }
  if (!directory)
    throw new DownloadCenterUnavailableError('无法读取下载中心目录');
  const resolved = path.resolve(directory);
  await fs.mkdir(resolved, { recursive: true });
  return resolved;
}

/** 任务列表统一为数组 */
function toTaskArray(value: unknown): CenterTaskSummary[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (item): item is CenterTaskSummary =>
      item !== null && typeof item === 'object',
  );
}

/** 任务是否属于同一 URL */
function taskMatchesUrl(task: CenterTaskSummary, url: string): boolean {
  if (!Array.isArray(task.files)) return false;
  return task.files.some((file) => {
    if (!file || typeof file !== 'object') return false;
    const uris = (file as { uris?: unknown }).uris;
    if (!Array.isArray(uris)) return false;
    return uris.some(
      (entry) =>
        entry !== null &&
        typeof entry === 'object' &&
        (entry as { uri?: unknown }).uri === url,
    );
  });
}

/**
 * 查找同一 URL 的既有应用更新任务（应用重启或页面刷新后复用）
 * @param engine 下载中心引擎客户端
 * @param url 安装包地址
 * @returns 既有任务 gid
 */
export async function findReusableTask(
  engine: EngineClient,
  url: string,
): Promise<string | undefined> {
  try {
    const keys = ['gid', 'status', 'files'];
    const downloading = await engine.fetchDownloadingTaskList({
      offset: 0,
      num: 1000,
      keys,
    });
    const stopped = await engine.fetchStoppedTaskList({
      offset: 0,
      num: 1000,
      keys,
    });
    const tasks = [...toTaskArray(downloading), ...toTaskArray(stopped)];
    for (const task of tasks) {
      const gid = typeof task.gid === 'string' ? task.gid : '';
      if (!gid || task.status === 'removed') continue;
      const source = getTaskSourceRegistry().getEntry(gid)?.source;
      if (source !== 'app.update') continue;
      if (taskMatchesUrl(task, url)) return gid;
    }
  } catch {
    // info 旧任务扫描失败不阻止创建新任务
  }
  return undefined;
}

/**
 * 读取完成任务的实际输出文件（页面文件名可能因自动改名变化）
 * @param engine 下载中心引擎客户端
 * @param gid 任务 gid
 * @returns 实际文件路径
 */
export async function resolveTaskFilePath(
  engine: EngineClient,
  gid: string,
): Promise<string> {
  const raw: unknown = await engine.fetchTaskItem({ gid, keys: ['files'] });
  const files =
    raw && typeof raw === 'object'
      ? (raw as { files?: unknown }).files
      : undefined;
  const paths = (Array.isArray(files) ? files : [])
    .map((file) =>
      file && typeof file === 'object'
        ? (file as { path?: unknown }).path
        : undefined,
    )
    .filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
  if (paths.length === 0) throw new Error('下载中心未返回更新安装包路径');
  return paths[0];
}
