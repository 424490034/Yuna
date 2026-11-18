/** aria2 文件分配模式 */
export type FileAllocationMode = 'none' | 'prealloc' | 'trunc' | 'falloc';

/** 全局下载调优参数 */
export interface TuningSettings {
  /** 全局最大并发下载数 */
  maxConcurrentDownloads: number;
  /** 单任务分段数 */
  split: number;
  /** 单服务器最大连接数 */
  maxConnectionPerServer: number;
  /** 最小分段大小（字节） */
  minSplitSize: number;
  /** 磁盘缓存大小（字节，0 表示关闭） */
  diskCache: number;
  /** 文件分配模式 */
  fileAllocation: FileAllocationMode;
  /** BT 单任务最大节点数（0 表示不限制） */
  btMaxPeers: number;
  /** BT 请求节点速度阈值（字节/秒） */
  btRequestPeerSpeedLimit: number;
  /** 做种比例（0 表示不限制） */
  seedRatio: number;
  /** 做种时长（分钟，0 表示不限制） */
  seedTime: number;
  /** 全局下载限速基线（字节/秒，0 表示不限制） */
  maxOverallDownloadLimit: number;
  /** 全局上传限速基线（字节/秒，0 表示不限制） */
  maxOverallUploadLimit: number;
}

/** 可数值校验的调优字段 */
export type NumericTuningField = Exclude<
  keyof TuningSettings,
  'fileAllocation'
>;

/** 调优字段取值范围 */
export interface TuningFieldBounds {
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** 是否必须为整数 */
  integer: boolean;
}

/** 引擎统计快照，用于生成建议 */
export interface TuningStatsSnapshot {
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

/** 磁盘空间快照 */
export interface DiskSpaceSnapshot {
  /** 探测的目录路径 */
  path: string;
  /** 磁盘总空间（字节） */
  totalBytes: number;
  /** 可用空间（字节） */
  freeBytes: number;
  /** 可用空间占比（0~1） */
  freeRatio: number;
}

/** 单条调优建议 */
export interface TuningRecommendation {
  /** 建议字段 */
  field: keyof TuningSettings;
  /** 当前值 */
  currentValue: number | string;
  /** 建议值 */
  recommendedValue: number | string;
  /** 建议原因 */
  reason: string;
}

/** 生成建议的输入 */
export interface TuningRecommendationInput {
  /** 当前调优设置 */
  tuning: TuningSettings;
  /** 引擎统计，引擎不可用时为 null */
  stats: TuningStatsSnapshot | null;
  /** 磁盘空间快照，探测失败时为 null */
  disk: DiskSpaceSnapshot | null;
}
