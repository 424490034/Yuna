import { MDXP_ERRORS } from './mdxpProtocol';
import type {
  MdxpProgressPhase,
  MdxpTask,
  MdxpTaskStatus,
} from './mdxpTypes';
import { MdxpError } from './mdxpTypes';
import type {
  BridgeTaskDetail,
  BridgeTaskStatus,
  BridgeTaskSummary,
} from './types';

/** 任务状态过滤值 */
export type MdxpStatusFilter =
  | 'all'
  | 'active'
  | 'waiting'
  | 'stopped'
  | MdxpTaskStatus;

/** 桥接状态到 MDXP 状态的映射 */
const STATUS_MAP: Record<BridgeTaskStatus, MdxpTaskStatus> = {
  downloading: 'downloading',
  queued: 'queued',
  paused: 'paused',
  completed: 'completed',
  failed: 'error',
  removed: 'error',
};

/** MDXP 状态到事件阶段的映射 */
const PHASE_MAP: Record<MdxpTaskStatus, MdxpProgressPhase> = {
  queued: 'queued',
  fetching_metadata: 'queued',
  paused: 'queued',
  downloading: 'downloading',
  seeding: 'downloading',
  finalizing: 'finalizing',
  completed: 'finalizing',
  error: 'finalizing',
};

/** 统计结果 */
export interface MdxpStats {
  /** 下载速度 */
  downloadSpeed: number;
  /** 上传速度 */
  uploadSpeed: number;
  /** 活动任务数 */
  numActive: number;
  /** 等待任务数 */
  numWaiting: number;
  /** 已停止任务数 */
  numStopped: number;
  /** 下载速度别名 */
  totalDownloadSpeed: number;
  /** 上传速度别名 */
  totalUploadSpeed: number;
  /** 活动任务数别名 */
  activeTasks: number;
  /** 等待任务数别名 */
  waitingTasks: number;
  /** 已停止任务数别名 */
  stoppedTasks: number;
}

/** 读取有限数值 */
const toFiniteNumber = (value: unknown, fallback = 0): number =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/**
 * 将桥接任务详情映射为 MDXP 任务
 * @param detail 桥接任务详情
 * @returns MDXP 任务
 */
export const toMdxpTask = (detail: BridgeTaskDetail): MdxpTask => {
  const progress = toFiniteNumber(detail.progress, 0);
  return {
    id: detail.id,
    type: detail.type,
    name: detail.name || detail.id,
    status: STATUS_MAP[detail.status] ?? 'error',
    progress: Math.min(1, Math.max(0, progress)),
    bytesDone: toFiniteNumber(detail.bytesDone),
    bytesTotal: toFiniteNumber(detail.bytesTotal),
    speedBps: toFiniteNumber(detail.speedBps),
    etaSec:
      detail.etaSec === null ? null : toFiniteNumber(detail.etaSec, 0),
    saveDir: detail.dir || '',
    error: detail.error ?? null,
    errorCode: detail.errorCode ?? null,
    createdAt: toFiniteNumber(detail.createdAt),
    finishedAt: toFiniteNumber(detail.finishedAt),
    finalPath: detail.finalPath ?? null,
    infoHash: detail.infoHash ?? null,
  };
};

/**
 * 为旧列表摘要补齐 MDXP 字段
 * @param summary 旧任务摘要
 * @returns 扩展任务详情
 */
export const toDetailFromSummary = (
  summary: BridgeTaskSummary,
): BridgeTaskDetail => ({
  ...summary,
  type: 'http',
  error: null,
  errorCode: null,
  etaSec:
    summary.speedBps > 0 && summary.bytesTotal > summary.bytesDone
      ? Math.ceil(
          (summary.bytesTotal - summary.bytesDone) / summary.speedBps,
        )
      : null,
  createdAt: 0,
  finishedAt: 0,
  finalPath: null,
  infoHash: null,
});

/**
 * 将任务状态映射为事件进度阶段
 * @param status MDXP 状态
 * @returns 进度阶段
 */
export const toProgressPhase = (status: MdxpTaskStatus): MdxpProgressPhase =>
  PHASE_MAP[status];

/**
 * 归一化任务状态过滤值
 * @param value 原始值
 * @returns 过滤值
 */
export const normalizeStatusFilter = (value: string): MdxpStatusFilter => {
  const normalized = value.trim().toLowerCase();
  const aliases: Record<string, MdxpStatusFilter> = {
    all: 'all',
    active: 'active',
    waiting: 'waiting',
    stopped: 'stopped',
    queued: 'queued',
    fetching_metadata: 'fetching_metadata',
    downloading: 'downloading',
    paused: 'paused',
    seeding: 'seeding',
    finalizing: 'finalizing',
    completed: 'completed',
    complete: 'completed',
    error: 'error',
    failed: 'error',
  };
  const filter = aliases[normalized];
  if (!filter) {
    throw new MdxpError(
      MDXP_ERRORS.invalidParams,
      `未知任务状态：${value}`,
      400,
    );
  }
  return filter;
};

/**
 * 判断任务是否命中状态过滤
 * @param status 任务状态
 * @param filter 过滤值
 * @returns 是否命中
 */
export const matchesStatusFilter = (
  status: MdxpTaskStatus,
  filter: MdxpStatusFilter,
): boolean => {
  if (filter === 'all') {
    return true;
  }
  if (filter === 'active') {
    return (
      status === 'downloading' ||
      status === 'fetching_metadata' ||
      status === 'finalizing' ||
      status === 'seeding'
    );
  }
  if (filter === 'waiting') {
    return status === 'queued' || status === 'paused';
  }
  if (filter === 'stopped') {
    return status === 'completed' || status === 'error';
  }
  return status === filter;
};

/**
 * 统计 MDXP 任务
 * @param tasks 任务列表
 * @returns 统计结果
 */
export const toMdxpStats = (tasks: MdxpTask[]): MdxpStats => {
  let numActive = 0;
  let numWaiting = 0;
  let numStopped = 0;
  let downloadSpeed = 0;
  for (const task of tasks) {
    downloadSpeed += task.speedBps;
    if (matchesStatusFilter(task.status, 'active')) {
      numActive += 1;
    } else if (matchesStatusFilter(task.status, 'waiting')) {
      numWaiting += 1;
    } else {
      numStopped += 1;
    }
  }
  return {
    downloadSpeed,
    uploadSpeed: 0,
    numActive,
    numWaiting,
    numStopped,
    totalDownloadSpeed: downloadSpeed,
    totalUploadSpeed: 0,
    activeTasks: numActive,
    waitingTasks: numWaiting,
    stoppedTasks: numStopped,
  };
};
