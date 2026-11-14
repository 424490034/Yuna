import type { Aria2TaskStatus } from '../types/monitor';
import {
  normalizeBtInfoHash,
  normalizeSelection,
  selectionsEqual,
} from './btInfoHash';
import { outputPathIdentity } from './outputPathIdentity';

/** 去重冲突原因 */
export type TorrentDuplicateReason =
  | 'active-info-hash'
  | 'selection-mismatch'
  | 'existing-files';

/** 去重策略 */
export type BtDuplicatePolicy = 'reuse' | 'create-copy' | 'use-existing';

/** 去重冲突描述 */
export interface TorrentDuplicateConflict {
  /** 冲突原因 */
  reason: TorrentDuplicateReason;
  /** 种子 info hash */
  infoHash: string;
  /** 目标目录 */
  targetDir: string;
  /** 已存在任务 GID */
  existingTaskId: string | null;
  /** 已存在任务名称 */
  existingTaskName: string | null;
  /** 已存在任务状态 */
  existingTaskStatus: Aria2TaskStatus | null;
  /** 是否允许创建副本 */
  canCreateCopy: boolean;
}

/** 去重候选任务 */
export interface BtDuplicateCandidate {
  /** 任务 GID */
  gid: string;
  /** 种子 info hash */
  infoHash: string;
  /** 任务名称 */
  name: string;
  /** 任务状态 */
  status: Aria2TaskStatus;
  /** 保存目录 */
  dir: string;
  /** 已选文件序号（1 基） */
  selectedFiles: number[];
  /** 是否多文件任务 */
  multiFile: boolean | null;
  /** 是否仍由引擎持有 info hash */
  registered: boolean;
}

/** 去重检查输入 */
export interface InspectBtDuplicateInput {
  /** 种子 info hash */
  infoHash: string;
  /** 目标目录 */
  saveDir: string;
  /** 请求选择的文件序号（1 基） */
  selectedFiles: readonly number[];
  /** 去重策略 */
  duplicatePolicy: BtDuplicatePolicy;
  /** 排除任务 GID */
  excludeGid?: string;
}

/** 去重准入结果 */
export type BtDuplicateAdmission =
  | { action: 'create' }
  | { action: 'reuse'; gid: string }
  | { action: 'conflict'; conflict: TorrentDuplicateConflict };

/** 允许多个任务并发的 info hash 准入队列 */
const admissionTails = new Map<string, Promise<void>>();

/**
 * 格式化冲突原因
 * @param conflict 冲突描述
 * @returns 可读文案
 */
export const formatDuplicateConflict = (
  conflict: TorrentDuplicateConflict,
): string => {
  switch (conflict.reason) {
    case 'active-info-hash':
      return `相同种子任务正在下载中：${conflict.existingTaskName ?? conflict.existingTaskId ?? conflict.infoHash}`;
    case 'selection-mismatch':
      return `相同种子已存在于目标目录，但所选文件不同：${conflict.existingTaskName ?? conflict.existingTaskId ?? conflict.infoHash}`;
    case 'existing-files':
      return `目标目录已存在同名文件：${conflict.existingTaskName ?? conflict.targetDir}`;
    default:
      return '种子任务冲突';
  }
};

/**
 * 种子重复冲突错误
 * 携带结构化冲突信息，避免向渲染层暴露原始 aria2 错误
 */
export class TorrentDuplicateConflictError extends Error {
  /** 稳定错误码 */
  readonly code = 'TORRENT_DUPLICATE_CONFLICT';

  /** 结构化冲突描述 */
  readonly conflict: TorrentDuplicateConflict;

  constructor(conflict: TorrentDuplicateConflict) {
    super(formatDuplicateConflict(conflict));
    this.name = 'TorrentDuplicateConflictError';
    this.conflict = conflict;
  }
}

/**
 * 创建已有文件冲突错误
 * @param infoHash 种子 info hash
 * @param targetDir 目标目录
 * @param existingPath 冲突路径
 * @returns 冲突错误
 */
