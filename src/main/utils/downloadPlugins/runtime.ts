import { createPluginCapabilities } from './capabilities';
import type { DownloadPluginCapabilityHost } from './capabilities';
import { createDownloadPluginCommandRuntime } from './commandRuntime';
import {
  createPluginFsStorage,
  createPluginSecretStore,
  resolvePluginFsRoot,
} from './dataPaths';
import { mergeBeforeCreateEffects } from './effectPolicy';
import { resolveExternalPluginBaseDir } from './external/recordStore';
import {
  disposePluginFfmpegManager,
  getPluginFfmpegManager,
  type PluginFfmpegManager,
} from './ffmpeg';
import type { FinalizeJournalStore } from './finalizeJournal';
import { runWithTimeout, toErrorMessage } from './hookRunner';
import type { DownloadPluginRegistry } from './registryTypes';
import { createDownloadPluginTerminalRuntime } from './terminalRuntime';
import type {
  BeforeCreatePluginEffects,
  BeforeCreatePluginRequest,
  BeforeCreatePluginResult,
  DownloadPluginApi,
  DownloadPluginDefinition,
  DownloadPluginFfmpegScope,
  DownloadPluginLogLevel,
  DownloadPluginManifest,
  DownloadPluginNotifyEvent,
  DownloadPluginTaskSnapshot,
} from './types';

/** 默认钩子超时（毫秒） */
const DEFAULT_TIMEOUT_MS = 2000;

/** 创建插件运行时参数 */
export interface DownloadPluginRuntimeOptions {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 钩子超时（毫秒） */
  timeoutMs?: number;
  /** 时间源 */
  now?: () => number;
  /** 站内通知投递 */
  broadcast?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 解析实际生效权限 */
  resolvePermissions?: (
    pluginId: string,
    manifest: DownloadPluginManifest,
  ) => ReadonlyArray<string>;
  /** finalize 文件 journal */
  finalizeJournal?: FinalizeJournalStore;
  /** 插件数据根目录 */
  pluginBaseDir?: string;
  /** FFmpeg 管理器 */
  ffmpegManager?: PluginFfmpegManager;
}

/** 下载插件运行时接口 */
export interface DownloadPluginRuntime {
  /** 创建任务前钩子 */
  applyBeforeCreate(
    request: BeforeCreatePluginRequest,
  ): Promise<BeforeCreatePluginResult>;
  /** 处理任务快照 */
  handleTasks(tasks: DownloadPluginTaskSnapshot[]): void;
  /** 执行插件命令 */
  executeCommand(
    pluginId: string,
    commandId: string,
    payload: unknown,
  ): Promise<unknown>;
  /** 写入持久化状态 */
  flush(): void;
  /** 释放资源 */
  dispose(): void;
}

/**
 * 创建下载插件运行时
 * @param options 运行时参数
 * @returns 插件运行时
 */
