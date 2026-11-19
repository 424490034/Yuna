import path from 'node:path';
import { createFsStorage } from '../../../main/utils/downloadPlugins/fsStorage/fsStorage';
import { effectivePermissions } from '../../../main/utils/downloadPlugins/permissions';
import { readScriptSource } from '../../../main/utils/downloadPlugins/external/scriptEntry';
import { createQuickJsPluginSandbox } from '../../../main/utils/downloadPlugins/sandbox/sandbox';
import type { PluginSandbox } from '../../../main/utils/downloadPlugins/sandbox/sandboxTypes';
import type {
  DownloadPluginFfmpegApi,
  DownloadPluginHookName,
  DownloadPluginNotifyEvent,
} from '../../../main/utils/downloadPlugins/types';
import { createPluginHostCall } from './capabilities';
import { resolveHeadlessHostVersion } from './compatibility';
import { PluginError } from './errors';
import { createHeadlessFfmpegCapability } from './ffmpeg';
import { createHeadlessSecretStore } from './secretStore';
import type { PluginRegistry, PluginRuntimeEntry } from './types';

/** 创建脚本执行器参数 */
export interface ScriptExecutorOptions {
  /** 插件注册表 */
  registry: PluginRegistry;
  /** 插件数据根目录 */
  dataRoot: string;
  /** 钩子超时 */
  timeoutMs: number;
  /** 沙箱内存上限 */
  memoryLimitBytes: number;
  /** 沙箱实现 */
  sandbox?: PluginSandbox;
  /** FFmpeg 能力 */
  ffmpeg?: DownloadPluginFfmpegApi | null;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 时间源 */
  now: () => number;
}

/** 脚本执行器 */
export interface ScriptExecutor {
  /** 执行钩子 */
  invokeHook(
    entry: PluginRuntimeEntry,
    hook: DownloadPluginHookName,
    context: unknown,
    scopeId: string,
    writableMetadata: boolean,
  ): Promise<unknown>;
  /** 执行命令 */
  invokeCommand(
    entry: PluginRuntimeEntry,
    commandId: string,
    payload: unknown,
  ): Promise<unknown>;
}

/**
 * 创建脚本执行器
 * @param options 执行器参数
 * @returns 脚本执行器
 */
export const createScriptExecutor = ({
  registry,
  dataRoot,
  timeoutMs,
  memoryLimitBytes,
  sandbox = createQuickJsPluginSandbox({
    timeoutMs,
    memoryLimitBytes,
  }),
  ffmpeg,
  notify,
  now,
}: ScriptExecutorOptions): ScriptExecutor => {
  /** 构造插件能力上下文 */
  const buildContext = (
    entry: PluginRuntimeEntry,
    writableMetadata: boolean,
    metadata: Map<string, string>,
  ) => {
    const permissions = new Set(
      effectivePermissions(entry.manifest, entry.record.grants),
    );
    const pluginDir = path.join(dataRoot, entry.manifest.id);
    return {
      permissions,
      context: {
        pluginId: entry.manifest.id,
        permissions,
        writableMetadata,
        config: { ...entry.config },
        getStorage: () => registry.getStorage(entry.manifest.id),
        setStorageItem: (key: string, value: string): void =>
          registry.setStorageItem(entry.manifest.id, key, value),
        deleteStorageItem: (key: string): void =>
          registry.deleteStorageItem(entry.manifest.id, key),
        metadata,
        appendLog: (
          level: 'info' | 'warn' | 'error',
          message: string,
        ): void => registry.appendLog(entry.manifest.id, level, message),
        notify: (event: DownloadPluginNotifyEvent): void => {
          try {
            notify?.(entry.manifest.id, event);
          } catch (error) {
            registry.appendLog(
              entry.manifest.id,
              'warn',
              `通知投递失败：${
                error instanceof Error ? error.message : String(error)
              }`,
            );
          }
          registry.appendLog(
            entry.manifest.id,
            event.level === 'error'
              ? 'error'
              : event.level === 'warning'
                ? 'warn'
                : 'info',
            `[通知] ${event.title}：${event.body}`,
          );
        },
        appInfo: {
          name: 'Yuna Headless',
          version: resolveHeadlessHostVersion(),
          platform: process.platform,
          locale: 'zh-CN',
        },
        hostPermissions: entry.manifest.hostPermissions ?? [],
        fsStorage: createFsStorage({
          root: path.join(pluginDir, 'fs'),
        }),
        secret: createHeadlessSecretStore(path.join(pluginDir, 'secrets')),
        ffmpeg: permissions.has('ffmpeg')
          ? ffmpeg === undefined
            ? createHeadlessFfmpegCapability({
                fsRoot: path.join(pluginDir, 'fs'),
              })
            : ffmpeg
          : null,
      },
    };
  };

  return {
    async invokeHook(
      entry,
      hook,
      context,
      scopeId,
      writableMetadata,
    ): Promise<unknown> {
      const main = entry.manifest.main;
      if (!main) {
        return null;
      }
      let scriptSource: string;
      try {
        scriptSource = await readScriptSource(entry.record.packageDir, main);
      } catch (error) {
        throw new PluginError(
          'PLUGIN_EXECUTION_FAILED',
          500,
          error instanceof Error ? error.message : String(error),
        );
      }
      const metadata = new Map<string, string>();
      const built = buildContext(entry, writableMetadata, metadata);
      return sandbox.runHook(
        {
          pluginId: entry.manifest.id,
          hook,
          context,
          config: { ...entry.config },
          permissions: [...built.permissions],
          scriptSource,
          scopeId,
          timeoutMs,
          memoryLimitBytes,
        },
        createPluginHostCall(built.context),
      );
    },

    async invokeCommand(entry, commandId, payload): Promise<unknown> {
      const main = entry.manifest.main;
      if (!main) {
        throw new PluginError(
          'PLUGIN_COMMAND_NOT_FOUND',
          404,
          `插件命令未实现：${commandId}`,
        );
      }
      let scriptSource: string;
      try {
        scriptSource = await readScriptSource(entry.record.packageDir, main);
      } catch (error) {
        throw new PluginError(
          'PLUGIN_EXECUTION_FAILED',
          500,
          error instanceof Error ? error.message : String(error),
        );
      }
      const metadata = new Map<string, string>();
      const built = buildContext(entry, false, metadata);
      return sandbox.runCommand(
        {
          pluginId: entry.manifest.id,
          commandId,
          payload,
          config: { ...entry.config },
          permissions: [...built.permissions],
          scriptSource,
          scopeId: `command:${commandId}:${now()}`,
          timeoutMs,
          memoryLimitBytes,
        },
        createPluginHostCall(built.context),
      );
    },
  };
};
