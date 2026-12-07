import type { Aria2TaskErrorDiagnosis } from '../../../../../../shared/download/taskErrorDiagnosis';
import type { Aria2MonitorTask } from '../../../../../../main/utils/aria2/types/monitor';
import type { DownloadTaskSourceId } from '../../../../../../shared/download/taskSource';
import type { DownloadTaskGroupMeta } from '../../../../../../shared/download/taskGroup';

/** 任务类型 */
export type DownloadTaskType = 'http' | 'ftp' | 'bt' | 'magnet' | 'metalink';

/** 下载筛选键 */
export type DownloadFilterKey = 'all' | 'active' | 'completed' | 'error';

/** 下载类型筛选键 */
export type DownloadTypeFilter = DownloadTaskType | 'all';

/** 状态筛选键（不含全部，空选表示全部） */
export type DownloadStatusFilter = Exclude<DownloadFilterKey, 'all'>;

/** 状态筛选计数 */
export type DownloadStatusCounts = Record<DownloadFilterKey, number>;

/** 类型筛选计数 */
export type DownloadTypeCounts = Record<DownloadTaskType | 'all', number>;

/** 任务状态色调 */
export type DownloadTaskTone =
  | 'queued'
  | 'downloading'
  | 'paused'
  | 'completed'
  | 'error'
  | 'seeding'
  | 'neutral';

/** 列表任务视图 */
export interface DownloadTaskView {
  /** 任务标识 */
  id: string;
  /** 下载来源（IDE 内部下载徽标） */
  source?: DownloadTaskSourceId;
  /** IDE 下载批次 */
  group?: DownloadTaskGroupMeta;
  /** 是否批次父行 */
  isGroup?: boolean;
  /** 批次标识 */
  groupId?: string;
  /** 子任务数量 */
  childCount?: number;
  /** 已完成子任务数量 */
  completedCount?: number;
  /** 失败子任务数量 */
  errorCount?: number;
  /** 子任务列表 */
  children?: DownloadTaskView[];
  /** 任务名称 */
  name: string;
  /** 任务类型 */
  type: DownloadTaskType;
  /** 原始状态 */
  status: string;
  /** 状态色调 */
  tone: DownloadTaskTone;
  /** 状态文案 */
  statusText: string;
  /** 总字节数 */
  totalBytes: number;
  /** 已完成字节数 */
  completedBytes: number;
  /** 下载速度 */
  downloadSpeed: number;
  /** 上传速度 */
  uploadSpeed: number;
  /** 连接数 */
  connections: number;
  /** 剩余秒数 */
  etaSeconds: number | null;
  /** 保存目录 */
  dir: string;
  /** 主文件路径 */
  filePath?: string;
  /** 任务错误码 */
  errorCode?: string;
  /** 创建时间 */
  createdAt: number;
  /** 完成时间 */
  finishedAt: number;
  /** 错误信息 */
  errorMessage: string;
  /** 错误分类与修复建议 */
  errorDiagnosis?: Aria2TaskErrorDiagnosis;
  /** 是否 BT 任务 */
  isBitTorrent: boolean;
  /** 是否可管理存储 */
  canManageStorage?: boolean;
  /** 任务链接 */
  uris: string[];
  /** BT InfoHash */
  infoHash?: string;
  /** 是否做种中 */
  isSeeding: boolean;
}

/** 列标识 */
export type DownloadColumnId =
  | 'name'
  | 'size'
  | 'progress'
  | 'status'
  | 'down'
  | 'up'
  | 'eta'
  | 'connections'
  | 'createdAt'
  | 'finishedAt';

/** 列定义 */
export interface DownloadColumn {
  /** 列标识 */
  id: DownloadColumnId;
  /** 列标题 */
  label: string;
  /** 默认宽度 */
  width: number;
  /** 最小宽度 */
  minWidth: number;
  /** 是否可见 */
  visible: boolean;
  /** 是否数值列 */
  numeric: boolean;
}

/** 排序列 */
export type DownloadSortColumn = DownloadColumnId;

/** 排序方向 */
export type DownloadSortDirection = 'asc' | 'desc';

/** 视图偏好 */
export interface DownloadViewPreferences {
  /** 列配置 */
  columns: DownloadColumn[];
  /** 排序列 */
  sortColumn: DownloadSortColumn;
  /** 排序方向 */
  sortDirection: DownloadSortDirection;
  /** 是否显示检查器 */
  inspectorVisible: boolean;
  /** 状态筛选（空数组表示全部） */
  statusFilters: DownloadStatusFilter[];
  /** 类型筛选（空数组表示全部） */
  typeFilters: DownloadTaskType[];
}

/** 统计事件数据 */
export interface DownloadStatsSnapshot {
  /** 下载速度 */
  downloadSpeed: number;
  /** 上传速度 */
  uploadSpeed: number;
  /** 活跃任务数 */
  activeCount: number;
  /** 采样时间 */
  createTime: number;
}

/** 监控任务别名 */
export type { Aria2MonitorTask };
