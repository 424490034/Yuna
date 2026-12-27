/**
 * 应用更新全量安装包下载
 *
 * 口径：
 * - 任务由下载中心 aria2 创建并保存到下载中心默认目录；
 * - 暂停、继续、取消、重试与限速均由下载中心完成；
 * - 下载完成后复制到 electron-updater 临时文件，由其完成校验与安装状态落盘。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { subscribeTaskSourceReplacement } from '../../aria2/taskSourceEvents';
import { createDownloadGroup } from './downloadGroup';
import {
  POLL_INTERVAL_MS,
  delay,
  ensureDownloadCenterReady,
  readTaskStatus,
  startAria2Task,
} from './aria2Task';
import {
  findReusableTask,
  normalizeHeaders,
  resolveDownloadDirectory,
  resolveTaskFilePath,
  resolveUpdateFileName,
} from './appUpdateDownloadSupport';

/** 传给 electron-updater 的进度形状 */
export interface AppUpdateDownloadProgress {
  /** 总字节数 */
  total: number;
  /** 本次新增字节数 */
  delta: number;
  /** 已传输字节数 */
  transferred: number;
  /** 百分比 */
  percent: number;
  /** 实时速度 */
  bytesPerSecond: number;
}

/** 下载中心安装包下载参数 */
export interface DownloadAppUpdateParams {
  /** electron-updater 解析出的安装包地址 */
  url: string;
  /** 目标版本，用于任务批次标题 */
  version: string;
  /** electron-updater 临时文件目标 */
  destinationFile: string;
  /** electron-updater 请求头（含鉴权信息，禁止记录日志） */
  headers?: Record<string, unknown> | null;
  /** 进度回调 */
  onProgress?: (progress: AppUpdateDownloadProgress) => void;
  /** 下载被暂停回调 */
  onPaused?: (progress: AppUpdateDownloadProgress) => void;
  /** 下载中心任务失败（等待重试或取消） */
  onTaskError?: (message: string) => void;
}

/** 校验通过前保留的下载中心安装包信息 */
export interface DownloadedAppUpdate {
  /** 最终任务 gid */
  gid: string;
  /** 下载中心目录 */
  directory: string;
  /** 下载中心安装包路径 */
  filePath: string;
}

/** 进度去重状态 */
interface ProgressMarker {
  /** 任务 gid */
  gid: string;
  /** 已下载字节 */
  loaded: number;
  /** 任务状态 */
  status: string;
}

/**
 * 通过下载中心下载更新安装包并复制给 electron-updater 校验
 * @param params 下载参数
 * @returns 供安装成功后清理的下载中心文件信息
 */
export async function downloadAppUpdateViaCenter(
  params: DownloadAppUpdateParams,
): Promise<DownloadedAppUpdate> {
  const engine = await ensureDownloadCenterReady();
  const directory = await resolveDownloadDirectory(engine);
  const headers = normalizeHeaders(params.headers);
  let gid = await findReusableTask(engine, params.url);
  if (!gid) {
    const group = createDownloadGroup({
      kind: 'app-update',
      source: 'app.update',
      title: `应用更新 v${params.version}`,
    });
    const started = await startAria2Task({
      url: params.url,
      dir: directory,
      out: resolveUpdateFileName(params.url, params.version),
      ...(headers ? { headers } : {}),
      source: 'app.update',
      group,
    });
    gid = started.gid;
  }
  /** 当前跟随的任务 gid（重试会替换） */
  let activeGid = gid;
  const unsubscribeReplacement = subscribeTaskSourceReplacement((event) => {
    if (event.previousGid === activeGid) activeGid = event.nextGid;
  });
  let marker: ProgressMarker = { gid: '', loaded: -1, status: '' };
  let lastErrorGid = '';

  /** 按加载量或状态变化生成进度（未变化返回 null） */
  const buildProgress = (
    gidValue: string,
    snapshot: { status: string; loaded: number; total: number; speed: number },
  ): AppUpdateDownloadProgress | null => {
    const changed =
      marker.gid !== gidValue ||
      marker.status !== snapshot.status ||
      marker.loaded !== snapshot.loaded;
    if (!changed) return null;
    const total = snapshot.total > 0 ? snapshot.total : 0;
    const transferred = Math.max(0, snapshot.loaded);
    const progress = {
      total,
      delta: Math.max(0, transferred - Math.max(0, marker.loaded)),
      transferred,
      percent: total > 0 ? Math.min(100, (transferred / total) * 100) : 0,
      bytesPerSecond: snapshot.status === 'paused' ? 0 : snapshot.speed,
    };
    marker = { gid: gidValue, loaded: transferred, status: snapshot.status };
    return progress;
  };

  /** 上报普通下载进度 */
  const emitProgress = (
    gidValue: string,
    snapshot: { status: string; loaded: number; total: number; speed: number },
  ): void => {
    const progress = buildProgress(gidValue, snapshot);
    if (progress) params.onProgress?.(progress);
  };

  try {
    for (;;) {
      const polledGid = activeGid;
      let snapshot: Awaited<ReturnType<typeof readTaskStatus>>;
      try {
        // eslint-disable-next-line no-await-in-loop
        snapshot = await readTaskStatus(engine, polledGid);
      } catch (error) {
        if (activeGid !== polledGid) continue;
        throw error;
      }
      if (activeGid !== polledGid) continue;
      if (!snapshot) throw new Error('下载中心任务状态丢失');
      if (snapshot.status === 'complete') {
        emitProgress(polledGid, snapshot);
        // eslint-disable-next-line no-await-in-loop
        const filePath = await resolveTaskFilePath(engine, polledGid);
        if (activeGid !== polledGid) continue;
        // eslint-disable-next-line no-await-in-loop
        const stat = await fs.stat(filePath);
        if (!stat.isFile() || stat.size === 0)
          throw new Error('下载中心更新安装包为空');
        // eslint-disable-next-line no-await-in-loop
        await fs.copyFile(filePath, params.destinationFile);
        return { gid: polledGid, directory: path.dirname(filePath), filePath };
      }
      if (snapshot.status === 'removed') throw new Error('下载中心任务已取消');
      if (snapshot.status === 'error') {
        if (lastErrorGid !== polledGid) {
          lastErrorGid = polledGid;
          params.onTaskError?.(snapshot.error ?? '下载中心任务失败');
        }
      } else if (snapshot.status === 'paused') {
        const progress = buildProgress(polledGid, snapshot);
        if (progress) params.onPaused?.(progress);
      } else {
        emitProgress(polledGid, snapshot);
      }
      // eslint-disable-next-line no-await-in-loop
      await delay(POLL_INTERVAL_MS);
    }
  } finally {
    unsubscribeReplacement();
  }
}
