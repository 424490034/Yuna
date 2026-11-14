import type { TorrentMetadata } from '../utils/torrent';

/** 旧版任务迁移原因 */
export type LegacyReason =
  | 'fresh-download-required'
  | 'verification-required'
  | 'progress-retained'
  | 'activation-unavailable'
  | 'metadata-required'
  | 'selection-required'
  | 'request-settings-required'
  | 'mirrors-unsupported'
  | 'unsupported-options'
  | 'invalid-record'
  | 'unsafe-path'
  | 'already-imported'
  | 'deleted-import'
  | 'path-conflict'
  | 'changed-source'
  | 'not-selected'
  | 'stopped'
  | 'commit-failed';

/** 旧版任务类型 */
export type LegacyItemType = 'http' | 'bt' | 'magnet' | 'unknown';

/** 旧版任务来源 */
export interface LegacySource {
  /** 来源根目录（realpath 结果） */
  root: string;
  /** 来源目录身份（设备号:inode） */
  identity: string;
}

/** 旧版来源文件快照 */
export interface LegacySnapshotFile {
  /** 相对根目录的路径 */
  relativePath: string;
  /** 文件字节 */
  bytes: Buffer;
  /** 内容摘要 */
  digest: string;
  /** 文件身份 */
  identity?: string;
}

/** 旧版会话条目中可公开的请求选项名 */
export const LEGACY_REQUEST_OPTION_NAMES = [
  'header',
  'referer',
  'http-user',
  'http-passwd',
  'user-agent',
  'no-netrc',
] as const;

/** 旧版会话条目 */
export interface LegacySessionEntry {
  /** 稳定条目键 */
  itemKey: string;
  /** 原始内容摘要 */
  digest: string;
  /** 旧 GID（仅记录，不复用） */
  gid: string | null;
  /** 资源地址列表 */
  uris: string[];
  /** 已识别选项 */
  options: Record<string, string>;
  /** 全部选项对 */
  optionPairs: Array<readonly [string, string]>;
  /** 请求选项名 */
  requestOptions: string[];
  /** 被忽略的选项名 */
  ignoredOptions: string[];
  /** 解析阶段原因 */
  reason: LegacyReason | null;
  /** 请求选项值（仅内存使用，不进入预览） */
  requestValues: Record<string, string[]>;
  /** Tracker 列表 */
  trackers: string[];
}

/** 迁移预览条目 */
export interface LegacyImportItem {
  /** 条目标识 */
  itemId: string;
  /** 显示名称 */
  name: string;
  /** 原始下载目录 */
  saveDir: string | null;
  /** 任务类型 */
  type: LegacyItemType;
  /** 是否可选择 */
  selectable: boolean;
  /** 预检原因 */
  reason: LegacyReason;
  /** 输出路径 */
  outputPath: string | null;
  /** 请求选项名 */
  requestOptions?: string[];
  /** 被忽略的选项名 */
  ignoredOptions?: string[];
  /** 不支持的选项名 */
  unsupportedOptions?: string[];
  /** 旧 GID */
  legacyGid?: string | null;
  /** Tracker 列表 */
  trackers?: string[];
  /** 已选文件序号（1 起） */
  selectedFiles?: number[];
  /** 选择是否已知 */
  selectionKnown?: boolean;
}

/** 迁移候选（仅主进程使用） */
export interface LegacyCandidate {
  /** 预览条目 */
  item: LegacyImportItem;
  /** 会话条目 */
  entry: LegacySessionEntry;
  /** 输出路径 */
  outputPath: string | null;
  /** 种子元数据 */
  torrent: TorrentMetadata | null;
  /** 种子相对路径 */
  torrentRelativePath: string | null;
  /** 种子字节 */
  torrentBytes: Buffer | null;
  /** 已选文件序号（1 起） */
  selectedFiles: number[];
  /** 选择是否已知 */
  selectionKnown: boolean;
  /** Tracker 列表 */
  trackers: string[];
}

