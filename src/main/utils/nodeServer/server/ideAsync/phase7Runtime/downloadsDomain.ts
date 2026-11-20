/**
 * 下载域 — 复用宿主下载服务的真实队列快照，不主动发起任何下载。
 */

import os from 'node:os';
import path from 'node:path';

import {
  createDownloadService,
  type DownloadService,
} from '../../../../aiRuntime/ide/downloads/downloadServiceCore';
import type {
  Phase7DomainAction,
  Phase7DomainContext,
  Phase7DomainDefinition,
} from './types';
import { readOptionalString } from './support';

/** 按根目录缓存的下载服务实例 */
const services = new Map<string, DownloadService>();

/** 解析下载根目录（显式配置优先，否则落到临时目录） */
function resolveDownloadRoot(context: Phase7DomainContext): string {
  /** 显式配置的根目录 */
  const configured = readOptionalString(context.payload, 'rootDir');
  return path.resolve(configured ?? path.join(os.tmpdir(), 'yuna-phase7-downloads'));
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

/** 读取下载服务状态（可按 taskId 查询单个任务） */
function readDownloadsStatus(context: Phase7DomainContext): Record<string, unknown> {
  /** 下载根目录 */
  const rootDir = resolveDownloadRoot(context);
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

/** 下载域动作表（status 与 health 同源） */
const downloadsActions: Record<string, Phase7DomainAction> = {
  status: readDownloadsStatus,
  health: readDownloadsStatus,
};

/** 下载域定义 */
export const downloadsDomain: Phase7DomainDefinition = { actions: downloadsActions };
