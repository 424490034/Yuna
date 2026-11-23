import type { Dirent } from 'node:fs';
import { lstat, readdir } from 'node:fs/promises';
import path from 'node:path';
import { isPathInside } from '../core/directoryPolicy';
import type { Aria2TaskRaw } from '../core/taskMapper';
import {
  applyTargetRemoval,
  createTargetResult,
  type ResidualCleanupTargetResult,
} from './types';
import {
  normalizeKey,
  readErrorCode,
  readErrorMessage,
  removeFileIfEligible,
  resolveEntryKey,
  resolveRealPath,
} from './paths';

/** 活动任务查询端口 */
export interface ActiveControlSource {
  /** 读取活动任务 */
  tellActive(): Promise<Aria2TaskRaw[]>;
  /** 读取等待任务 */
  tellWaiting(offset: number, num: number): Promise<Aria2TaskRaw[]>;
  /** 读取已停止任务，用于识别暂停/错误任务 */
  tellStopped(offset: number, num: number): Promise<Aria2TaskRaw[]>;
}

/** 受保护控制文件与无法推导路径的目录 */
export interface ActiveControlProtection {
  /** 已推导的控制文件 */
  files: string[];
  /** 元数据未就绪、无法推导控制文件的目录 */
  dirs: string[];
}

/** aria2 控制文件清理参数 */
export interface Aria2ControlCleanupInput {
  /** 下载根目录列表 */
  dirs: readonly string[];
  /** 截止时间（毫秒） */
  cutoffMs: number;
  /** 活动任务控制文件 */
  activeControlFiles: readonly string[];
  /** 无法推导控制文件、需保守跳过的目录 */
  protectedDirs?: readonly string[];
}

/** 分页大小 */
const WAITING_PAGE_SIZE = 500;

/** 分页上限 */
const MAX_WAITING_PAGES = 20;

/** 扫描深度上限 */
const MAX_SCAN_DEPTH = 8;

/** 扫描条目上限 */
const MAX_SCAN_ENTRIES = 50000;

/**
 * 从任务文件路径推导控制文件路径
 * @param task aria2 原始任务
 * @returns 控制文件路径列表
 */
const controlFilesOfTask = (task: Aria2TaskRaw): string[] => {
  const btName = task.bittorrent?.info?.name;
  if (btName && task.dir) {
    return [path.join(task.dir, `${btName}.aria2`)];
  }
  const files: string[] = [];
  for (const file of task.files ?? []) {
    if (file.path) {
      files.push(`${file.path}.aria2`);
    }
  }
  return files;
};

/** 需要保留控制文件的任务状态 */
const PROTECTED_CONTROL_STATUSES = new Set([
  'active',
  'waiting',
  'paused',
  'error',
]);

/**
 * 分页读取任务列表
 * @param reader 任务读取函数
 * @returns 任务列表
 */
const collectTaskPages = async (
  reader: (offset: number, num: number) => Promise<Aria2TaskRaw[]>,
): Promise<Aria2TaskRaw[]> => {
  const tasks: Aria2TaskRaw[] = [];
  let offset = 0;
  for (let page = 0; page < MAX_WAITING_PAGES; page += 1) {
    const batch = await reader(offset, WAITING_PAGE_SIZE);
    tasks.push(...batch);
    if (batch.length < WAITING_PAGE_SIZE) {
      break;
    }
    offset += batch.length;
  }
  return tasks;
};

/**
 * 收集活动、等待、暂停与错误任务的控制文件保护信息
 * 暂停/错误任务可能继续下载，不能提前删除控制文件
 * @param source 活动任务查询端口
 * @returns 控制文件与保守跳过目录
 */
export const collectActiveControlProtection = async (
  source: ActiveControlSource,
): Promise<ActiveControlProtection> => {
  const tasks: Aria2TaskRaw[] = [];
  tasks.push(...(await source.tellActive()));
  tasks.push(
    ...(await collectTaskPages((offset, num) =>
      source.tellWaiting(offset, num),
    )),
  );
  tasks.push(
    ...(await collectTaskPages((offset, num) =>
      source.tellStopped(offset, num),
    )),
  );
  const files = new Set<string>();
  const dirs = new Set<string>();
  for (const task of tasks) {
    if (!PROTECTED_CONTROL_STATUSES.has(task.status ?? '')) {
      continue;
    }
    const controls = controlFilesOfTask(task);
    if (controls.length === 0) {
      if (task.dir) {
        dirs.add(task.dir);
      }
      continue;
    }
    controls.forEach((controlFile) => files.add(controlFile));
  }
  return { files: [...files], dirs: [...dirs] };
};

/**
 * 收集受保护任务的控制文件路径
 * @param source 活动任务查询端口
 * @returns 控制文件路径列表
 */
export const collectActiveControlFiles = async (
  source: ActiveControlSource,
): Promise<string[]> => {
  return (await collectActiveControlProtection(source)).files;
};

/**
 * 清理过期的 aria2 控制文件
 * 仅删除未受活动任务保护且超过保留期的控制文件
 * @param input 清理参数
 * @returns 目标统计
 */
export const cleanupAria2Controls = async (
  input: Aria2ControlCleanupInput,
): Promise<ResidualCleanupTargetResult> => {
  const result = createTargetResult();
  const activeKeys = new Set<string>();
  for (const file of input.activeControlFiles) {
    activeKeys.add(normalizeKey(file));
    activeKeys.add(await resolveEntryKey(file));
  }
  /** 无法推导控制文件的受保护目录 */
  const protectedDirs: string[] = [];
  for (const dir of input.protectedDirs ?? []) {
    protectedDirs.push(normalizeKey(dir));
    protectedDirs.push(normalizeKey(await resolveRealPath(dir)));
  }
  let entryCount = 0;

  /**
   * 递归扫描下载目录
   * @param root 真实根目录
   * @param current 当前目录
   * @param depth 当前深度
   */
  const walk = async (
    root: string,
    current: string,
    depth: number,
  ): Promise<void> => {
    const currentKeys = [
      normalizeKey(current),
      normalizeKey(await resolveRealPath(current)),
    ];
    const insideProtected = protectedDirs.some((dir) =>
      currentKeys.some((key) => isPathInside(dir, key)),
    );
    if (insideProtected) {
      result.skipped += 1;
      return;
    }
    let entries: Dirent[];
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch (error) {
      if (readErrorCode(error) !== 'ENOENT') {
        result.failed += 1;
        result.error ||= readErrorMessage(error, '读取下载目录失败');
      }
      return;
    }
    for (const entry of entries) {
      if (entryCount >= MAX_SCAN_ENTRIES) {
        result.skipped += 1;
        return;
      }
      entryCount += 1;
      if (entry.isSymbolicLink()) {
        continue;
      }
      const target = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (depth < MAX_SCAN_DEPTH) {
          await walk(root, target, depth + 1);
        }
        continue;
      }
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.aria2')) {
        continue;
      }
      result.scanned += 1;
      const removal = await removeFileIfEligible({
        root,
        target,
        cutoffMs: input.cutoffMs,
        isProtected: (key) => activeKeys.has(key),
      });
      applyTargetRemoval(result, removal);
    }
  };

  for (const dir of input.dirs) {
    const root = await resolveRealPath(dir);
    try {
      const stats = await lstat(root);
      if (!stats.isDirectory() || stats.isSymbolicLink()) {
        continue;
      }
    } catch (error) {
      if (readErrorCode(error) !== 'ENOENT') {
        result.failed += 1;
        result.error ||= readErrorMessage(error, '读取下载目录失败');
      }
      continue;
    }
    await walk(root, root, 0);
  }

  return result;
};
