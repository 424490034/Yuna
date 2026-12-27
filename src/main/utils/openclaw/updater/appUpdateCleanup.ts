/**
 * 应用更新下载中心安装包清理
 *
 * 口径：
 * - 下载校验完成后登记下载中心文件，安装成功后的新版本启动时清理；
 * - 仅清理直接位于登记目录下的目标文件，并移除对应下载中心任务结果。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import { ensureDownloadCenterReady } from '../../aiRuntime/downloadCenter/aria2Task';
import type { DownloadedAppUpdate } from '../../aiRuntime/downloadCenter/appUpdateDownload';
import { getTaskSourceRegistry } from '../../aria2/taskSourceRegistry';
import { aiLogger } from '../../logger';
import { compareSemverVersions } from './updateVersionPromptCore';

/** 安装成功后待清理的下载中心安装包 */
export interface PendingInstallerCleanup {
  /** 目标应用版本 */
  version: string;
  /** 下载中心任务 gid */
  gid: string;
  /** 登记时的下载目录 */
  directory: string;
  /** 安装包绝对路径 */
  filePath: string;
  /** 登记时间 */
  createdAt: number;
}

/** 清理清单相对 userData 的路径 */
const CLEANUP_MANIFEST_PATH = ['download-center', 'app-update-cleanup.json'];

/** 获取清理清单路径 */
function getManifestPath(): string {
  return path.join(app.getPath('userData'), ...CLEANUP_MANIFEST_PATH);
}

/** 判断路径是否位于登记目录的直接子级 */
function isDirectChild(filePath: string, directory: string): boolean {
  const resolvedFile = path.resolve(filePath);
  const resolvedDirectory = path.resolve(directory);
  return (
    path.dirname(resolvedFile) === resolvedDirectory &&
    resolvedFile !== resolvedDirectory
  );
}

/** 判断登记版本是否已经安装（当前版本不低于目标版本） */
export function isInstalledVersion(
  currentVersion: string,
  targetVersion: string,
): boolean {
  const order = compareSemverVersions(currentVersion, targetVersion);
  return order !== null && order >= 0;
}

/** 将未知数据解析为清理条目（非法数据丢弃） */
function parseCleanupEntries(value: unknown): PendingInstallerCleanup[] {
  if (!value || typeof value !== 'object') return [];
  const raw = (value as { entries?: unknown }).entries;
  if (!Array.isArray(raw)) return [];
  const entries: PendingInstallerCleanup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    if (
      typeof entry.version === 'string' &&
      typeof entry.gid === 'string' &&
      typeof entry.directory === 'string' &&
      typeof entry.filePath === 'string' &&
      typeof entry.createdAt === 'number'
    ) {
      entries.push({
        version: entry.version,
        gid: entry.gid,
        directory: entry.directory,
        filePath: entry.filePath,
        createdAt: entry.createdAt,
      });
    }
  }
  return entries;
}

/** 读取清理清单（不存在或损坏时返回空） */
async function readManifest(): Promise<PendingInstallerCleanup[]> {
  try {
    const raw = await fs.readFile(getManifestPath(), 'utf8');
    return parseCleanupEntries(JSON.parse(raw) as unknown);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      aiLogger.warn('[AppUpdater] 读取安装包清理清单失败', error);
    }
    return [];
  }
}

/** 原子写入清理清单（空列表时删除文件） */
async function writeManifest(
  entries: PendingInstallerCleanup[],
): Promise<void> {
  const manifestPath = getManifestPath();
  if (entries.length === 0) {
    await fs.rm(manifestPath, { force: true });
    return;
  }
  await fs.mkdir(path.dirname(manifestPath), { recursive: true });
  const tempPath = `${manifestPath}.tmp`;
  await fs.writeFile(tempPath, JSON.stringify({ version: 1, entries }), 'utf8');
  await fs.rm(manifestPath, { force: true });
  await fs.rename(tempPath, manifestPath);
}

/**
 * 登记安装成功后需要清理的下载中心安装包
 * @param files 通过 electron-updater 校验的下载中心文件
 * @param version 目标版本
 */
export async function recordPendingInstallerCleanup(
  files: DownloadedAppUpdate[],
  version: string,
): Promise<void> {
  if (files.length === 0) return;
  const current = await readManifest();
  const createdAt = Date.now();
  const next = current.filter(
    (entry) => !files.some((file) => file.gid === entry.gid),
  );
  for (const file of files) {
    if (!isDirectChild(file.filePath, file.directory)) continue;
    next.push({
      version,
      gid: file.gid,
      directory: path.resolve(file.directory),
      filePath: path.resolve(file.filePath),
      createdAt,
    });
  }
  await writeManifest(next);
}

/**
 * 安装成功后清理下载中心安装包与任务结果
 * - 当前版本未达到登记版本时不处理，避免误删尚未安装的安装包。
 */
export async function cleanupInstalledUpdateInstaller(): Promise<void> {
  const entries = await readManifest();
  if (entries.length === 0) return;
  const currentVersion = app.getVersion();
  const installed = entries.filter((entry) =>
    isInstalledVersion(currentVersion, entry.version),
  );
  if (installed.length === 0) return;
  let engine: Awaited<ReturnType<typeof ensureDownloadCenterReady>>;
  try {
    engine = await ensureDownloadCenterReady();
  } catch (error) {
    aiLogger.warn('[AppUpdater] 下载中心不可用，延后清理安装包', error);
    return;
  }
  const installedGids = new Set(installed.map((entry) => entry.gid));
  const remaining = entries.filter((entry) => !installedGids.has(entry.gid));
  for (const entry of installed) {
    if (!isDirectChild(entry.filePath, entry.directory)) {
      aiLogger.warn('[AppUpdater] 跳过路径非法的安装包清理记录', entry.gid);
      continue;
    }
    await fs.rm(entry.filePath, { force: true }).catch((error: unknown) => {
      aiLogger.warn('[AppUpdater] 清理下载中心安装包失败', error);
    });
    await fs
      .rm(`${entry.filePath}.aria2`, { force: true })
      .catch(() => undefined);
    try {
      await engine.removeTaskResult(entry.gid);
    } catch (error) {
      aiLogger.warn('[AppUpdater] 移除下载中心更新任务结果失败', error);
    }
    getTaskSourceRegistry().forget(entry.gid);
  }
  await writeManifest(remaining);
}
