import type {
  BridgeTaskDetail,
  BridgeTaskStatus,
  BridgeTaskType,
} from './types';

/** Minimal aria2 task shape used by the bridge */
interface Aria2TaskRecord {
  /** Task identifier */
  gid?: unknown;
  /** Raw status */
  status?: unknown;
  /** Total bytes */
  totalLength?: unknown;
  /** Completed bytes */
  completedLength?: unknown;
  /** Download speed */
  downloadSpeed?: unknown;
  /** Output directory */
  dir?: unknown;
  /** Files */
  files?: unknown;
  /** BitTorrent metadata */
  bittorrent?: unknown;
  /** Error message */
  errorMessage?: unknown;
  /** Error code */
  errorCode?: unknown;
  /** Info hash */
  infoHash?: unknown;
}

/** Convert unknown to finite non-negative number */
const toNumber = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
};

/** Convert aria2 status to bridge status */
const normalizeStatus = (value: unknown): BridgeTaskStatus => {
  switch (value) {
    case 'active':
      return 'downloading';
    case 'waiting':
      return 'queued';
    case 'paused':
      return 'paused';
    case 'complete':
      return 'completed';
    case 'error':
      return 'failed';
    case 'removed':
      return 'removed';
    default:
      return 'failed';
  }
};

/** Read nested object */
const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;

/** Resolve display name */
const resolveName = (task: Aria2TaskRecord): string => {
  const torrent = asRecord(task.bittorrent);
  const info = torrent ? asRecord(torrent.info) : undefined;
  const torrentName = typeof info?.name === 'string' ? info.name.trim() : '';
  if (torrentName) {
    return torrentName;
  }
  if (Array.isArray(task.files)) {
    const first = asRecord(task.files[0]);
    const filePath = typeof first?.path === 'string' ? first.path : '';
    const segments = filePath.split(/[\\/]/);
    const name = segments[segments.length - 1] ?? '';
    if (name) {
      return name;
    }
  }
  return typeof task.gid === 'string' ? task.gid : 'download';
};

/** 读取首个任务地址 */
const readFirstUri = (task: Aria2TaskRecord): string => {
  const files = Array.isArray(task.files) ? task.files : [];
  const first = asRecord(files[0]);
  const uris = first && Array.isArray(first.uris) ? first.uris : [];
  for (const uri of uris) {
    if (typeof uri === 'string' && uri) {
      return uri;
    }
  }
  return '';
};

/** 推断 aria2 任务类型 */
const resolveAria2Type = (task: Aria2TaskRecord): BridgeTaskType => {
  const uri = readFirstUri(task);
  if (uri.startsWith('magnet:')) {
    return 'magnet';
  }
  if (task.bittorrent) {
    return 'bt';
  }
  if (uri.startsWith('ftp:') || uri.startsWith('ftps:')) {
    return 'ftp';
  }
  if (/\.(meta4|metalink)(\?|$)/i.test(uri)) {
    return 'metalink';
  }
  return 'http';
};

/** 读取任务完成路径 */
const resolveFinalPath = (
  task: Aria2TaskRecord,
  status: BridgeTaskStatus,
): string | null => {
  if (status !== 'completed') {
    return null;
  }
  const files = Array.isArray(task.files) ? task.files : [];
  const first = asRecord(files[0]);
  return typeof first?.path === 'string' && first.path ? first.path : null;
};

/** 计算剩余秒数 */
const resolveEta = (
  bytesDone: number,
  bytesTotal: number,
  speedBps: number,
): number | null => {
  if (bytesTotal <= 0 || speedBps <= 0) {
    return null;
  }
  const remaining = bytesTotal - bytesDone;
  return remaining > 0 ? Math.ceil(remaining / speedBps) : 0;
};

/** 读取 BT 信息哈希 */
const resolveInfoHash = (task: Aria2TaskRecord): string | null => {
  if (typeof task.infoHash === 'string' && task.infoHash) {
    return task.infoHash;
  }
  const torrent = asRecord(task.bittorrent);
  const info = torrent ? asRecord(torrent.info) : undefined;
  return typeof info?.infoHash === 'string' && info.infoHash
    ? info.infoHash
    : null;
};

/**
 * 将 aria2 记录转换为扩展任务
 * @param value 原始记录
 * @returns 扩展任务或 undefined
 */
export const toAria2Detail = (value: unknown): BridgeTaskDetail | undefined => {
  const task = asRecord(value) as Aria2TaskRecord | undefined;
  const id = typeof task?.gid === 'string' ? task.gid : '';
  if (!task || !id) {
    return undefined;
  }
  const bytesDone = toNumber(task.completedLength);
  const bytesTotal = toNumber(task.totalLength);
  const speedBps = toNumber(task.downloadSpeed);
  const status = normalizeStatus(task.status);
  return {
    id,
    type: resolveAria2Type(task),
    name: resolveName(task),
    status,
    bytesDone,
    bytesTotal,
    speedBps,
    progress:
      bytesTotal > 0 ? Math.min(1, Math.max(0, bytesDone / bytesTotal)) : 0,
    dir: typeof task.dir === 'string' ? task.dir : '',
    error:
      typeof task.errorMessage === 'string' && task.errorMessage
        ? task.errorMessage
        : null,
    errorCode:
      typeof task.errorCode === 'string' && task.errorCode
        ? task.errorCode
        : null,
    etaSec: resolveEta(bytesDone, bytesTotal, speedBps),
    createdAt: 0,
    finishedAt: 0,
    finalPath: resolveFinalPath(task, status),
    infoHash: resolveInfoHash(task),
  };
};
