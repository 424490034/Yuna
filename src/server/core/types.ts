/**
 * Headless Server 核心类型定义
 * 该层不依赖 Electron，便于在 Docker/NAS/纯 Node 环境中复用
 */

import type { ServerSettings } from './settings';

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
  /** 设置 BT 任务选中的文件 */
  setTaskFiles(gid: string, indexes: number[]): Promise<void>;
  /** 添加任务并返回 GID 列表 */
  addTasks(input: AddTaskInput): Promise<string[]>;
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
  updateSettings(input: Partial<ServerSettings>): Promise<ServerSettings>;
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
  /** 数据目录 */
  dataDir: string;
  /** 设置文件路径 */
  settingsFile: string;
  /** 历史文件路径 */
  historyFile: string;
  /** 历史最大保留条数 */
  maxHistory: number;
  /** 历史采集间隔（毫秒） */
  historyPollMs: number;
  /** 是否启用远程扩展桥 */
  remoteExtensionEnabled: boolean;
  /** 远程扩展公开 WebSocket 地址 */
  remoteExtensionPublicUrl: string;
  /** 桥接数据目录 */
  bridgeDataDir: string;
  /** Web UI 静态目录 */
  webDir: string;
}
