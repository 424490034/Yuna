import {
  applyFinalizeRename,
  completeFinalizeJournal,
} from './finalizeJournal';
import type { FinalizeJournalStore } from './finalizeJournal';
import { runWithTimeout, toErrorMessage } from './hookRunner';
import type { DownloadPluginRegistry } from './registryTypes';
import type {
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginFfmpegScope,
  DownloadPluginManifest,
  DownloadPluginTaskSnapshot,
  TerminalHookContext,
} from './types';

/** 任务状态记忆上限 */
const MAX_STATUS_MEMORY = 5000;

/** 插件接口工厂 */
export type DownloadPluginApiFactory = (
  manifest: DownloadPluginManifest,
  scopeId: string,
  writableMetadata: boolean,
  ffmpegScope?: DownloadPluginFfmpegScope,
) => DownloadPluginApi;

/** 终止态运行时接口 */
export interface DownloadPluginTerminalRuntime {
  /** 处理任务快照 */
  handleTasks(tasks: DownloadPluginTaskSnapshot[]): void;
}

/** 创建终止态运行时参数 */
interface TerminalRuntimeOptions {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 钩子超时 */
  timeoutMs: number;
  /** 插件接口工厂 */
  buildApi: DownloadPluginApiFactory;
  /** finalize 文件 journal */
  finalizeJournal?: FinalizeJournalStore;
  /** 任务结束回调 */
  onTaskEnd?: (taskId: string) => void;
}

/**
 * 构造钩子内 FFmpeg 调用范围
 * @param context 终止态上下文
 * @returns FFmpeg 调用范围
 */
const buildFfmpegScope = (
  context: TerminalHookContext,
): DownloadPluginFfmpegScope => ({
  mode: 'hook',
  taskId: context.task.gid,
  allowedInputPaths: (() => {
    const paths = [
      ...new Set(
        [context.filePath, context.task.filePath].filter(
          (item) => item.length > 0,
        ),
      ),
    ];
    return paths.length > 0 ? paths : [context.task.dir];
  })(),
});

/**
 * 创建终止态运行时
 * @param options 运行时参数
 * @returns 终止态运行时
 */
export const createDownloadPluginTerminalRuntime = ({
  registry,
  timeoutMs,
  buildApi,
  finalizeJournal,
  onTaskEnd,
}: TerminalRuntimeOptions): DownloadPluginTerminalRuntime => {
  const statusMemory = new Map<string, string>();
  const inFlight = new Set<string>();

  /**
   * 执行终止态钩子
   * @param definition 插件定义
   * @param hook 钩子名称
   * @param context 上下文
   */
  const runTerminalPlugin = async (
    definition: DownloadPluginDefinition,
    hook: 'afterComplete' | 'onError',
    context: TerminalHookContext,
  ): Promise<void> => {
    const handler =
      hook === 'afterComplete'
        ? definition.afterComplete
        : definition.onError;
    if (!handler) {
      return;
    }
    const api = buildApi(
      definition.manifest,
      context.task.gid,
      false,
      buildFfmpegScope(context),
    );
    await runWithTimeout(() => handler(context, api), timeoutMs);
  };

  /**
   * 执行完成前钩子
   * @param task 任务快照
   * @param context 终止态上下文
   * @returns 应用完成前效果后的上下文
   */
  const runBeforeFinalize = async (
    task: DownloadPluginTaskSnapshot,
    context: TerminalHookContext,
  ): Promise<TerminalHookContext> => {
    let next = context;
    for (const definition of registry.getEnabled('beforeFinalize')) {
      const handler = definition.beforeFinalize;
      if (!handler) {
        continue;
      }
      try {
        const api = buildApi(
          definition.manifest,
          task.gid,
          false,
          buildFfmpegScope(next),
        );
        const effects = await runWithTimeout(
          () => handler(next, api),
          timeoutMs,
        );
        const filePath = effects?.filePath;
        if (
          typeof filePath === 'string' &&
          filePath.trim() &&
          filePath.length <= 32 * 1024 &&
          !filePath.includes('\0')
        ) {
          next = { ...next, filePath };
        }
      } catch (error) {
        registry.appendLog(
          definition.manifest.id,
          'error',
          `beforeFinalize 钩子失败：${toErrorMessage(error)}`,
        );
      }
    }
    return next;
  };

  /**
   * 分发终止态任务
   * @param task 任务快照
   * @param hook 钩子名称
   */
  const dispatchTerminal = async (
    task: DownloadPluginTaskSnapshot,
    hook: 'afterComplete' | 'onError',
  ): Promise<void> => {
    if (inFlight.has(task.gid)) {
      return;
    }
    inFlight.add(task.gid);
    try {
      let context: TerminalHookContext = {
        task,
        filePath: task.filePath || task.dir,
        error:
          hook === 'onError'
            ? {
                code: task.errorCode || 'TASK_ERROR',
                message: task.errorMessage || '下载任务失败',
              }
            : undefined,
      };
      if (hook === 'afterComplete') {
        context = await runBeforeFinalize(task, context);
        if (finalizeJournal && context.filePath !== task.filePath) {
          const rename = applyFinalizeRename(finalizeJournal, {
            gid: task.gid,
            sourcePath: task.filePath || task.dir,
            targetPath: context.filePath,
          });
          if (rename.applied) {
            context = { ...context, filePath: rename.filePath };
          } else if (rename.reason) {
            registry.appendLog(
              'download-plugin-runtime',
              'warn',
              `beforeFinalize 改名未执行：${rename.reason}`,
            );
            context = { ...context, filePath: task.filePath };
          }
        }
      }
      try {
        for (const definition of registry.getEnabled(hook)) {
          try {
            await runTerminalPlugin(definition, hook, context);
          } catch (error) {
            registry.appendLog(
              definition.manifest.id,
              'error',
              `${hook} 钩子失败：${toErrorMessage(error)}`,
            );
          }
        }
      } finally {
        if (finalizeJournal && hook === 'afterComplete') {
          completeFinalizeJournal(finalizeJournal, task.gid);
        }
      }
    } finally {
      inFlight.delete(task.gid);
      onTaskEnd?.(task.gid);
    }
  };

  /**
   * 记忆任务状态
   * @param gid 任务标识
   * @param status 任务状态
   */
  const rememberStatus = (gid: string, status: string): void => {
    statusMemory.set(gid, status);
    if (statusMemory.size <= MAX_STATUS_MEMORY) {
      return;
    }
    const overflow = statusMemory.size - MAX_STATUS_MEMORY;
    let removed = 0;
    for (const key of statusMemory.keys()) {
      statusMemory.delete(key);
      removed += 1;
      if (removed >= overflow) {
        break;
      }
    }
  };

  return {
    handleTasks(tasks: DownloadPluginTaskSnapshot[]): void {
      const seen = new Set<string>();
      tasks.forEach((task) => {
        if (!task.gid) {
          return;
        }
        seen.add(task.gid);
        const previous = statusMemory.get(task.gid);
        if (previous === undefined) {
          rememberStatus(task.gid, task.status);
          return;
        }
        if (previous === task.status) {
          return;
        }
        rememberStatus(task.gid, task.status);
        if (task.status === 'complete') {
          void dispatchTerminal(task, 'afterComplete');
        } else if (task.status === 'error') {
          void dispatchTerminal(task, 'onError');
        }
      });
      if (seen.size === 0 || statusMemory.size <= MAX_STATUS_MEMORY) {
        return;
      }
      for (const gid of statusMemory.keys()) {
        if (!seen.has(gid)) {
          statusMemory.delete(gid);
        }
      }
    },
  };
};
