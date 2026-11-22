import type {
  Aria2ActivitySnapshot,
  Aria2NotificationCategory,
  Aria2NotificationSeverity,
} from '../../main/utils/aria2/types/monitor';
import type { TaskDto } from '../core/types';

/** 历史状态过滤 */
export type HistoryStatusFilter =
  | 'all'
  | 'complete'
  | 'error'
  | 'removed';

/** 历史查询参数 */
export interface HistoryQuery {
  /** 偏移量 */
  offset: number;
  /** 返回数量上限 */
  limit: number;
  /** 状态过滤 */
  status: HistoryStatusFilter;
  /** 起始时间（毫秒，含） */
  from: number | null;
  /** 结束时间（毫秒，不含） */
  to: number | null;
}

/** 历史列表结果 */
export interface HistoryListResult {
  /** 任务快照 */
  tasks: TaskDto[];
  /** 过滤后的总条数 */
  total: number;
  /** 偏移量 */
  offset: number;
  /** 数量上限 */
  limit: number;
  /** 状态过滤 */
  status: HistoryStatusFilter;
  /** 起始时间 */
  from: number | null;
  /** 结束时间 */
  to: number | null;
  /** 是否处于降级状态 */
  degraded: boolean;
}

/** 活动快照结果 */
export type HistoryActivitySnapshot = Aria2ActivitySnapshot;

/** 传输统计结果 */
export interface HistoryTransferResult {
  /** 累计下载字节 */
  downloadBytes: number;
  /** 累计上传字节 */
  uploadBytes: number;
  /** 区间下载字节 */
  rangeDownloadBytes: number;
  /** 区间上传字节 */
  rangeUploadBytes: number;
  /** 统计起点 */
  trackingStartedAt: number;
  /** 覆盖率缺口 */
  coverageGapAt: number | null;
  /** 修订号 */
  revision: number;
  /** 最近更新时间 */
  updatedAt: number | null;
}

/** 通知静默过滤方式 */
export type NotificationSilenceFilter = 'include' | 'exclude' | 'only';

/** 通知查询参数 */
export interface NotificationQuery {
  /** 偏移量 */
  offset: number;
  /** 返回数量上限 */
  limit: number;
  /** 是否仅未读 */
  unreadOnly: boolean;
  /** 静默过滤方式 */
  silence: NotificationSilenceFilter;
  /** 分类过滤 */
  category: Aria2NotificationCategory | null;
  /** 起始时间（毫秒，含） */
  from: number | null;
  /** 结束时间（毫秒，不含） */
  to: number | null;
  /** 从指定主键之后读取，用于增量事件 */
  sinceId: number | null;
}

/** 通知记录 */
export interface NotificationRecord {
  /** 通知主键 */
  id: number;
  /** 幂等键 */
  sourceKey: string | null;
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 关联任务 GID */
  gid: string;
  /** 是否已读 */
  isRead: boolean;
  /** 是否静默 */
  silent: boolean;
  /** 创建时间 */
  createTime: number;
}

/** 通知列表结果 */
export interface NotificationListResult {
  /** 通知列表 */
  notifications: NotificationRecord[];
  /** 过滤后的总条数 */
  total: number;
  /** 未读数量 */
  unread: number;
  /** 偏移量 */
  offset: number;
  /** 数量上限 */
  limit: number;
  /** 是否处于降级状态 */
  degraded: boolean;
}

/** 存储健康状态 */
export interface HistoryStoreStatus {
  /** SQLite 是否可用 */
  sqliteAvailable: boolean;
  /** 是否降级到 JSON */
  degraded: boolean;
  /** 当前驱动 */
  driver: string;
  /** 数据库文件路径 */
  dbFile: string;
  /** 降级原因 */
  error: string;
  /** 是否已应用 JSON 迁移 */
  migrationApplied: boolean;
  /** 当前数据库结构版本 */
  schemaVersion?: number;
  /** 服务支持的最高数据库结构版本 */
  supportedSchemaVersion?: number;
  /** 数据库结构状态 */
  schemaState?: 'ok' | 'newer' | 'unknown';
  /** 最近一次损坏库隔离路径 */
  quarantineFile?: string;
  /** 是否由损坏库隔离后自动恢复 */
  recovered?: boolean;
}

/** 历史查询服务契约 */
export interface HistoryQueryService {
  /** 分页查询历史任务 */
  listHistory(query: HistoryQuery): Promise<HistoryListResult>;
  /** 查询活动快照 */
  listActivity(
    days: number,
    now?: number,
  ): Promise<HistoryActivitySnapshot>;
  /** 查询传输统计 */
  queryTransfer(from: number, to: number): Promise<HistoryTransferResult>;
  /** 分页查询通知 */
  listNotifications(
    query: NotificationQuery,
  ): Promise<NotificationListResult>;
  /** 查询未读数量 */
  countUnread(includeSilent?: boolean): Promise<number>;
  /** 标记单条通知已读 */
  markNotificationRead(id: number): Promise<boolean>;
  /** 标记全部通知已读 */
  markAllNotificationsRead(includeSilent?: boolean): Promise<number>;
  /** 删除单条通知 */
  removeNotification(id: number): Promise<boolean>;
  /** 清空通知 */
  clearNotifications(includeSilent?: boolean): Promise<number>;
  /** 查询存储状态 */
  getStatus(): Promise<HistoryStoreStatus>;
}

/** 通知写入输入 */
export interface NotificationInsertInput {
  /** 幂等键 */
  sourceKey: string;
  /** 通知分类 */
  category: Aria2NotificationCategory;
  /** 通知级别 */
  severity: Aria2NotificationSeverity;
  /** 标题 */
  title: string;
  /** 正文 */
  body: string;
  /** 关联任务 GID */
  gid: string;
  /** 是否静默 */
  silent: boolean;
  /** 是否已读，缺省表示未读 */
  isRead?: boolean;
  /** 创建时间 */
  createTime: number;
}
