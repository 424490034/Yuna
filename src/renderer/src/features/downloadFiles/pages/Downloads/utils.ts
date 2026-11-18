import { localized, t } from '../../i18n';
import { getByteUnitBase } from '../../utils/byteUnits';
import { classifyAria2TaskError } from '../../../../../../shared/download/taskErrorDiagnosis';
import type {
  Aria2MonitorTask,
  DownloadTaskTone,
  DownloadTaskType,
  DownloadTaskView,
} from './types';

/** 默认列配置 */
export const DEFAULT_COLUMNS = localized([
  { id: 'name', label: "Name", width: 240, minWidth: 160, visible: true, numeric: false },
  { id: 'size', label: "Size", width: 84, minWidth: 72, visible: true, numeric: true },
  { id: 'progress', label: "Progress", width: 104, minWidth: 100, visible: true, numeric: true },
  { id: 'status', label: "Status", width: 100, minWidth: 80, visible: true, numeric: false },
  { id: 'down', label: "Download", width: 128, minWidth: 110, visible: true, numeric: true },
  { id: 'up', label: "Upload", width: 128, minWidth: 110, visible: true, numeric: true },
  { id: 'eta', label: "Remaining", width: 112, minWidth: 100, visible: true, numeric: true },
  { id: 'connections', label: "Connections", width: 112, minWidth: 72, visible: true, numeric: true },
  { id: 'createdAt', label: "Created at", width: 176, minWidth: 140, visible: true, numeric: false },
  { id: 'finishedAt', label: "Completed at", width: 176, minWidth: 140, visible: true, numeric: false },
] as const);

/** 状态文案映射 */
export const STATUS_TEXT: Record<string, string> = localized({
  active: "Downloading",
  waiting: "Queued",
  paused: "Paused",
  complete: "Completed",
  error: "Error",
  removed: "Removed",
});

/**
 * 状态归一化为色调
 * @param status 原始状态
 * @returns 色调
 */
export const toTone = (status: string): DownloadTaskTone => {
  switch (status) {
    case 'active':
      return 'downloading';
    case 'waiting':
      return 'queued';
    case 'paused':
      return 'paused';
    case 'complete':
      return 'completed';
    case 'error':
      return 'error';
    case 'removed':
      return 'neutral';
    default:
      return 'neutral';
  }
};

/**
 * 格式化字节数
 * @param bytes 字节数
 * @param decimals 小数位
 * @returns 可读文本
 */
export const formatBytes = (bytes: number, decimals = 1) => {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0 B';
  }
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const base = getByteUnitBase();
  const index = Math.min(
    units.length - 1,
    Math.floor(Math.log(bytes) / Math.log(base)),
  );
  const value = bytes / base ** index;
  return `${value.toFixed(index === 0 ? 0 : decimals)} ${units[index]}`;
};

/**
 * 格式化速度
 * @param bytesPerSecond 每秒字节数
 * @returns 可读文本
 */
export const formatSpeed = (bytesPerSecond: number) => {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) {
    return '—';
  }
  return `${formatBytes(bytesPerSecond, 1)}/s`;
};

/**
 * 格式化时长
 * @param seconds 秒数
 * @returns HH:MM:SS
 */
export const formatDuration = (seconds: number | null) => {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) {
    return '—';
  }
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  return [hours, minutes, secs]
    .map((item) => `${item}`.padStart(2, '0'))
    .join(':');
};

/**
 * 格式化任务时间
 * @param time 时间戳
 * @returns 短日期时间
 */
export const formatTaskTime = (time: number) => {
  if (!time) {
    return '—';
  }
  const date = new Date(time);
  const now = new Date();
  const sameYear = date.getFullYear() === now.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  const hours = `${date.getHours()}`.padStart(2, '0');
  const minutes = `${date.getMinutes()}`.padStart(2, '0');
  const seconds = `${date.getSeconds()}`.padStart(2, '0');
  return sameYear
    ? `${month}-${day} ${hours}:${minutes}:${seconds}`
    : `${date.getFullYear()}-${month}-${day} ${hours}:${minutes}`;
};

