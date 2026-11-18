import type {
  Aria2PeerRaw,
  Aria2ServerRaw,
  Aria2TrackerRaw,
} from './aria2RpcClient';
import type { Aria2TaskRaw } from './taskMapper';
import {
  INSPECTOR_LIMITS,
  sanitizeInspectorOptions,
  sanitizeUri,
  toNumber,
  truncate,
} from './taskInspectorSanitize';
import type {
  TaskDto,
  TaskPeerDto,
  TaskPiecesDto,
  TaskServerDto,
  TaskTrackerDto,
  TaskUriDto,
} from './types';

export { INSPECTOR_LIMITS, sanitizeInspectorOptions, sanitizeUri } from './taskInspectorSanitize';

/**
 * 映射 Tracker 列表
 * @param raw 原始 Tracker 列表
 * @returns Tracker DTO 列表
 */
export const mapInspectorTrackers = (
  raw: Aria2TrackerRaw[] | undefined,
): TaskTrackerDto[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item) => Boolean(item.announce))
    .slice(0, INSPECTOR_LIMITS.trackers)
    .map((item) => ({
      uri: sanitizeUri(item.announce || ''),
      tier: toNumber(item.tier),
    }));
};

/**
 * 映射任务地址列表
 * @param raw 原始地址列表
 * @returns 地址 DTO 列表
 */
export const mapInspectorUris = (
  raw: Array<{ uri?: string; status?: string }> | undefined,
): TaskUriDto[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item) => Boolean(item.uri))
    .slice(0, INSPECTOR_LIMITS.uris)
    .map((item) => ({
      uri: sanitizeUri(item.uri || ''),
      status: typeof item.status === 'string' ? item.status : '',
    }));
};

/**
 * 映射对等节点列表
 * @param raw 原始节点列表
 * @returns 节点 DTO 列表
 */
export const mapInspectorPeers = (
  raw: Aria2PeerRaw[] | undefined,
): TaskPeerDto[] => {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw
    .filter((item) => Boolean(item.ip))
    .slice(0, INSPECTOR_LIMITS.peers)
    .map((item) => ({
      peerId: truncate(typeof item.peerId === 'string' ? item.peerId : '', 128),
      ip: truncate(typeof item.ip === 'string' ? item.ip : '', 64),
      port: toNumber(item.port),
      amChoking: item.amChoking === 'true',
      peerChoking: item.peerChoking === 'true',
      downloadSpeed: toNumber(item.downloadSpeed),
      uploadSpeed: toNumber(item.uploadSpeed),
      seeder: item.seeder === 'true',
    }));
};

/**
 * 映射下载服务器列表
 * @param raw 原始服务器分组
 * @returns 服务器 DTO 列表
 */
export const mapInspectorServers = (
  raw: Aria2ServerRaw[] | undefined,
): TaskServerDto[] => {
  const result: TaskServerDto[] = [];
  if (!Array.isArray(raw)) {
    return result;
  }
  for (const group of raw) {
    const servers = Array.isArray(group.servers) ? group.servers : [];
    for (const server of servers) {
      if (result.length >= INSPECTOR_LIMITS.servers) {
        return result;
      }
      if (!server.uri && !server.currentUri) {
        continue;
      }
      result.push({
        index: toNumber(group.index),
        uri: truncate(sanitizeUri(server.uri || ''), INSPECTOR_LIMITS.serverUri),
        currentUri: truncate(
          sanitizeUri(server.currentUri || ''),
          INSPECTOR_LIMITS.serverUri,
        ),
        downloadSpeed: toNumber(server.downloadSpeed),
      });
    }
  }
  return result;
};

/**
 * 统计位图中的已完成分片
 * @param bitfield 位图
 * @param numPieces 分片总数
 * @returns 已完成分片数
 */
const countCompletedPieces = (bitfield: string, numPieces: number): number => {
  let completed = 0;
  let remaining = numPieces > 0 ? numPieces : Number.MAX_SAFE_INTEGER;
  for (let index = 0; index < bitfield.length && remaining > 0; index += 1) {
    const nibble = Number.parseInt(bitfield[index], 16);
    if (!Number.isFinite(nibble)) {
      break;
    }
    for (let bit = 3; bit >= 0 && remaining > 0; bit -= 1) {
      if ((nibble >> bit) & 1) {
        completed += 1;
      }
      remaining -= 1;
    }
  }
  return completed;
};

/**
 * 映射分片位图信息
 * @param raw 原始任务
 * @returns 分片信息，无相关字段时为 undefined
 */
export const mapInspectorPieces = (
  raw: Aria2TaskRaw,
): TaskPiecesDto | undefined => {
  const bitfield = typeof raw.bitfield === 'string' ? raw.bitfield : '';
  if (
    raw.pieceLength === undefined &&
    raw.numPieces === undefined &&
    !bitfield
  ) {
    return undefined;
  }
  const numPieces = toNumber(raw.numPieces);
  const truncated = bitfield.length > INSPECTOR_LIMITS.bitfield;
  const pieces: TaskPiecesDto = {
    pieceLength: toNumber(raw.pieceLength),
    numPieces,
    bitfield: truncate(bitfield, INSPECTOR_LIMITS.bitfield),
    bitfieldTruncated: truncated,
  };
  if (!truncated && bitfield) {
    pieces.completedPieces = countCompletedPieces(bitfield, numPieces);
  }
  return pieces;
};

/** 检查器附加原始数据 */
export interface TaskInspectorExtras {
  /** 任务选项 */
  options?: Record<string, string>;
  /** 对等节点 */
  peers?: Aria2PeerRaw[];
  /** 下载服务器 */
  servers?: Aria2ServerRaw[];
  /** 任务地址 */
  uris?: Array<{ uri?: string; status?: string }>;
}

/**
 * 在基础任务上追加检查器字段
 * @param task 基础任务
 * @param raw 原始任务
 * @param extras 附加数据
 * @returns 带检查器字段的任务
 */
export const buildTaskInspector = (
  task: TaskDto,
  raw: Aria2TaskRaw,
  extras: TaskInspectorExtras,
): TaskDto => {
  const result: TaskDto = {
    ...task,
    trackers: mapInspectorTrackers(raw.trackers),
    peers: mapInspectorPeers(extras.peers),
    servers: mapInspectorServers(extras.servers),
    options: sanitizeInspectorOptions(extras.options),
    uris: mapInspectorUris(extras.uris ?? raw.uris),
  };
  const pieces = mapInspectorPieces(raw);
  if (pieces) {
    result.pieces = pieces;
  }
  return result;
};
