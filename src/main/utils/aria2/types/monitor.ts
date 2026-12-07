/**
 * 下载任务状态枚举
 * 与 aria2 tellStatus 的状态值保持一致
 */
import type { DownloadTaskSourceId } from '../../../../shared/download/taskSource'
import type { DownloadTaskGroupMeta } from '../../../../shared/download/taskGroup'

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
  /** 下载来源（IDE 内部下载） */
  source?: DownloadTaskSourceId;
  /** IDE 下载批次 */
  group?: DownloadTaskGroupMeta;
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
  | 'task-start'
  | 'engine'
  | 'tracker'
  | 'plugin';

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
  /** IDE 下载批次 */
  group?: DownloadTaskGroupMeta;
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
 * 活动事件精度
 * exact 表示事件发生时被精确观测，recovered 表示断点后恢复补记
 */
export type Aria2ActivityAccuracy = 'exact' | 'recovered';

/**
 * 活动事件类型
 */
export type Aria2ActivityKind = 'submitted' | 'download_completed';

/**
 * 任务活动日聚合
 */
export interface Aria2ActivityDay {
  /** 日期键，格式 YYYY-MM-DD */
  dateKey: string;
  /** 提交任务数 */
  submitted: number;
  /** 下载完成数 */
  downloadCompleted: number;
  /** 恢复补记的下载完成数 */
  recoveredDownloadCompleted: number;
}

/**
 * 活动覆盖率信息
 */
export interface Aria2ActivityCoverage {
  /** 开始统计的时间戳（毫秒） */
  trackingStartedAt: number;
  /** 覆盖率缺口时间戳（毫秒），无缺口为 null */
  coverageGapAt: number | null;
}

/**
 * 活动快照
 */
export interface Aria2ActivitySnapshot {
  /** 数据代次，重建统计后变化 */
  generation: string;
  /** 单调递增修订号 */
  revision: number;
  /** 覆盖率信息 */
  coverage: Aria2ActivityCoverage;
  /** 按日期升序的活动聚合 */
  days: Aria2ActivityDay[];
  /** 精度说明 */
  accuracy: 'exact';
}

/**
 * 活动更新事件载荷
 */
export interface Aria2ActivityUpdatedPayload {
  /** 数据代次 */
  generation: string;
  /** 单调递增修订号 */
  revision: number;
  /** 更新类型 */
  type: 'inserted' | 'coverage_degraded';
  /** 事件类型（inserted 时存在） */
  kind?: Aria2ActivityKind;
  /** 事件发生时间（inserted 时存在） */
  occurredAt?: number;
  /** 事件精度（inserted 时存在） */
  accuracy?: Aria2ActivityAccuracy;
  /** 覆盖率缺口时间（coverage_degraded 时存在） */
  coverageGapAt?: number;
}

/**
 * 传输区间统计
 * 字节数使用字符串序列化，避免超过 Number.MAX_SAFE_INTEGER 后丢精度
 */
export interface Aria2TransferRangeStats {
  /** 下载字节数（十进制字符串） */
  downloadBytes: string;
  /** 上传字节数（十进制字符串） */
  uploadBytes: string;
  /** 总字节数（十进制字符串） */
  totalBytes: string;
  /** 区间起点 */
  startedAt: number;
  /** 区间终点 */
  endsAt?: number;
  /** 有效覆盖起点 */
  coverageStartedAt: number;
}

/**
 * 传输覆盖率信息
 */
export interface Aria2TransferCoverage extends Aria2ActivityCoverage {
  /** 本次查询区间的有效覆盖起点 */
  coverageStartedAt: number;
}

/**
 * 传输统计快照
 */
export interface Aria2TransferStatsSnapshot {
  /** 今日统计 */
  today: Aria2TransferRangeStats & { endsAt: number };
  /** 累计统计 */
  allTime: Aria2TransferRangeStats;
  /** 查询区间 */
  range: { startMs: number; endMs: number };
  /** 覆盖率信息 */
  coverage: Aria2TransferCoverage;
  /** 单调递增修订号 */
  revision: number;
  /** 最近一次有效采样时间 */
  updatedAt: number | null;
  /** 精度说明 */
  accuracy: 'estimated';
}

/**
 * 传输统计更新事件载荷
 */
export interface Aria2TransferStatsUpdatedPayload {
  /** 单调递增修订号 */
  revision: number;
  /** 最近一次有效采样时间 */
  updatedAt: number | null;
}

/**
 * 任务终态事件动作
 */
export type Aria2TaskOccurrenceAction = 'add' | 'complete' | 'error';

/**
 * 任务终态事件携带的通知
 */
export interface Aria2TaskOccurrenceNotification {
  /** 通知幂等键 */
  sourceKey: string;
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 通知标题 */
  title: string;
  /** 通知正文 */
  body: string;
}

/**
 * 任务终态事件（与活动统计同事务落库，通知经 outbox 投递）
 */
export interface Aria2TaskOccurrence {
  /** 事件幂等键 */
  occurrenceId: string;
  /** 任务标识 */
  gid: string;
  /** 事件动作 */
  action: Aria2TaskOccurrenceAction;
  /** 事件状态 */
  status: Aria2TaskStatus;
  /** 任务名称 */
  name: string;
  /** 附加详情 */
  detail: string;
  /** 事件发生时间 */
  occurredAt: number;
  /** 事件精度 */
  accuracy: Aria2ActivityAccuracy;
  /** 活动类型，错误事件为空 */
  activityKind: Aria2ActivityKind | null;
  /** 活动数据代次 */
  generation: string;
  /** 活动修订号 */
  revision: number;
  /** 站内通知 */
  notification: Aria2TaskOccurrenceNotification | null;
  /** 每日统计字段 */
  dailyField: 'added' | 'completed' | 'failed' | null;
  /** 投递完成时间 */
  dispatchedAt: number | null;
}

/**
 * 持久化的任务状态基线
 */
export interface Aria2PersistedTaskState {
  /** 任务标识 */
  gid: string;
  /** 最近一次观测到的状态 */
  status: Aria2TaskStatus;
  /** 最近一次观测时间 */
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
  | 'activity-updated'
  | 'transfer-stats-updated'
  | 'magnet-metadata-ready'
  | 'magnet-metadata-settled'
  | 'magnet-metadata-timeout'
  | 'magnet-metadata-failed'
  | 'bt-duplicate-conflict'
  | 'completion-shutdown-updated'
  | 'plugin-notification';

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
 * 插件站内通知输入
 */
export interface Aria2PluginNotificationInput {
  /** 通知标题 */
  title: string;
  /** 通知正文 */
  body: string;
  /** 通知级别 */
  level?: 'info' | 'warning' | 'error';
}

/**
 * 插件通知广播载荷
 */
export interface Aria2PluginNotificationPayload
  extends Aria2PluginNotificationInput {
  /** 插件标识 */
  pluginId: string;
  /** 事件时间戳 */
  time: number;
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
  /** 首选映射协议 */
  preferredProtocol?: string;
  /** 映射 TTL（秒） */
  mappingTtl?: number;
  /** 实际网关 */
  gateway?: string;
}