export const existingFilesConflict = (
  infoHash: string,
  targetDir: string,
  existingPath: string,
): TorrentDuplicateConflictError =>
  new TorrentDuplicateConflictError({
    reason: 'existing-files',
    infoHash,
    targetDir: outputPathIdentity(targetDir),
    existingTaskId: null,
    existingTaskName: existingPath,
    existingTaskStatus: null,
    canCreateCopy: true,
  });

/**
 * 判断任务是否仍由引擎持有 info hash
 * @param status 任务状态
 * @returns 是否持有
 */
export const isBtInfoHashRegistered = (status: Aria2TaskStatus): boolean =>
  status === 'active' || status === 'waiting' || status === 'paused';

/**
 * 构建冲突准入结果
 * @param reason 冲突原因
 * @param infoHash info hash
 * @param targetDir 目标目录
 * @param candidate 冲突任务
 * @param canCreateCopy 是否允许创建副本
 * @returns 冲突准入结果
 */
const buildConflict = (
  reason: TorrentDuplicateReason,
  infoHash: string,
  targetDir: string,
  candidate: BtDuplicateCandidate | undefined,
  canCreateCopy: boolean,
): BtDuplicateAdmission => ({
  action: 'conflict',
  conflict: {
    reason,
    infoHash,
    targetDir,
    existingTaskId: candidate?.gid ?? null,
    existingTaskName: candidate?.name ?? null,
    existingTaskStatus: candidate?.status ?? null,
    canCreateCopy,
  },
});

/**
 * 检查 BT 任务是否重复
 * @param candidates 候选任务列表
 * @param input 检查输入
 * @returns 准入结果
 */
export const inspectBtDuplicate = (
  candidates: readonly BtDuplicateCandidate[],
  input: InspectBtDuplicateInput,
): BtDuplicateAdmission => {
  const infoHash = normalizeBtInfoHash(input.infoHash);
  if (!infoHash) {
    return { action: 'create' };
  }
  const targetDir = outputPathIdentity(input.saveDir);
  const requestedSelection = normalizeSelection(input.selectedFiles);
  const sameHash = candidates.filter(
    (candidate) =>
      candidate.gid !== input.excludeGid &&
      candidate.status !== 'removed' &&
      normalizeBtInfoHash(candidate.infoHash) === infoHash,
  );
  if (sameHash.length === 0) {
    return { action: 'create' };
  }

  if (input.duplicatePolicy === 'use-existing') {
    return { action: 'reuse', gid: sameHash[0].gid };
  }

  const active = sameHash.find((candidate) => candidate.registered);
  if (active) {
    return buildConflict('active-info-hash', infoHash, targetDir, active, false);
  }

  const sameDir = sameHash.filter(
    (candidate) => outputPathIdentity(candidate.dir) === targetDir,
  );
  const exact = sameDir.find(
    (candidate) =>
      requestedSelection.length > 0 &&
      selectionsEqual(
        normalizeSelection(candidate.selectedFiles),
        requestedSelection,
      ),
  );

  if (input.duplicatePolicy === 'reuse' && exact) {
    return { action: 'reuse', gid: exact.gid };
  }
  if (input.duplicatePolicy === 'reuse' && sameDir.length > 0) {
    return buildConflict(
      'selection-mismatch',
      infoHash,
      targetDir,
      sameDir[0],
      true,
    );
  }
  return { action: 'create' };
};

/**
 * 以 info hash 为粒度串行执行检查与引擎准入
 * aria2 全局注册 info hash，两个并发请求不能同时看到空的候选集
 * @param infoHash 种子 info hash
 * @returns 释放函数
 */
export const acquireBtInfoHashAdmission = async (
  infoHash: string,
): Promise<() => void> => {
  const key = normalizeBtInfoHash(infoHash) ?? infoHash.trim().toLowerCase();
  const admissionKey = `hash:${key}`;
  const previous = admissionTails.get(admissionKey) ?? Promise.resolve();
  let releaseCurrent!: () => void;
  const current = new Promise<void>((resolve) => {
    releaseCurrent = resolve;
  });
  admissionTails.set(admissionKey, current);
  await previous;

  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    releaseCurrent();
    if (admissionTails.get(admissionKey) === current) {
      admissionTails.delete(admissionKey);
    }
  };
};