/**
 * 从文件名推断任务类型
 * @param task 监控任务
 * @returns 任务类型
 */
export const getTaskType = (task: Aria2MonitorTask): DownloadTaskType => {
  if (task.isBitTorrent) {
    return 'bt';
  }
  const name = task.name.toLowerCase();
  if (name.startsWith('magnet:')) {
    return 'magnet';
  }
  if (name.endsWith('.metalink') || name.endsWith('.meta4')) {
    return 'metalink';
  }
  if (name.startsWith('ftp:')) {
    return 'ftp';
  }
  return 'http';
};

/**
 * 转换监控任务为视图模型
 * @param task 监控任务
 * @param createdAt 创建时间
 * @param finishedAt 完成时间
 * @returns 视图模型
 */
export const toTaskView = (
  task: Aria2MonitorTask,
  createdAt = 0,
  finishedAt = 0,
): DownloadTaskView => {
  const remainingBytes = Math.max(0, task.totalLength - task.completedLength);
  const etaSeconds =
    task.downloadSpeed > 0 && remainingBytes > 0
      ? remainingBytes / task.downloadSpeed
      : null;
  const status = task.errorCode !== '0' ? 'error' : task.status;
  // 是否存在需要诊断的错误
  const hasTaskError =
    (Boolean(task.errorCode) && task.errorCode !== '0') ||
    task.errorMessage.trim().length > 0;
  // 错误分类与修复建议
  const errorDiagnosis = hasTaskError
    ? classifyAria2TaskError({
        errorCode: task.errorCode,
        errorMessage: task.errorMessage,
      })
    : undefined;
  const isSeeding =
    task.isBitTorrent &&
    task.status === 'active' &&
    (Boolean(task.seeder) ||
      (task.totalLength > 0 && task.completedLength >= task.totalLength));

  return {
    id: task.gid,
    name: task.name || task.gid,
    type: getTaskType(task),
    status,
    tone: isSeeding ? 'seeding' : toTone(status),
    statusText: isSeeding ? t("Seeding") : (STATUS_TEXT[status] ?? status),
    totalBytes: task.totalLength,
    completedBytes: task.completedLength,
    downloadSpeed: task.downloadSpeed,
    uploadSpeed: task.uploadSpeed,
    connections: task.connections,
    etaSeconds,
    dir: task.dir,
    filePath: task.filePath,
    errorCode: task.errorCode,
    createdAt,
    finishedAt,
    errorMessage: task.errorMessage,
    errorDiagnosis,
    isBitTorrent: task.isBitTorrent,
    canManageStorage: task.canManageStorage,
    uris: task.uris ?? [],
    infoHash: task.infoHash,
    isSeeding,
  };
};

/**
 * 计算任务进度
 * @param task 任务
 * @returns 0-100
 */
export const getProgress = (task: DownloadTaskView) => {
  if (task.totalBytes <= 0) {
    return task.status === 'complete' ? 100 : 0;
  }
  return Math.min(100, (task.completedBytes / task.totalBytes) * 100);
};

/**
 * 计算端点剩余时间文本
 * @param task 任务
 * @returns 文本
 */
export const getEtaText = (task: DownloadTaskView) => {
  if (task.status === 'complete') {
    return '00:00:00';
  }
  return formatDuration(task.etaSeconds);
};

/**
 * 计算网格模板
 * @param columns 可见列
 * @returns CSS grid-template-columns
 */
export const buildGridTemplate = (
  columns: Array<{ id: string; width: number }>,
) => {
  const parts = columns.map((column) =>
    column.id === 'name'
      ? `minmax(${column.width}px, 1fr)`
      : `${column.width}px`,
  );
  return `36px ${parts.join(' ')}`;
};