export const createDownloadPluginRuntime = (
  options: DownloadPluginRuntimeOptions,
): DownloadPluginRuntime => {
  const {
    registry,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    now = () => Date.now(),
    broadcast,
    resolvePermissions,
    finalizeJournal,
    pluginBaseDir = resolveExternalPluginBaseDir(),
    ffmpegManager = getPluginFfmpegManager(pluginBaseDir),
  } = options;
  const ownsFfmpegManager = options.ffmpegManager === undefined;
  const metadataStore = new Map<string, Map<string, string>>();
  const fsStorageCache = new Map<
    string,
    ReturnType<typeof createPluginFsStorage>
  >();
  const secretStoreCache = new Map<
    string,
    ReturnType<typeof createPluginSecretStore>
  >();

  /**
   * 读取插件文件存储
   * @param pluginId 插件标识
   * @returns 文件存储
   */
  const getFsStorage = (pluginId: string) => {
    let storage = fsStorageCache.get(pluginId);
    if (!storage) {
      storage = createPluginFsStorage(pluginBaseDir, pluginId);
      fsStorageCache.set(pluginId, storage);
    }
    return storage;
  };

  /**
   * 读取插件密钥存储
   * @param pluginId 插件标识
   * @returns 密钥存储
   */
  const getSecretStore = (pluginId: string) => {
    let store = secretStoreCache.get(pluginId);
    if (!store) {
      store = createPluginSecretStore(pluginBaseDir, pluginId);
      secretStoreCache.set(pluginId, store);
    }
    return store;
  };

  /**
   * 构造元数据键
   * @param pluginId 插件标识
   * @param scopeId 作用域标识
   * @returns 元数据键
   */
  const metadataKey = (pluginId: string, scopeId: string): string =>
    `${pluginId}\u0000${scopeId}`;

  /**
   * 读取元数据映射
   * @param pluginId 插件标识
   * @param scopeId 作用域标识
   * @returns 元数据映射
   */
  const getMetadataMap = (
    pluginId: string,
    scopeId: string,
  ): Map<string, string> => {
    const key = metadataKey(pluginId, scopeId);
    let map = metadataStore.get(key);
    if (!map) {
      map = new Map();
      metadataStore.set(key, map);
    }
    return map;
  };

  /**
   * 投递站内通知
   * @param pluginId 插件标识
   * @param event 通知事件
   */
  const notify = (pluginId: string, event: DownloadPluginNotifyEvent): void => {
    if (broadcast) {
      broadcast(pluginId, event);
      return;
    }
    const level =
      event.level === 'error'
        ? 'error'
        : event.level === 'warning'
          ? 'warn'
          : 'info';
    registry.appendLog(pluginId, level, `[通知] ${event.title}：${event.body}`);
  };

  /** 能力宿主 */
  const capabilityHost: DownloadPluginCapabilityHost = {
    getConfig: (pluginId) => registry.getConfig(pluginId),
    getStorage: (pluginId) => registry.getStorage(pluginId),
    setStorageItem: (pluginId, key, value) =>
      registry.setStorageItem(pluginId, key, value),
    deleteStorageItem: (pluginId, key) =>
      registry.deleteStorageItem(pluginId, key),
    getMetadata: (pluginId, scopeId) =>
      Object.fromEntries(getMetadataMap(pluginId, scopeId)),
    setMetadataItem: (pluginId, scopeId, key, value) => {
      getMetadataMap(pluginId, scopeId).set(key, value);
    },
    deleteMetadataItem: (pluginId, scopeId, key) => {
      getMetadataMap(pluginId, scopeId).delete(key);
    },
    appendLog: (pluginId, level: DownloadPluginLogLevel, message) =>
      registry.appendLog(pluginId, level, message),
    notify,
    appInfo: {
      name: 'Yuna',
      version: process.env.npm_package_version ?? '0.0.0',
      platform: process.platform,
      locale: 'zh-CN',
    },
    getFsStorage,
    getSecretStore,
    createFfmpegCapability: (pluginId, scope) =>
      ffmpegManager.createSession({
        pluginId,
        storage: getFsStorage(pluginId),
        storageRoot: resolvePluginFsRoot(pluginBaseDir, pluginId),
        scope,
      }),
  };

  /**
   * 构造插件接口
   * @param manifest 插件清单
   * @param scopeId 元数据作用域
   * @param writableMetadata 元数据是否可写
   * @returns 插件接口
   */
  const buildApi = (
    manifest: DownloadPluginManifest,
    scopeId: string,
    writableMetadata: boolean,
    ffmpegScope: DownloadPluginFfmpegScope = { mode: 'command' },
  ): DownloadPluginApi => ({
    pluginId: manifest.id,
    config: registry.getConfig(manifest.id),
    capabilities: createPluginCapabilities(
      manifest,
      capabilityHost,
      scopeId,
      writableMetadata,
      resolvePermissions
        ? resolvePermissions(manifest.id, manifest)
        : undefined,
      ffmpegScope,
    ),
  });

  /**
   * 执行单个创建前插件
   * @param definition 插件定义
   * @param request 当前请求
   * @returns 变更后的请求
   */
  const runBeforeCreatePlugin = async (
    definition: DownloadPluginDefinition,
    request: BeforeCreatePluginRequest,
  ): Promise<BeforeCreatePluginRequest> => {
    const handler = definition.beforeCreate;
    if (!handler) {
      return request;
    }
    const scopeId = `before-create:${now()}`;
    const api = buildApi(definition.manifest, scopeId, true, {
      mode: 'hook',
    });
    try {
      const effects = await runWithTimeout<BeforeCreatePluginEffects | void>(
        () => handler(request, api),
        timeoutMs,
      );
      return effects ? mergeBeforeCreateEffects(request, effects) : request;
    } finally {
      metadataStore.delete(metadataKey(definition.manifest.id, scopeId));
    }
  };
  const terminal = createDownloadPluginTerminalRuntime({
    registry,
    timeoutMs,
    buildApi,
    finalizeJournal,
    onTaskEnd: (taskId) => {
      void ffmpegManager.finishTask(taskId);
    },
  });
  const commands = createDownloadPluginCommandRuntime({
    registry,
    timeoutMs,
    buildApi,
    now,
  });
  return {
    async applyBeforeCreate(
      request: BeforeCreatePluginRequest,
    ): Promise<BeforeCreatePluginResult> {
      let working: BeforeCreatePluginRequest = {
        ...request,
        uris: [...request.uris],
        outs: request.outs ? [...request.outs] : undefined,
        options: { ...(request.options ?? {}) },
        headers: { ...(request.headers ?? {}) },
      };
      const appliedPlugins: string[] = [];
      const errors: BeforeCreatePluginResult['errors'] = [];
      for (const definition of registry.getEnabled('beforeCreate')) {
        try {
          working = await runBeforeCreatePlugin(definition, working);
          appliedPlugins.push(definition.manifest.id);
        } catch (error) {
          const message = toErrorMessage(error);
          errors.push({ pluginId: definition.manifest.id, message });
          registry.appendLog(
            definition.manifest.id,
            'error',
            `beforeCreate 钩子失败：${message}`,
          );
        }
      }
      return { request: working, appliedPlugins, errors };
    },

    handleTasks(tasks: DownloadPluginTaskSnapshot[]): void {
      terminal.handleTasks(tasks);
    },
    executeCommand(
      pluginId: string,
      commandId: string,
      payload: unknown,
    ): Promise<unknown> {
      return commands.executeCommand(pluginId, commandId, payload);
    },

    flush(): void {
      registry.flush();
    },

    dispose(): void {
      ffmpegManager.dispose();
      if (ownsFfmpegManager) {
        disposePluginFfmpegManager(pluginBaseDir);
      }
      registry.dispose();
    },
  };
};