/** 扫描快照 */
export interface LegacySnapshot {
  /** 来源 */
  source: LegacySource;
  /** 来源标识 */
  sourceId: string;
  /** 快照摘要 */
  digest: string;
  /** 快照文件 */
  files: LegacySnapshotFile[];
  /** 候选列表 */
  candidates: LegacyCandidate[];
  /** 旧应用是否仍在运行 */
  running: boolean;
}

/** 迁移来源信息 */
export interface LegacyImportSource {
  /** 来源句柄 */
  sourceHandle: string;
  /** 来源名称 */
  name: string;
  /** 来源路径 */
  dataPath: string;
}

/** 迁移预览 */
export interface LegacyImportPreview {
  /** 预览标识 */
  previewId: string;
  /** 来源句柄 */
  sourceHandle: string;
  /** 来源名称 */
  sourceName: string;
  /** 条目列表 */
  items: LegacyImportItem[];
  /** 旧应用是否仍在运行 */
  running: boolean;
  /** 是否支持检查点导入 */
  checkpointImportAvailable: boolean;
  /** 过期时间 */
  expiresAt: number;
}

/** 迁移执行阶段 */
export type LegacyRunStage =
  | 'backing-up'
  | 'committing'
  | 'completed'
  | 'cancelled'
  | 'failed';

/** 单条迁移结果 */
export interface LegacyImportReportItem extends LegacyImportItem {
  /** 处理结果 */
  outcome: 'imported' | 'skipped' | 'failed' | 'unprocessed';
  /** 新任务 GID */
  taskId: string | null;
  /** 激活状态 */
  activation?: 'inactive' | 'activating' | 'active';
}

/** 迁移报告 */
export interface LegacyImportReport {
  /** 运行标识 */
  runId: string;
  /** 当前阶段 */
  stage: LegacyRunStage;
  /** 已处理数量 */
  processed: number;
  /** 总数 */
  total: number;
  /** 导入数量 */
  imported: number;
  /** 是否已创建备份 */
  backupCreated: boolean;
  /** 备份目录 */
  backupPath?: string;
  /** 逐项结果 */
  items: LegacyImportReportItem[];
}

/** 来源识别结果 */
export interface LegacyDetectResult {
  /** 已识别来源 */
  sources: LegacyImportSource[];
  /** 未识别路径 */
  rejected: Array<{ dataPath: string; errorCode: string }>;
}

/** 迁移存储账本记录 */
export interface LegacyLedgerRecord {
  /** 来源标识 */
  sourceId: string;
  /** 条目键 */
  itemKey: string;
  /** 条目摘要 */
  entryDigest: string;
  /** 任务 GID */
  taskId: string;
  /** 激活状态 */
  activation: 'inactive' | 'activating' | 'active';
  /** 记录状态 */
  state: 'imported' | 'deleted';
}

/** 旧引擎能力 */
export interface LegacyEngineCapabilities {
  /** 引擎是否可用 */
  available: boolean;
  /** 是否支持 HTTP 续传 */
  supportsHttp: boolean;
  /** 是否支持 BT 任务 */
  supportsBt: boolean;
  /** 是否支持检查点导入 */
  supportsCheckpoint: boolean;
  /** 引擎版本 */
  version: string | null;
  /** 不可用原因 */
  reason: string | null;
}

/** 旧引擎适配接口 */
export interface LegacyImportEngine {
  /** 探测引擎能力 */
  capabilities?(): Promise<LegacyEngineCapabilities>;
  /** 添加 HTTP 任务 */
  addHttp(input: {
    uris: string[];
    options: Record<string, string>;
  }): Promise<string>;
  /** 添加 BT 任务 */
  addTorrent(input: {
    torrentBase64: string;
    options: Record<string, string>;
  }): Promise<string>;
  /** 激活任务 */
  activate(gid: string): Promise<void>;
}

/** 引擎网关提供者 */
export type LegacyImportEngineProvider = () => LegacyImportEngine | null;
