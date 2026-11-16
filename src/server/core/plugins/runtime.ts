import { createCommandRuntime } from './commands';
import { createScriptExecutor } from './executor';
import { createHookDispatcher } from './hooks';
import type {
  HeadlessPluginRuntime,
  PluginCommandOptions,
  PluginCommandResult,
  PluginRuntimeOptions,
} from './types';

/**
 * 创建 Headless 插件运行时
 * @param options 运行时参数
 * @returns 插件运行时
 */
export const createHeadlessPluginRuntime = ({
  registry,
  now,
  dataRoot,
  timeoutMs,
  memoryLimitBytes,
  notify,
  sandbox,
  ffmpeg,
  maxCommandDepth,
  commandRateLimit,
}: PluginRuntimeOptions): HeadlessPluginRuntime => {
  const executor = createScriptExecutor({
    registry,
    dataRoot,
    timeoutMs,
    memoryLimitBytes,
    sandbox,
    ffmpeg,
    notify,
    now,
  });
  const dispatcher = createHookDispatcher({
    registry,
    now,
    invokeHook: (entry, hook, context, scopeId, writableMetadata) =>
      executor.invokeHook(
        entry,
        hook,
        context,
        scopeId,
        writableMetadata,
      ),
  });
  const commands = createCommandRuntime({
    registry,
    now,
    maxDepth: maxCommandDepth,
    rateLimit: commandRateLimit,
    invokeCommand: (entry, commandId, payload) =>
      executor.invokeCommand(entry, commandId, payload),
  });

  return {
    dispatchBeforeCreate: dispatcher.dispatchBeforeCreate,
    dispatchBeforeFinalize: dispatcher.dispatchBeforeFinalize,
    dispatchAfterComplete: dispatcher.dispatchAfterComplete,
    dispatchOnError: dispatcher.dispatchOnError,
    handleTaskSnapshot: dispatcher.handleTaskSnapshot,

    executeCommand(
      name: string,
      args: unknown,
      options?: PluginCommandOptions,
    ): Promise<PluginCommandResult> {
      return commands.execute(name, args, options);
    },

    getHookNames(pluginId: string) {
      return registry.get(pluginId)?.manifest.hooks ?? [];
    },

    getCapabilities(pluginId: string) {
      const entry = registry.get(pluginId);
      if (!entry) {
        return [];
      }
      return [
        ...new Set([
          ...entry.manifest.permissions,
          ...(entry.manifest.optionalPermissions ?? []).filter(
            (permission) => entry.record.grants[permission] === 'granted',
          ),
        ]),
      ];
    },

    dispose(): void {
      registry.dispose();
    },
  };
};
