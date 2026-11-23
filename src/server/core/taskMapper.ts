import path from 'node:path';
import type { TaskDto, TaskFileDto } from './types';

/** aria2 原始任务结构（仅声明使用到的字段） */
export interface Aria2TaskRaw {
  /** 任务 ID */
  gid?: string;
  /** 任务状态 */
  status?: string;
  /** 总大小 */
  totalLength?: string;
  /** 已下载大小 */
  completedLength?: string;
  /** 已上传大小 */
  uploadLength?: string;
  /** 下载速度 */
  downloadSpeed?: string;
  /** 上传速度 */
  uploadSpeed?: string;
  /** 连接数 */
  connections?: string;
  /** 保存目录 */
  dir?: string;
  /** 文件列表 */
  files?: Array<{
    /** 文件序号 */
    index?: string;
    /** 文件路径 */
    path?: string;
    /** 文件大小 */
    length?: string;
    /** 已下载大小 */
    completedLength?: string;
    /** 是否选中 */
    selected?: string;
    /** 来源地址 */
    uris?: Array<{ uri?: string; status?: string }>;
  }>;
  /** BT 元信息 */
  bittorrent?: {
    /** 种子信息 */
    info?: { name?: string };
    /** 模式 */
    mode?: string;
    /** 注释 */
    comment?: string;
  };
  /** 信息哈希 */
  infoHash?: string;
  /** BT 种子数 */
  numSeeders?: string;
  /** 是否为做种者 */
  seeder?: string;
  /** 已校验长度 */
  verifiedLength?: string;
  /** 是否等待完整性校验 */
  verifyIntegrityPending?: string;
  /** 错误码 */
  errorCode?: string;
  /** 错误信息 */
  errorMessage?: string;
  /** Tracker 列表 */
  trackers?: Array<{ announce?: string; tier?: string }>;
  /** 任务地址列表 */
  uris?: Array<{ uri?: string; status?: string }>;
  /** 分片长度 */
  pieceLength?: string;
  /** 分片总数 */
  numPieces?: string;
  /** 分片位图 */
  bitfield?: string;
}

/**
 * 安全转换为数字
 * @param value 原始值
 * @returns 数字，非法时为 0
 */
const toNumber = (value: string | undefined): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/**
 * 安全解码 URI
 * @param value 原始值
 * @returns 解码后的值
 */
const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * 从地址推导文件名
 * @param uri 下载地址
 * @returns 文件名或空字符串
 */
const nameFromUri = (uri: string): string => {
  try {
    const parsed = new URL(uri);
    const segment = parsed.pathname.split('/').filter(Boolean).pop() || '';
    return safeDecode(segment);
  } catch {
    return '';
  }
};

/**
 * 解析任务展示名称
 * @param task aria2 原始任务
 * @returns 展示名称
 */
const resolveTaskName = (task: Aria2TaskRaw): string => {
  const btName = task.bittorrent?.info?.name;
  if (btName) {
    return btName;
  }

  const firstFile = (task.files || []).find((file) => file.path);
  if (firstFile?.path) {
    const normalized = firstFile.path.replace(/\\/g, '/');
    return path.posix.basename(normalized);
  }

  const firstUri = task.files?.[0]?.uris?.[0]?.uri;
  if (firstUri) {
    const name = nameFromUri(firstUri);
    if (name) {
      return name;
    }
  }

  return task.gid || 'unknown';
};

/**
 * 映射文件信息
 * @param file aria2 原始文件
 * @returns 文件 DTO
 */
const mapFile = (
  file: NonNullable<Aria2TaskRaw['files']>[number],
): TaskFileDto => {
  const uris = Array.isArray(file.uris)
    ? file.uris
        .map((item) => (typeof item.uri === 'string' ? item.uri : ''))
        .filter((uri) => uri.length > 0)
    : [];

  return {
    index: toNumber(file.index),
    path: file.path || '',
    length: toNumber(file.length),
    completedLength: toNumber(file.completedLength),
    selected: file.selected === 'true',
    uris,
  };
};

/**
 * 计算进度百分比
 * @param completedLength 已下载大小
 * @param totalLength 总大小
 * @returns 百分比或 null
 */
const resolveProgress = (
  completedLength: number,
  totalLength: number,
): number | null => {
  if (totalLength <= 0) {
    return null;
  }
  const value = (completedLength / totalLength) * 100;
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
};

/**
 * 映射 BT 可选字段，仅在原始数据存在时输出
 * @param task aria2 原始任务
 * @returns BT 可选字段
 */
const mapBtFields = (
  task: Aria2TaskRaw,
): Pick<
  TaskDto,
  | 'infoHash'
  | 'bittorrentName'
  | 'metadataReady'
  | 'numSeeders'
  | 'seeder'
  | 'verifiedLength'
  | 'verifyIntegrityPending'
> => {
  const fields: Pick<
    TaskDto,
    | 'infoHash'
    | 'bittorrentName'
    | 'metadataReady'
    | 'numSeeders'
    | 'seeder'
    | 'verifiedLength'
    | 'verifyIntegrityPending'
  > = {};

  if (task.infoHash) {
    fields.infoHash = task.infoHash;
  }

  const btName = task.bittorrent?.info?.name;
  if (btName) {
    fields.bittorrentName = btName;
    fields.metadataReady = true;
  }

  if (task.numSeeders !== undefined) {
    fields.numSeeders = toNumber(task.numSeeders);
  }
  if (task.seeder !== undefined) {
    fields.seeder = task.seeder === 'true';
  }
  if (task.verifiedLength !== undefined) {
    fields.verifiedLength = toNumber(task.verifiedLength);
  }
  if (task.verifyIntegrityPending !== undefined) {
    fields.verifyIntegrityPending = task.verifyIntegrityPending === 'true';
  }

  return fields;
};

/**
 * 将 aria2 原始任务映射为稳定 DTO
 * @param task 原始任务
 * @returns 任务 DTO
 */
export const mapAria2Task = (task: Aria2TaskRaw): TaskDto => {
  const totalLength = toNumber(task.totalLength);
  const completedLength = toNumber(task.completedLength);
  return {
    gid: task.gid || '',
    status: task.status || 'unknown',
    name: resolveTaskName(task),
    dir: task.dir || '',
    totalLength,
    completedLength,
    downloadSpeed: toNumber(task.downloadSpeed),
    uploadSpeed: toNumber(task.uploadSpeed),
    progress: resolveProgress(completedLength, totalLength),
    connections: toNumber(task.connections),
    isBt: Boolean(task.bittorrent) || Boolean(task.infoHash),
    ...mapBtFields(task),
    errorCode: task.errorCode || '',
    errorMessage: task.errorMessage || '',
    files: Array.isArray(task.files) ? task.files.map(mapFile) : [],
  };
};

/**
 * 批量映射任务
 * @param tasks 原始任务列表
 * @returns 任务 DTO 列表
 */
export const mapAria2Tasks = (tasks: Aria2TaskRaw[]): TaskDto[] => {
  return tasks.map(mapAria2Task);
};
