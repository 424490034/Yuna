/**
 * 下载任务状态枚举
 * 与 aria2 tellStatus 的状态值保持一致
 */
export type Aria2TaskStatus =
  | 'active'
  | 'waiting'
  | 'paused'
  | 'complete'
  | 'error'
  | 'removed';

/**
 * 监控任务快照
 * 仅保留下载中心列表、检查器与通知所需字段
 */
export interface Aria2MonitorTask {
  /** 任务唯一标识 */
  gid: string;
  /** 任务名称 */
  name: string;
  /** 任务状态 */
  status: Aria2TaskStatus;
  /** 文件总字节数 */
  totalLength: number;
  /** 已完成字节数 */
  completedLength: number;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
  /** 连接数 */
  connections: number;
  /** 保存目录 */
  dir: string;
  /** 错误码 */
  errorCode: string;
  /** 错误信息 */
  errorMessage: string;
  /** 是否 BitTorrent 任务 */
  isBitTorrent: boolean;
  /** 当前是否作为做种端 */
  seeder?: boolean;
  /** 已连接做种端数量 */
  numSeeders?: number;
  /** 任务链接 */
  uris?: string[];
  /** 主文件路径（用于通知点击定位文件） */
  filePath?: string;
  /** BT InfoHash */
  infoHash?: string;
  /** 是否可管理存储 */
  canManageStorage?: boolean;
  /** 创建时间（毫秒） */
  createdAt: number;
}

/**
 * 单任务速度采样点
 */
export interface Aria2TaskSpeedSample {
  /** 采样时间戳（毫秒） */
  createTime: number;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
  /** 已完成字节数 */
  completedLength: number;
  /** 文件总字节数 */
  totalLength: number;
}

/**
 * 全局速度采样点
 */
export interface Aria2SpeedSample {
  /** 采样时间戳（毫秒） */
  createTime: number;
  /** 下载速度（字节/秒） */
  downloadSpeed: number;
  /** 上传速度（字节/秒） */
  uploadSpeed: number;
  /** 活跃任务数 */
  activeCount: number;
}

/**
 * 活动事件动作
 */
export type Aria2ActivityAction =
  | 'add'
  | 'complete'
  | 'error'
  | 'remove'
  | 'tracker-sync'
  | 'engine';

/**
 * 活动事件记录
 */
export interface Aria2ActivityEvent {
  /** 自增主键 */
  id: number;
  /** 任务标识 */
  gid: string;
  /** 事件动作 */
  action: Aria2ActivityAction;
  /** 事件状态 */
  status: string;
  /** 任务名称 */
  name: string;
  /** 附加详情 */
  detail: string;
  /** 创建时间戳（毫秒） */
  createTime: number;
}

/**
 * 通知分类
 */
export type Aria2NotificationCategory =
  | 'task-complete'
  | 'task-error'
  | 'task-add'
  | 'engine'
  | 'tracker';

/**
 * 通知级别
 */
export type Aria2NotificationSeverity = 'info' | 'warning' | 'error';

/**
 * 通知记录
 */
export interface Aria2NotificationRecord {
  /** 自增主键 */
  id: number;
  /** 幂等键（重复事件不会重复写入） */
  sourceKey: string | null;
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 关联任务标识 */
  gid: string;
  /** 是否已读 */
  isRead: boolean;
  /** 创建时间戳（毫秒） */
  createTime: number;
}

/**
 * 每日传输统计
 */
export interface Aria2TransferDay {
  /** 日期键，格式 YYYY-MM-DD */
  dateKey: string;
  /** 下载字节数 */
  downloadBytes: number;
  /** 上传字节数 */
  uploadBytes: number;
  /** 更新时间戳（毫秒） */
  updatedAt: number;
}

/**
 * 每日任务统计
 */
export interface Aria2TaskDay {
  /** 日期键，格式 YYYY-MM-DD */
  dateKey: string;
  /** 新增任务数 */
  added: number;
  /** 完成任务数 */
  completed: number;
  /** 失败任务数 */
  failed: number;
  /** 更新时间戳（毫秒） */
  updatedAt: number;
}

/**
 * 监控事件类型
 */
export type Aria2MonitorEventType =
  | 'task-updated'
  | 'stats-updated'
  | 'engine-state'
  | 'notification-added'
  | 'notifications-changed'
  | 'task-focus'
  | 'tracker-sync'
  | 'nat-changed'
  | 'activity-updated';

/**
 * 监控事件载荷
 */
export interface Aria2MonitorEventPayload {
  /** 事件类型 */
  type: Aria2MonitorEventType;
  /** 事件数据 */
  data: unknown;
}

/**
 * 引擎状态事件数据
 */
export interface Aria2EngineStateEvent {
  /** 引擎是否在线 */
  online: boolean;
  /** 引擎版本 */
  version: string;
  /** RPC 端口 */
  rpcPort: number;
  /** 失败原因 */
  reason: string;
}

/**
 * Tracker 同步状态
 */
export type Aria2TrackerSyncPhase =
  | 'idle'
  | 'fetching'
  | 'applying'
  | 'failed';

/**
 * 单个 Tracker 源的抓取结果
 */
export interface Aria2TrackerSourceResult {
  /** 源地址 */
  source: string;
  /** 是否成功 */
  success: boolean;
  /** 抓取到的 Tracker 数量 */
  trackerCount: number;
  /** 耗时（毫秒） */
  elapsedMs: number;
  /** 错误信息 */
  error: string;
  /** 完成时间戳（毫秒） */
  finishedAt: number;
}

/**
 * Tracker 同步状态快照
 */
export interface Aria2TrackerSyncState {
  /** 当前阶段 */
  phase: Aria2TrackerSyncPhase;
  /** 是否启用自动同步 */
  autoSync: boolean;
  /** 自动同步间隔（毫秒） */
  intervalMs: number;
  /** 最近一次开始时间 */
  lastAttemptAt: number;
  /** 最近一次成功时间 */
  lastSyncAt: number;
  /** 生效的 Tracker 数量 */
  trackerCount: number;
  /** 逐源结果 */
  results: Aria2TrackerSourceResult[];
  /** 最近一次错误 */
  error: string;
}

/**
 * NAT 外网地址探测结果
 */
export interface Aria2ExternalAddressResult {
  /** 外网 IP */
  ip: string;
  /** 外网端口 */
  port: number;
  /** 使用的 STUN 服务 */
  server: string;
  /** 探测耗时（毫秒） */
  elapsedMs: number;
  /** 错误信息 */
  error: string;
}

/**
 * NAT 端口映射状态
 */
export interface Aria2NatStatus {
  /** 是否启用 UPnP */
  enabled: boolean;
  /** 引擎是否运行 */
  engineRunning: boolean;
  /** 客户端是否激活 */
  clientActive: boolean;
  /** BT 监听端口 */
  btPort: number;
  /** DHT 监听端口 */
  dhtPort: number;
  /** 端口映射状态 */
  mappings: Array<{ port: number; mapped: boolean }>;
  /** 最近一次错误 */
  lastError: string;
  /** 最近一次尝试时间 */
  lastAttemptAt: number;
}
