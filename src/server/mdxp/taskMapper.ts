import type { TaskDto } from '../core/types';
import type { MdxpTask, MdxpTaskStatus } from './types';

/** 状态映射 */
const STATUS_MAP: Record<string, MdxpTaskStatus> = {
  active: 'downloading',
  waiting: 'queued',
  paused: 'paused',
  complete: 'completed',
  error: 'error',
  removed: 'error',
};

/** 推断任务类型 */
const resolveType = (task: TaskDto): MdxpTask['type'] => {
  if (task.isBt) {
    const uri = task.files[0]?.uris[0] ?? '';
    return uri.startsWith('magnet:') ? 'magnet' : 'bt';
  }
  const uri = task.files[0]?.uris[0] ?? '';
  return uri.startsWith('ftp:') || uri.startsWith('ftps:') ? 'ftp' : 'http';
};

/** 推断完成路径 */
const resolveFinalPath = (task: TaskDto): string | null => {
  if (task.status !== 'complete') {
    return null;
  }
  return task.files[0]?.path || null;
};

/** 计算剩余时间 */
const resolveEta = (task: TaskDto): number | null => {
  if (task.totalLength <= 0 || task.downloadSpeed <= 0) {
    return null;
  }
  const remaining = task.totalLength - task.completedLength;
  return remaining > 0 ? Math.ceil(remaining / task.downloadSpeed) : 0;
};

/**
 * 将任务 DTO 映射为 MDXP 任务
 * @param task 任务 DTO
 * @returns MDXP 任务
 */
export const toMdxpTask = (task: TaskDto): MdxpTask => {
  const status = STATUS_MAP[task.status] ?? 'error';
  return {
    id: task.gid,
    type: resolveType(task),
    name: task.name,
    status,
    progress: task.progress === null ? null : task.progress / 100,
    bytesDone: task.completedLength,
    bytesTotal: task.totalLength,
    speedBps: task.downloadSpeed,
    etaSec: resolveEta(task),
    saveDir: task.dir,
    error: status === 'error' ? task.errorMessage || null : null,
    errorCode: status === 'error' ? task.errorCode || null : null,
    finalPath: resolveFinalPath(task),
    infoHash: task.infoHash ?? null,
  };
};
