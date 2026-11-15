import { parseMagnetIdentity } from '../../../../../../shared/schemas/magnet-input';
import type { DownloadInputLine } from '../../../../../../shared/lib/download-source-input';
import type { DownloadTaskView } from '../../pages/Downloads/types';
import type { TorrentEntry } from './types';

/** 冲突来源 */
export type DuplicateConflictSource = 'links' | 'torrent';

/** 冲突原因 */
export type DuplicateConflictReason =
  | 'duplicate-uri'
  | 'active-info-hash'
  | 'selection-mismatch'
  | 'existing-files';

/** 冲突处理动作 */
export type ConflictAction = 'view-existing' | 'create-copy' | 'use-existing';

/** 结构化冲突描述 */
export interface DuplicateConflict {
  /** 来源标签页 */
  source: DuplicateConflictSource;
  /** 冲突原因 */
  reason: DuplicateConflictReason;
  /** 展示名称 */
  name: string;
  /** 链接行号 */
  line?: number;
  /** 冲突地址 */
  url?: string;
  /** 已有任务标识 */
  existingTaskId?: string;
  /** 已有任务名称 */
  existingTaskName?: string;
  /** 已有任务状态 */
  existingTaskStatus?: string;
  /** 是否可查看已有任务 */
  canViewExisting: boolean;
  /** 是否可创建副本 */
  canCreateCopy: boolean;
  /** 是否可使用已有文件 */
  canUseExisting: boolean;
}

/** 链接冲突候选 */
export interface LinkConflictCandidate {
  /** 原始行分析结果 */
  line: DownloadInputLine;
  /** 命中的已有任务 */
  task: DownloadTaskView;
}

/** 种子冲突候选 */
export interface TorrentConflictCandidate {
  /** 命中的种子条目 */
  entry?: TorrentEntry;
  /** 命中的磁力链接 */
  magnet?: string;
  /** 展示名称 */
  name: string;
  /** 命中的已有任务 */
  task: DownloadTaskView;
}

/**
 * 归一化 infoHash
 * @param value 原始值
 * @returns 小写哈希
 */
export const normalizeInfoHash = (value: string): string =>
  value.trim().toLowerCase();

/**
 * 解析磁力链接的 v1 infoHash
 * @param uri 地址
 * @returns 小写 v1 哈希或 null
 */
const readMagnetV1Hash = (uri: string): string | null => {
  const identity = parseMagnetIdentity(uri);
  return identity?.kind === 'v1' ? normalizeInfoHash(identity.hash) : null;
};

/**
 * 查找链接命中的已有任务
 * @param line 行分析结果
 * @param uriOwners 地址归属映射
 * @param hashOwners infoHash 归属映射
 * @returns 命中的任务或 undefined
 */
const findLinkTask = (
  line: DownloadInputLine,
  uriOwners: ReadonlyMap<string, DownloadTaskView>,
  hashOwners: ReadonlyMap<string, DownloadTaskView>,
): DownloadTaskView | undefined => {
  const raw = line.raw.trim();
  const direct = uriOwners.get(line.url) ?? uriOwners.get(raw);
  if (direct) {
    return direct;
  }
  const hash = readMagnetV1Hash(line.url);
  return hash ? hashOwners.get(hash) : undefined;
};

/**
 * 收集链接中与已有活动任务冲突的行
 * @param lines 行分析结果
 * @param uriOwners 地址归属映射
 * @param hashOwners infoHash 归属映射
 * @returns 冲突候选
 */
export const findLinkConflictCandidates = (
  lines: readonly DownloadInputLine[],
  uriOwners: ReadonlyMap<string, DownloadTaskView>,
  hashOwners: ReadonlyMap<string, DownloadTaskView>,
): LinkConflictCandidate[] =>
  lines.flatMap((line) => {
    if (!line.valid) {
      return [];
    }
    const task = findLinkTask(line, uriOwners, hashOwners);
    return task ? [{ line, task }] : [];
  });

/**
 * 收集种子条目与磁力链接中重复的项
 * @param entries 种子条目
 * @param magnet 磁力链接
 * @param hashOwners infoHash 归属映射
 * @returns 冲突候选
 */
export const findTorrentConflictCandidates = (
  entries: readonly TorrentEntry[],
  magnet: string,
  hashOwners: ReadonlyMap<string, DownloadTaskView>,
): TorrentConflictCandidate[] => {
  const candidates: TorrentConflictCandidate[] = [];
  entries.forEach((entry) => {
    const infoHash = entry.metadata?.infoHash;
    if (!infoHash) {
      return;
    }
    const task = hashOwners.get(normalizeInfoHash(infoHash));
    if (task) {
      candidates.push({ entry, name: entry.name, task });
    }
  });
  const hash = readMagnetV1Hash(magnet);
  const magnetTask = hash ? hashOwners.get(hash) : undefined;
  if (magnetTask) {
    candidates.push({ magnet, name: magnet, task: magnetTask });
  }
  return candidates;
};

/**
 * 构建链接冲突描述
 * @param candidate 冲突候选
 * @returns 结构化冲突
 */
export const toLinkConflict = (
  candidate: LinkConflictCandidate,
): DuplicateConflict => ({
  source: 'links',
  reason: 'duplicate-uri',
  name: candidate.task.name,
  line: candidate.line.line,
  url: candidate.line.url,
  existingTaskId: candidate.task.id,
  existingTaskName: candidate.task.name,
  existingTaskStatus: candidate.task.status,
  canViewExisting: Boolean(candidate.task.id),
  canCreateCopy: true,
  canUseExisting: readMagnetV1Hash(candidate.line.url) !== null,
});

/**
 * 构建种子冲突描述
 * @param candidate 冲突候选
 * @returns 结构化冲突
 */
export const toTorrentConflict = (
  candidate: TorrentConflictCandidate,
): DuplicateConflict => ({
  source: 'torrent',
  reason: 'active-info-hash',
  name: candidate.name,
  existingTaskId: candidate.task.id,
  existingTaskName: candidate.task.name,
  existingTaskStatus: candidate.task.status,
  canViewExisting: Boolean(candidate.task.id),
  canCreateCopy: true,
  canUseExisting: Boolean(candidate.task.id),
});
