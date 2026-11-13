import type { Aria2TaskStatus } from '../types/monitor';
import type { TorrentFileEntry } from '../utils/torrent';
import type { BtDuplicateCandidate, BtDuplicatePolicy } from './btDuplicatePolicy';

/** 磁力元数据会话事件类型 */
export type MagnetMetadataEventType =
  | 'magnet-metadata-ready'
  | 'magnet-metadata-settled'
  | 'magnet-metadata-timeout'
  | 'magnet-metadata-failed'
  | 'bt-duplicate-conflict';

/** 磁力元数据设置 */
export interface MagnetMetadataSettings {
  /** 是否启用添加前文件选择 */
  enabled: boolean;
  /** 超时后是否自动下载全部文件 */
  autoDownload: boolean;
  /** 选择超时时间（秒） */
  timeoutSeconds: number;
}

/** 默认磁力元数据设置 */
export const DEFAULT_MAGNET_METADATA_SETTINGS: MagnetMetadataSettings = {
  enabled: true,
  autoDownload: true,
  timeoutSeconds: 30,
};

/** 元数据会话阶段 */
export type MagnetMetadataPhase =
  | 'fetching'
  | 'ready'
  | 'finalizing'
  | 'quarantined';

/** 引擎最小接口 */
export interface MagnetMetadataEngine {
  /** 添加 URI 任务 */
  addUri(params: {
    uris: string[];
    options?: Record<string, unknown>;
  }): Promise<string[]>;
  /** 添加种子任务 */
  addTorrent(params: {
    torrent: string;
    options?: Record<string, unknown>;
  }): Promise<string>;
  /** 强制移除任务 */
  forceRemoveTask(params: { gid: string }): Promise<unknown>;
  /** 移除任务结果 */
  removeTaskResult(params: { gid: string }): Promise<unknown>;
  /** 查询任务状态 */
  tellStatus?(params: { gid: string }): Promise<unknown>;
}

/** 元数据会话依赖 */
export interface MagnetMetadataDeps {
  /** 获取引擎客户端 */
  getEngine: () => MagnetMetadataEngine | undefined;
  /** 获取指定 info hash 的 BT 候选任务 */
  getCandidates: (
    infoHash: string,
  ) => Promise<BtDuplicateCandidate[]> | BtDuplicateCandidate[];
  /** 读取磁力元数据设置 */
  getSettings: () => MagnetMetadataSettings;
  /** 创建元数据临时目录 */
  makeMetadataDir: () => Promise<string>;
  /** 读取保存的种子字节 */
  readTorrentFile: (
    metadataDir: string,
    infoHash: string,
  ) => Promise<Buffer | null>;
  /** 删除元数据临时目录 */
  removeMetadataDir: (metadataDir: string) => Promise<void>;
  /** 持久化种子缓存 */
  persistTorrent: (infoHash: string, base64: string) => void;
  /** 推送事件到渲染进程 */
  emit: (type: MagnetMetadataEventType, data: unknown) => void;
  /** 当前时间 */
  now?: () => number;
  /** 定时器 */
  schedule?: (
    callback: () => void,
    delayMs: number,
  ) => ReturnType<typeof setTimeout>;
  /** 取消定时器 */
  cancelSchedule?: (handle: ReturnType<typeof setTimeout>) => void;
  /** 告警日志 */
  logWarn?: (message: string, error?: unknown) => void;
}

/** 元数据提交输入 */
export interface SubmitMagnetMetadataInput {
  /** 磁力链接 */
  magnetUri: string;
  /** 保存目录 */
  saveDir: string;
  /** 额外 URI */
  extraUris?: string[];
  /** 原始任务选项 */
  options?: Record<string, unknown>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
}

/** 元数据提交结果 */
export type SubmitMagnetMetadataResult =
  | { kind: 'metadata'; gid: string }
  | { kind: 'reuse'; gid: string }
  | { kind: 'passthrough' };

/** 元数据就绪事件载荷 */
export interface MagnetMetadataReadyPayload {
  /** 元数据任务 GID */
  gid: string;
  /** 种子 info hash */
  infoHash: string;
  /** 任务名称 */
  name: string;
  /** 保存目录 */
  saveDir: string;
  /** 原始磁力链接 */
  magnetUri: string;
  /** 种子 base64 */
  torrentBase64: string;
  /** 文件列表 */
  files: TorrentFileEntry[];
  /** 是否多文件任务 */
  multiFile: boolean;
  /** 超时秒数 */
  timeoutSeconds: number;
  /** 是否超时自动下载 */
  autoDownload: boolean;
  /** 截止时间 */
  deadlineAt: number;
}

/** 元数据结束事件载荷 */
export interface MagnetMetadataSettledPayload {
  /** 元数据任务 GID */
  gid: string;
  /** 最终任务 GID */
  newGid: string;
  /** 是否自动完成 */
  auto: boolean;
}

/** 元数据失败事件载荷 */
export interface MagnetMetadataFailurePayload {
  /** 元数据任务 GID */
  gid: string;
  /** 任务名称 */
  name: string;
  /** 可读失败原因 */
  message: string;
}

/** 元数据任务观测快照 */
export interface MagnetMetadataObservedTask {
  /** 任务 GID */
  gid: string;
  /** 任务状态 */
  status: Aria2TaskStatus;
}

/** 元数据最终确认输入 */
export interface FinalizeMagnetMetadataInput {
  /** 元数据任务 GID */
  gid: string;
  /** 已选文件序号（1 基） */
  selectedFiles: readonly number[];
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 用户确认后的保存目录 */
  saveDir?: string;
  /** 是否超时自动完成 */
  auto?: boolean;
}

/** 元数据会话快照 */
export interface MagnetMetadataSessionSnapshot {
  /** 元数据任务 GID */
  gid: string;
  /** 种子 info hash */
  infoHash: string;
  /** 任务名称 */
  name: string;
  /** 保存目录 */
  saveDir: string;
  /** 当前阶段 */
  phase: MagnetMetadataPhase;
  /** 文件列表 */
  files: TorrentFileEntry[];
  /** 是否多文件任务 */
  multiFile: boolean;
}
