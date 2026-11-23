import {
  createEmptySummary,
  createTargetResult,
  type ResidualCleanupDeps,
  type ResidualCleanupService,
  type ResidualCleanupSummary,
  type ResidualCleanupTarget,
  type ResidualCleanupTargetResult,
  type ResidualCleanupTrigger,
} from './types';
import { cleanupMediaTemp } from './mediaTemp';
import { cleanupAria2Controls } from './aria2Control';
import { cleanupRotatedLogs } from './logs';
import { cleanupPluginPackages } from './pluginPackages';
import { logInfo, logWarn } from '../logger';

/**
 * 合并分类结果到汇总
 * @param summary 汇总
 * @param target 分类
 * @param result 分类结果
 */
const mergeTarget = (
  summary: ResidualCleanupSummary,
  target: ResidualCleanupTarget,
  result: ResidualCleanupTargetResult,
): void => {
  summary.targets[target] = result;
};

/**
 * 汇总分类统计
 * @param summary 汇总
 */
const finalizeSummary = (summary: ResidualCleanupSummary): void => {
  const errors: string[] = [];
  for (const result of Object.values(summary.targets)) {
    summary.removed += result.removed;
    summary.skipped += result.skipped;
    summary.failed += result.failed;
    summary.bytes += result.bytes;
    if (result.error) {
      errors.push(result.error);
    }
  }
  summary.errors = errors;
};

/**
 * 创建残留清理服务
 * @param deps 服务依赖
 * @returns 清理服务
 */
export const createResidualCleanupService = (
  deps: ResidualCleanupDeps,
): ResidualCleanupService => {
  const now = deps.now ?? Date.now;
  const config = deps.config;
  let timer: NodeJS.Timeout | null = null;
  let running = false;

  /**
   * 执行单个分类并捕获异常
   * @param runner 分类执行函数
   * @returns 分类结果
   */
  const runTarget = async (
    runner: () => Promise<ResidualCleanupTargetResult>,
  ): Promise<ResidualCleanupTargetResult> => {
    try {
      return await runner();
    } catch (error) {
      const result = createTargetResult();
      result.failed = 1;
      result.error = error instanceof Error ? error.message : String(error);
      return result;
    }
  };

  /**
   * 执行一次清理
   * @param trigger 触发方式
   * @returns 清理汇总
   */
  const run = async (
    trigger: ResidualCleanupTrigger,
  ): Promise<ResidualCleanupSummary> => {
    const summary = createEmptySummary(trigger, now());
    if (!config.enabled) {
      logInfo(`残留清理已禁用，跳过 ${trigger}`);
      deps.onSummary?.(summary);
      return summary;
    }
    if (running) {
      summary.errors.push('清理任务已在执行');
      logInfo(`残留清理已在执行，跳过 ${trigger}`);
      deps.onSummary?.(summary);
      return summary;
    }

    running = true;
    try {
      const cutoffMs = now() - config.retentionMs;
      mergeTarget(
        summary,
        'media-temp',
        await runTarget(() =>
          cleanupMediaTemp({
            tempRoot: config.tempRoot,
            tempPrefix: config.tempPrefix,
            cutoffMs,
            activeDirs: deps.listActiveMediaTempDirs?.() ?? [],
          }),
        ),
      );
      mergeTarget(
        summary,
        'aria2-control',
        await runTarget(async () => {
          const protection = deps.listActiveControlProtection
            ? await deps.listActiveControlProtection()
            : deps.listActiveControlFiles
              ? { files: await deps.listActiveControlFiles(), dirs: [] }
              : null;
          if (!protection) {
            throw new Error('未配置活动任务查询');
          }
          return cleanupAria2Controls({
            dirs: config.downloadDirs,
            cutoffMs,
            activeControlFiles: protection.files,
            protectedDirs: protection.dirs,
          });
        }),
      );
      mergeTarget(
        summary,
        'logs',
        await runTarget(() =>
          cleanupRotatedLogs({ logFile: config.logFile, cutoffMs }),
        ),
      );
      mergeTarget(
        summary,
        'plugin-packages',
        await runTarget(() => {
          if (!deps.listInstalledPackageDirs) {
            throw new Error('未配置插件安装记录查询');
          }
          return cleanupPluginPackages({
            pluginBaseDir: config.pluginBaseDir,
            cutoffMs,
            installedPackageDirs: deps.listInstalledPackageDirs(),
          });
        }),
      );
    } finally {
      running = false;
    }

    summary.finishedAt = now();
    finalizeSummary(summary);
    const message =
      `残留清理完成（${trigger}）：删除 ${summary.removed}，` +
      `跳过 ${summary.skipped}，失败 ${summary.failed}，` +
      `释放 ${summary.bytes} 字节`;
    if (summary.failed > 0) {
      logWarn(message);
    } else {
      logInfo(message);
    }
    deps.onSummary?.(summary);
    return summary;
  };

  return {
    run,
    start(): void {
      if (!config.enabled || timer) {
        return;
      }
      timer = setInterval(() => {
        void run('interval');
      }, config.intervalMs);
      timer.unref();
    },
    stop(): void {
      if (timer) {
        clearInterval(timer);
        timer = null;
      }
    },
    isRunning(): boolean {
      return running;
    },
  };
};
