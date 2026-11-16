import { buildDeclarativeDefinition } from '../../../main/utils/downloadPlugins/external/declarative';
import { mergeBeforeCreateEffects } from '../../../main/utils/downloadPlugins/effectPolicy';
import { normalizeBeforeCreateResult } from '../../../main/utils/downloadPlugins/external/scriptResults';
import type {
  BeforeCreatePluginRequest,
  DownloadPluginHookError,
  DownloadPluginTaskSnapshot,
  TerminalHookContext,
} from '../../../main/utils/downloadPlugins/types';
import { errorMessage } from './errors';
import {
  buildDeclarativeApi,
  normalizeBeforeFinalize,
} from './hookEffects';
import type {
  BeforeCreateDispatchResult,
  PluginHookDispatcher,
  PluginRegistry,
  PluginRuntimeEntry,
  TerminalDispatchResult,
} from './types';

/** 创建钩子分发器参数 */
export interface HookDispatcherOptions {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 执行脚本钩子 */
  invokeHook(
    entry: PluginRuntimeEntry,
    hook: 'beforeCreate' | 'beforeFinalize' | 'afterComplete' | 'onError',
    context: unknown,
    scopeId: string,
    writableMetadata: boolean,
  ): Promise<unknown>;
  /** 时间源 */
  now: () => number;
}

/**
 * 创建钩子分发器
 * @param options 分发器参数
 * @returns 钩子分发器
 */
export const createHookDispatcher = ({
  registry,
  invokeHook,
  now,
}: HookDispatcherOptions): PluginHookDispatcher => {
  /**
   * 执行创建前钩子
   * @param entry 插件条目
   * @param request 当前请求
   * @returns 变更后的请求
   */
  const runBeforeCreate = async (
    entry: PluginRuntimeEntry,
    request: BeforeCreatePluginRequest,
  ): Promise<BeforeCreatePluginRequest> => {
    let current = request;
    if ((entry.manifest.rules?.length ?? 0) > 0) {
      const declarative = buildDeclarativeDefinition(entry.manifest);
      const effects = await declarative.beforeCreate?.(
        current,
        buildDeclarativeApi(entry),
      );
      if (effects) {
        current = mergeBeforeCreateEffects(current, effects);
      }
    }
    if (entry.manifest.main) {
      const result = await invokeHook(
        entry,
        'beforeCreate',
        current,
        `before-create:${now()}`,
        true,
      );
      const effects = normalizeBeforeCreateResult(result);
      if (effects) {
        current = mergeBeforeCreateEffects(current, effects);
      }
    }
    return current;
  };

  /**
   * 执行单个终止态钩子
   * @param entry 插件条目
   * @param hook 钩子名称
   * @param context 终止态上下文
   * @returns 可能变更的上下文
   */
  const runTerminal = async (
    entry: PluginRuntimeEntry,
    hook: 'beforeFinalize' | 'afterComplete' | 'onError',
    context: TerminalHookContext,
  ): Promise<TerminalHookContext> => {
    const result = await invokeHook(
      entry,
      hook,
      context,
      `${hook}:${context.task.gid}:${now()}`,
      false,
    );
    if (hook !== 'beforeFinalize') {
      return context;
    }
    const filePath = normalizeBeforeFinalize(result);
    return filePath ? { ...context, filePath } : context;
  };

  /**
   * 执行终止态插件链
   * @param hook 钩子名称
   * @param context 初始上下文
   * @returns 分发结果
   */
  const runTerminalChain = async (
    hook: 'beforeFinalize' | 'afterComplete' | 'onError',
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult> => {
    let current = context;
    const errors: DownloadPluginHookError[] = [];
    for (const entry of registry.getEnabled(hook)) {
      if (!entry.manifest.main) {
        continue;
      }
      try {
        current = await runTerminal(entry, hook, current);
      } catch (error) {
        const message = errorMessage(error);
        errors.push({ pluginId: entry.manifest.id, message });
        registry.appendLog(
          entry.manifest.id,
          'error',
          `${hook} 钩子失败：${message}`,
        );
      }
    }
    return { context: current, errors };
  };

  /** 分发完成钩子 */
  const dispatchAfterComplete = async (
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult> => {
    const finalized = await runTerminalChain('beforeFinalize', context);
    const completed = await runTerminalChain(
      'afterComplete',
      finalized.context,
    );
    return {
      context: completed.context,
      errors: [...finalized.errors, ...completed.errors],
    };
  };

  /** 分发失败钩子 */
  const dispatchOnError = (
    context: TerminalHookContext,
  ): Promise<TerminalDispatchResult> => runTerminalChain('onError', context);

  return {
    async dispatchBeforeCreate(
      request: BeforeCreatePluginRequest,
    ): Promise<BeforeCreateDispatchResult> {
      let working: BeforeCreatePluginRequest = {
        ...request,
        uris: [...request.uris],
        outs: request.outs ? [...request.outs] : undefined,
        options: { ...(request.options ?? {}) },
        headers: { ...(request.headers ?? {}) },
      };
      const appliedPlugins: string[] = [];
      const errors: DownloadPluginHookError[] = [];
      for (const entry of registry.getEnabled('beforeCreate')) {
        try {
          working = await runBeforeCreate(entry, working);
          appliedPlugins.push(entry.manifest.id);
        } catch (error) {
          const message = errorMessage(error);
          errors.push({ pluginId: entry.manifest.id, message });
          registry.appendLog(
            entry.manifest.id,
            'error',
            `beforeCreate 钩子失败：${message}`,
          );
        }
      }
      return { request: working, appliedPlugins, errors };
    },

    dispatchBeforeFinalize(
      context: TerminalHookContext,
    ): Promise<TerminalDispatchResult> {
      return runTerminalChain('beforeFinalize', context);
    },

    dispatchAfterComplete,

    dispatchOnError,

    async handleTaskSnapshot(
      task: DownloadPluginTaskSnapshot,
      previousStatus?: string,
    ): Promise<TerminalDispatchResult | null> {
      if (previousStatus !== undefined && previousStatus === task.status) {
        return null;
      }
      if (task.status !== 'complete' && task.status !== 'error') {
        return null;
      }
      const context: TerminalHookContext = {
        task,
        filePath: task.filePath || task.dir,
        error:
          task.status === 'error'
            ? {
                code: task.errorCode || 'TASK_ERROR',
                message: task.errorMessage || '下载任务失败',
              }
            : undefined,
      };
      return task.status === 'complete'
        ? dispatchAfterComplete(context)
        : dispatchOnError(context);
    },
  };
};
