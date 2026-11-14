import { runWithTimeout, toErrorMessage } from './hookRunner';
import type { DownloadPluginRegistry } from './registryTypes';
import type { DownloadPluginApiFactory } from './terminalRuntime';

/** 命令运行时参数 */
export interface DownloadPluginCommandRuntimeOptions {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 命令超时 */
  timeoutMs: number;
  /** 插件接口工厂 */
  buildApi: DownloadPluginApiFactory;
  /** 时间源 */
  now: () => number;
}

/** 命令运行时接口 */
export interface DownloadPluginCommandRuntime {
  /** 执行插件命令 */
  executeCommand(
    pluginId: string,
    commandId: string,
    payload: unknown,
  ): Promise<unknown>;
}

/**
 * 创建插件命令运行时
 * @param options 运行时参数
 * @returns 命令运行时
 */
export const createDownloadPluginCommandRuntime = ({
  registry,
  timeoutMs,
  buildApi,
  now,
}: DownloadPluginCommandRuntimeOptions): DownloadPluginCommandRuntime => ({
  async executeCommand(
    pluginId: string,
    commandId: string,
    payload: unknown,
  ): Promise<unknown> {
    const descriptor = registry.get(pluginId);
    if (!descriptor) {
      throw new Error(`插件不存在：${pluginId}`);
    }
    if (!descriptor.enabled) {
      throw new Error(`插件未启用：${pluginId}`);
    }
    const command = descriptor.manifest.commands?.find(
      (item) => item.id === commandId,
    );
    if (!command) {
      throw new Error(`插件命令不存在：${commandId}`);
    }
    const handler = registry.getDefinition(pluginId)?.commands?.[commandId];
    if (!handler) {
      throw new Error(`插件命令未实现：${commandId}`);
    }
    const api = buildApi(
      descriptor.manifest,
      `command:${commandId}:${now()}`,
      true,
    );
    try {
      return await runWithTimeout(() => handler(payload, api), timeoutMs);
    } catch (error) {
      const message = toErrorMessage(error);
      registry.appendLog(
        pluginId,
        'error',
        `命令 ${commandId} 执行失败：${message}`,
      );
      throw new Error(message);
    }
  },
});
