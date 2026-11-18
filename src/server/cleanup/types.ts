import type { ActiveControlProtection } from './aria2Control';

/** 残留清理触发方式 */
export type ResidualCleanupTrigger = 'startup' | 'interval' | 'shutdown';

/** 残留清理目标分类 */
export type ResidualCleanupTarget =
  | 'media-temp'
  | 'aria2-control'
  | 'logs'
  | 'plugin-packages';

/** 单个清理目标统计 */
export interface ResidualCleanupTargetResult {
  /** 扫描条目数 */
  scanned: number;
  /** 删除条目数 */
  removed: number;
  /** 跳过条目数 */
  skipped: number;
  /** 失败条目数 */
  failed: number;
  /** 释放字节数 */
  bytes: number;
  /** 首个失败原因 */
  error: string;
}

/** 残留清理汇总 */
export interface ResidualCleanupSummary {
  /** 触发方式 */
  trigger: ResidualCleanupTrigger;
  /** 开始时间 */
  startedAt: number;
  /** 结束时间 */
  finishedAt: number;
  /** 分类结果 */
  targets: Record<ResidualCleanupTarget, ResidualCleanupTargetResult>;
  /** 删除条目总数 */
  removed: number;
  /** 跳过条目总数 */
  skipped: number;
  /** 失败条目总数 */
  failed: number;
  /** 释放字节总数 */
  bytes: number;
  /** 失败原因列表 */
  errors: string[];
}

/** 残留清理配置 */
export interface ResidualCleanupConfig {
  /** 是否启用 */
  enabled: boolean;
  /** 保留时长（毫秒） */
  retentionMs: number;
  /** 定时清理间隔（毫秒） */
  intervalMs: number;
  /** 下载根目录列表 */
  downloadDirs: string[];
  /** 日志文件路径 */
  logFile: string;
  /** 插件根目录 */
  pluginBaseDir: string;
  /** 媒体临时根目录 */
  tempRoot: string;
  /** 媒体临时目录前缀 */
  tempPrefix: string;
}

/** 残留清理依赖 */
export interface ResidualCleanupDeps {
  /** 清理配置 */
  config: ResidualCleanupConfig;
  /** 时间源 */
  now?: () => number;
  /** 活动媒体临时目录提供者 */
  listActiveMediaTempDirs?: () => string[];
  /** 活动 aria2 控制文件提供者 */
  listActiveControlFiles?: () => Promise<string[]>;
  /** 活动 aria2 控制文件与保守跳过目录提供者 */
  listActiveControlProtection?: () => Promise<ActiveControlProtection>;
  /** 已安装插件包目录提供者 */
  listInstalledPackageDirs?: () => string[];
  /** 汇总回调 */
  onSummary?: (summary: ResidualCleanupSummary) => void;
}

/** 残留清理服务 */
export interface ResidualCleanupService {
  /** 执行一次清理 */
  run(trigger: ResidualCleanupTrigger): Promise<ResidualCleanupSummary>;
  /** 启动定时清理 */
  start(): void;
  /** 停止定时清理 */
  stop(): void;
  /** 是否正在执行 */
  isRunning(): boolean;
}

/**
 * 创建空的目标统计
 * @returns 目标统计
 */
export const createTargetResult = (): ResidualCleanupTargetResult => ({
  scanned: 0,
  removed: 0,
  skipped: 0,
  failed: 0,
  bytes: 0,
  error: '',
});

/**
 * 创建空汇总
 * @param trigger 触发方式
 * @param now 当前时间
 * @returns 汇总
 */
export const createEmptySummary = (
  trigger: ResidualCleanupTrigger,
  now: number,
): ResidualCleanupSummary => ({
  trigger,
  startedAt: now,
  finishedAt: now,
  targets: {
    'media-temp': createTargetResult(),
    'aria2-control': createTargetResult(),
    logs: createTargetResult(),
    'plugin-packages': createTargetResult(),
  },
  removed: 0,
  skipped: 0,
  failed: 0,
  bytes: 0,
  errors: [],
});

/**
 * 合并单条目删除结果
 * @param result 目标统计
 * @param removal 删除结果
 */
export const applyTargetRemoval = (
  result: ResidualCleanupTargetResult,
  removal: { outcome: 'removed' | 'skipped' | 'failed'; bytes: number; error: string },
): void => {
  if (removal.outcome === 'removed') {
    result.removed += 1;
    result.bytes += removal.bytes;
    return;
  }
  if (removal.outcome === 'skipped') {
    result.skipped += 1;
    return;
  }
  result.failed += 1;
  result.error ||= removal.error;
};
