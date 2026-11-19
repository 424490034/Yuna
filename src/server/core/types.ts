/**
 * Headless Server 核心类型定义
 * 该层不依赖 Electron，便于在 Docker/NAS/纯 Node 环境中复用
 */

import type { ServerSettings, UpdateSettingsOptions } from './settings';
import type {
  ApplySeedTargetResult,
  SeedTargetPatch,
} from '../../main/utils/aria2/seedTarget';

/** 任务查询状态 */
export type TaskQueryStatus = 'all' | 'active' | 'waiting' | 'stopped';

/** 任务查询参数 */
export interface TaskQuery {
  /** 查询范围 */
  status: TaskQueryStatus;
  /** 偏移量 */
  offset: number;
  /** 返回数量上限 */
  limit: number;
}

/** BT 去重策略 */
export type BtDuplicatePolicy = 'reuse' | 'create-copy' | 'use-existing';

/** 任务重加模式 */
export type ReAddMode = 'retry' | 'redownload' | 'reseed';

/** 等待队列移动方向 */
export type MoveDirection = 'up' | 'down' | 'top' | 'bottom';

/** 添加任务入参 */
export interface AddTaskInput {
  /** 下载地址列表，每个地址对应一个独立任务 */
  uris: string[];
  /** 目标目录，未指定时使用服务默认目录 */
  dir?: string;
  /** 输出文件名，仅允许单地址任务使用 */
  out?: string;
  /** 请求头 */
  headers?: Record<string, string>;
  /** Cookie 列表 */
  cookies?: Array<{ name: string; value: string }>;
  /** Referer */
  referrer?: string;
  /** User-Agent */
  userAgent?: string;
  /** 透传给 aria2 的附加选项 */
  options?: Record<string, unknown>;
  /** 磁力任务去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
}

/** 添加种子任务入参 */
export interface AddTorrentInput {
  /** 种子文件 base64 */
  torrent: string;
  /** 目标目录 */
  dir?: string;
  /** 附加的补充下载地址 */
  uris?: string[];
  /** 透传给 aria2 的附加选项 */
  options?: Record<string, unknown>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 可选输出名称，仅单文件种子生效 */
  name?: string;
}

/** 添加原始种子任务入参 */
export interface AddTorrentBufferInput {
  /** 种子文件原始字节 */
  torrent: Buffer;
  /** 目标目录 */
  dir?: string;
  /** 附加的补充下载地址 */
  uris?: string[];
  /** 透传给 aria2 的附加选项 */
  options?: Record<string, unknown>;
  /** 去重策略 */
  duplicatePolicy?: BtDuplicatePolicy;
  /** 可选输出名称，仅单文件种子生效 */
  name?: string;
}

/** 添加种子任务结果 */
export interface AddTorrentResult {
  /** 任务 GID 列表 */
  gids: string[];
  /** 是否复用了已存在的任务 */
  reused: boolean;
  /** 种子 info hash */
  infoHash: string;
}

/** 添加 Metalink 任务入参 */
export interface AddMetalinkInput {
  /** Metalink 文件 base64 */
  metalink: string;
  /** 目标目录 */
  dir?: string;
  /** 透传给 aria2 的附加选项 */
  options?: Record<string, unknown>;
}

/** 单项批量任务结果 */
export interface TaskActionResult {
  /** 任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 失败原因 */
  error: string;
}

/** 批量任务结果 */
export interface BatchTaskResult {
  /** 逐项结果 */
  results: TaskActionResult[];
  /** 任务总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

/** 移动任务入参 */
export interface MoveTasksInput {
  /** 任务 GID 列表 */
  gids: string[];
  /** 移动方向 */
  direction: MoveDirection;
}

/** 移动失败原因 */
export interface MoveTaskFailure {
  /** 任务 GID */
  gid: string;
  /** 失败原因 */
  reason: 'not-waiting' | 'engine-rejected';
}

/** 移动任务结果 */
export interface MoveTasksResult {
  /** 已移动任务 */
  moved: string[];
  /** 位置未变化任务 */
  unchanged: string[];
  /** 失败任务 */
  failed: MoveTaskFailure[];
}

/** 重新添加任务入参 */
export interface ReAddTasksInput {
  /** 任务 GID 列表 */
  gids: string[];
  /** 重加模式 */
  mode: ReAddMode;
  /** 是否允许覆盖已有文件 */
  overwrite?: boolean;
}

/** 单项重新添加结果 */
export interface ReAddTaskItemResult {
  /** 原任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 新任务 GID */
  newGid?: string;
  /** 新任务来源 */
  source?: 'torrent' | 'uri';
  /** 失败原因 */
  error?: string;
}

/** 批量重新添加结果 */
export interface ReAddTaskBatchResult {
  /** 逐项结果 */
  results: ReAddTaskItemResult[];
  /** 任务总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

/** 单项停止做种结果 */
export interface StopSeedingItemResult {
  /** 任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 是否已停止 */
  stopped: boolean;
  /** 失败原因 */
  error: string;
}

/** 批量停止做种结果 */
export interface StopSeedingBatchResult {
  /** 逐项结果 */
  results: StopSeedingItemResult[];
  /** 总任务数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

/** 更新单个任务做种目标入参 */
export interface UpdateSeedTargetInput {
  /** 任务 GID */
  gid: string;
  /** 做种目标补丁 */
  patch: SeedTargetPatch;
}

/** 批量更新任务做种目标入参 */
export interface UpdateSeedTargetsInput {
  /** 任务 GID 列表 */
  gids: string[];
  /** 做种目标补丁 */
  patch: SeedTargetPatch;
}

/** 批量更新做种目标结果 */
export interface UpdateSeedTargetBatchResult {
  /** 逐项结果 */
  results: ApplySeedTargetResult[];
  /** 总任务数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
}

/** 批量删除文件入参 */
export interface DeleteFilesInput {
  /** 任务 GID 列表 */
  gids: string[];
  /** 是否同时删除本地文件，默认 true */
  deleteFiles?: boolean;
}

/** 单项删除文件结果 */
export interface DeleteFilesItemResult {
  /** 任务 GID */
  gid: string;
  /** 是否成功 */
  success: boolean;
  /** 已删除文件数 */
  deletedFiles: number;
  /** 失败原因 */
  error: string;
}

/** 批量删除文件结果 */
export interface DeleteFilesResult {
  /** 逐项结果 */
  results: DeleteFilesItemResult[];
  /** 任务总数 */
  totalCount: number;
  /** 成功数 */
  successCount: number;
  /** 失败数 */
  failedCount: number;
  /** 删除文件总数 */
  deletedFileCount: number;
}

/** 任务文件信息 */
export interface TaskFileDto {
  /** 文件序号 */
  index: number;
  /** 文件绝对路径 */
  path: string;
  /** 文件总大小（字节） */
  length: number;
  /** 已下载大小（字节） */
  completedLength: number;
  /** 是否被选中下载 */
  selected: boolean;
  /** 文件来源地址 */
  uris: string[];
}

/** Tracker 检查信息 */
export interface TaskTrackerDto {
  /** Tracker 地址 */
  uri: string;
  /** Tracker 层级 */
  tier: number;
}

/** 对等节点检查信息 */
export interface TaskPeerDto {
  /** 节点标识 */
  peerId: string;
  /** 节点地址 */
  ip: string;
  /** 节点端口 */
  port: number;
  /** 是否对当前任务限流 */
  amChoking: boolean;
  /** 是否被对端限流 */
  peerChoking: boolean;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
  /** 是否为做种者 */
  seeder: boolean;
}

/** 下载服务器检查信息 */
export interface TaskServerDto {
  /** 文件序号 */
  index: number;
  /** 声明地址 */
  uri: string;
  /** 实际地址 */
  currentUri: string;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
}

/** 任务地址检查信息 */
export interface TaskUriDto {
  /** 下载地址 */
  uri: string;
  /** 地址状态 */
  status: string;
}

/** 分片位图检查信息 */
export interface TaskPiecesDto {
  /** 单个分片长度（字节） */
  pieceLength: number;
  /** 分片总数 */
  numPieces: number;
  /** 分片位图，可能被截断 */
  bitfield: string;
  /** 分片位图是否被截断 */
  bitfieldTruncated: boolean;
  /** 已完成分片数，位图完整时计算 */
  completedPieces?: number;
}

/** 任务对外数据模型 */
export interface TaskDto {
  /** aria2 任务 ID */
  gid: string;
  /** 任务状态 */
  status: string;
  /** 任务展示名称 */
  name: string;
  /** 下载目录 */
  dir: string;
  /** 总大小（字节） */
  totalLength: number;
  /** 已下载大小（字节） */
  completedLength: number;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
  /** 进度百分比，未知时为 null */
  progress: number | null;
  /** 连接数 */
  connections: number;
  /** 是否为 BT 任务 */
  isBt: boolean;
  /** BT 信息哈希 */
  infoHash?: string;
  /** BT 种子名称 */
  bittorrentName?: string;
  /** 磁力/BT 元数据是否已就绪 */
  metadataReady?: boolean;
  /** BT 种子数 */
  numSeeders?: number;
  /** 当前任务是否为做种者 */
  seeder?: boolean;
  /** 已校验长度（字节） */
  verifiedLength?: number;
  /** 是否正在等待完整性校验 */
  verifyIntegrityPending?: boolean;
  /** 错误码 */
  errorCode: string;
  /** 错误信息 */
  errorMessage: string;
  /** 文件列表 */
  files: TaskFileDto[];
  /** Tracker 列表，仅检查接口返回 */
  trackers?: TaskTrackerDto[];
  /** 对等节点列表，仅检查接口返回 */
  peers?: TaskPeerDto[];
  /** 下载服务器列表，仅检查接口返回 */
  servers?: TaskServerDto[];
  /** 安全处理后的任务选项，仅检查接口返回 */
  options?: Record<string, string>;
  /** 任务地址列表，仅检查接口返回 */
  uris?: TaskUriDto[];
  /** 分片位图信息，仅检查接口返回 */
  pieces?: TaskPiecesDto;
}

/** 全局下载统计 */
export interface GlobalStats {
  /** 当前下载速度（字节/秒） */
  downloadSpeed: number;
  /** 当前上传速度（字节/秒） */
  uploadSpeed: number;
  /** 活动任务数 */
  numActive: number;
  /** 等待任务数 */
  numWaiting: number;
  /** 已停止任务数 */
  numStopped: number;
  /** 已停止任务总数 */
  numStoppedTotal: number;
}

/** 引擎状态 */
export interface EngineInfo {
  /** RPC 是否可达 */
  reachable: boolean;
  /** aria2 版本 */
  version: string;
  /** 不可达原因 */
  error: string;
}

/** 下载核心能力接口，Electron 与 Headless 共用契约 */
export interface DownloadCore {
  /** 查询任务列表 */
  listTasks(query: TaskQuery): Promise<TaskDto[]>;
  /** 查询单个任务详情 */
  getTask(gid: string): Promise<TaskDto>;
  /** 查询任务检查器详情，含 Tracker、节点、分片等可选数据 */
  getTaskInspector(gid: string): Promise<TaskDto>;
  /** 设置 BT 任务选中的文件 */
  setTaskFiles(gid: string, indexes: number[]): Promise<void>;
  /** 添加任务并返回 GID 列表 */
  addTasks(input: AddTaskInput): Promise<string[]>;
  /** 添加种子任务 */
  addTorrentTasks(input: AddTorrentInput): Promise<AddTorrentResult>;
  /** 添加原始种子任务 */
  addTorrentBuffer(input: AddTorrentBufferInput): Promise<AddTorrentResult>;
  /** 添加 Metalink 任务 */
  addMetalinkTasks(input: AddMetalinkInput): Promise<string[]>;
  /** 批量暂停任务 */
  batchPause(gids: string[]): Promise<BatchTaskResult>;
  /** 批量恢复任务 */
  batchResume(gids: string[]): Promise<BatchTaskResult>;
  /** 批量删除任务 */
  batchRemove(gids: string[]): Promise<BatchTaskResult>;
  /** 批量移动等待队列任务 */
  moveTasks(input: MoveTasksInput): Promise<MoveTasksResult>;
  /** 批量重新添加任务 */
  reAddTasks(input: ReAddTasksInput): Promise<ReAddTaskBatchResult>;
  /** 批量停止做种 */
  stopSeeding(gids: string[]): Promise<StopSeedingBatchResult>;
  /** 更新单个任务做种目标 */
  updateSeedTarget(input: UpdateSeedTargetInput): Promise<ApplySeedTargetResult>;
  /** 批量更新任务做种目标 */
  updateSeedTargets(
    input: UpdateSeedTargetsInput,
  ): Promise<UpdateSeedTargetBatchResult>;
  /** 批量删除任务及本地文件 */
  deleteFiles(input: DeleteFilesInput): Promise<DeleteFilesResult>;
  /** 取消任务 */
  cancelTask(gid: string): Promise<void>;
  /** 暂停任务 */
  pauseTask(gid: string): Promise<void>;
  /** 恢复任务 */
  resumeTask(gid: string): Promise<void>;
  /** 删除任务或清理已完成记录 */
  removeTask(gid: string): Promise<void>;
  /** 暂停全部任务 */
  pauseAll(): Promise<void>;
  /** 恢复全部任务 */
  resumeAll(): Promise<void>;
  /** 清理全部已停止记录 */
  clearStopped(): Promise<void>;
  /** 查询全局统计 */
  getStats(): Promise<GlobalStats>;
  /** 查询引擎信息 */
  engineInfo(): Promise<EngineInfo>;
  /** 查询代理与 Tracker 设置 */
  getSettings(): Promise<ServerSettings>;
  /** 更新代理与 Tracker 设置 */
  updateSettings(
    input: Partial<ServerSettings>,
    options?: UpdateSettingsOptions,
  ): Promise<ServerSettings>;
  /** 从远程地址同步 Tracker 列表 */
  syncTrackers(url: string): Promise<ServerSettings>;
  /** 查询已停止任务历史 */
  listHistory(query: TaskQuery): Promise<TaskDto[]>;
}

/** 目录策略 */
export interface DirectoryPolicy {
  /** 默认下载目录 */
  defaultDir: string;
  /** 允许写入的目录白名单 */
  allowedDirs: string[];
}

/** 服务端完整配置 */
/** 远程扩展 attestation 受信公钥 */
export interface RemoteExtensionAttestationPublicKey {
  /** 密钥标识 */
  keyId: string;
  /** Ed25519 原始公钥（base64url） */
  publicKey: string;
}

/** 远程扩展 attestation 受信共享密钥 */
export interface RemoteExtensionAttestationSharedSecret {
  /** 密钥标识 */
  keyId: string;
  /** HMAC-SHA256 共享密钥（base64url） */
  secret: string;
}

/** 远程扩展 attestation 策略，配置后强制校验签名 */
export interface RemoteExtensionAttestationPolicy {
  /** 受信 Ed25519 公钥 */
  publicKeys: RemoteExtensionAttestationPublicKey[];
  /** 受信 HMAC-SHA256 共享密钥 */
  sharedSecrets: RemoteExtensionAttestationSharedSecret[];
}

export interface ServerConfig {
  /** 监听地址 */
  host: string;
  /** 监听端口 */
  port: number;
  /** 访问令牌，空字符串表示本机免密 */
  authToken: string;
  /** 操作员令牌文件 */
  operatorTokenFile: string;
  /** 设备令牌文件 */
  deviceTokensFile: string;
  /** TLS 证书文件 */
  tlsCertFile: string;
  /** TLS 私钥文件 */
  tlsKeyFile: string;
  /** 可信代理配置 */
  trustProxy: boolean | string | string[];
  /** 是否绑定本机回环地址 */
  bindLoopback: boolean;
  /** 默认下载目录 */
  downloadDir: string;
  /** 允许的下载目录 */
  allowedDirs: string[];
  /** 任务文件删除模式 */
  deleteMode: 'permanent' | 'trash';
  /** 回收站目录，空字符串表示未配置 */
  trashDir: string;
  /** aria2 JSON-RPC 地址 */
  aria2RpcUrl: string;
  /** aria2 RPC 密钥 */
  aria2Secret: string;
  /** aria2 请求超时（毫秒） */
  aria2TimeoutMs: number;
  /** 允许的下载协议 */
  allowedSchemes: string[];
  /** 单次最多添加任务数 */
  maxTasksPerAdd: number;
  /** 单次查询最大条数 */
  maxTaskQuery: number;
  /** 原始种子上传最大字节数 */
  maxTorrentUploadBytes: number;
  /** 数据目录 */
  dataDir: string;
  /** 设置文件路径 */
  settingsFile: string;
  /** 历史文件路径 */
  historyFile: string;
  /** 终态 journal 文件路径 */
  terminalJournalFile: string;
  /** 历史最大保留条数 */
  maxHistory: number;
  /** 历史采集间隔（毫秒） */
  historyPollMs: number;
  /** GeoIP 数据库文件 */
  geoipDbFile: string;
  /** NAT 诊断状态文件 */
  natDiagnosticsFile: string;
  /** 限速重算间隔（毫秒） */
  speedLimitTickMs: number;
  /** 可选文件日志路径，空表示不写文件 */
  logFile?: string;
  /** 单个日志文件字节上限 */
  logMaxBytes?: number;
  /** 保留的轮转日志文件数量 */
  logMaxFiles?: number;
  /** 是否启用远程扩展桥 */
  remoteExtensionEnabled: boolean;
  /** 远程扩展公开 WebSocket 地址 */
  remoteExtensionPublicUrl: string;
  /** 远程扩展准入来源白名单，空数组表示不启用额外限制 */
  remoteExtensionAllowedOrigins?: string[];
  /** 远程扩展 attestation 策略，未配置时保持既有行为 */
  remoteExtensionAttestation?: RemoteExtensionAttestationPolicy;
  /** 桥接数据目录 */
  bridgeDataDir: string;
  /** 是否启用残留清理 */
  cleanupEnabled?: boolean;
  /** 残留保留天数 */
  cleanupRetentionDays?: number;
  /** 残留清理间隔（毫秒） */
  cleanupIntervalMs?: number;
  /** Web UI 静态目录 */
  webDir: string;
}
