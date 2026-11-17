import { translatePluginMessage } from '../capabilities';
import {
  createPluginFsStorage,
  createPluginSecretStore,
  resolvePluginFsRoot,
} from '../dataPaths';
import {
  getPluginFfmpegManager,
  type PluginFfmpegManager,
} from '../ffmpeg';
import { emitDownloadPluginNotification } from '../notifyHub';
import type { DownloadPluginRegistry } from '../registryTypes';
import type {
  DownloadPluginCapabilityName,
  DownloadPluginCommandHandler,
  DownloadPluginDefinition,
  DownloadPluginFfmpegScope,
  DownloadPluginHookName,
  DownloadPluginManifest,
  DownloadPluginNotifyEvent,
} from '../types';
import { createSandboxHostCall } from '../sandbox/hostBridge';
import type { SandboxHostDependencies } from '../sandbox/hostBridge';
import { performSandboxHttp } from '../sandbox/http';
import { createQuickJsPluginSandbox } from '../sandbox/sandbox';
import type { PluginSandbox } from '../sandbox/sandboxTypes';
import { resolveExternalPluginBaseDir } from './recordStore';
import {
  buildScriptHookScope,
  createScriptFfmpegCapability,
} from './scriptFfmpeg';
import { readScriptSource } from './scriptEntry';
import {
  normalizeBeforeCreateResult,
  normalizeBeforeFinalizeResult,
} from './scriptResults';

/** 脚本钩子执行超时 */
const SCRIPT_TIMEOUT_MS = 2000;

/** 脚本沙箱内存上限 */
const SCRIPT_MEMORY_BYTES = 16 * 1024 * 1024;

/** 脚本插件定义参数 */
export interface ScriptPluginDefinitionOptions {
  /** 插件清单 */
  manifest: DownloadPluginManifest;
  /** 插件包根目录 */
  packageDir: string;
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 沙箱实现 */
  sandbox?: PluginSandbox;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 时间源 */
  now?: () => number;
  /** 解析实际生效权限 */
  resolvePermissions?: (
    manifest: DownloadPluginManifest,
  ) => ReadonlyArray<DownloadPluginCapabilityName>;
  /** 插件数据根目录 */
  baseDir?: string;
  /** FFmpeg 管理器 */
  ffmpegManager?: PluginFfmpegManager;
}

/**
 * 创建脚本插件定义
 * @param options 定义参数
 * @returns 插件定义
 */
export const createScriptPluginDefinition = (
  options: ScriptPluginDefinitionOptions,
): DownloadPluginDefinition => {
  const {
    manifest,
    packageDir,
    registry,
    sandbox = createQuickJsPluginSandbox({
      timeoutMs: SCRIPT_TIMEOUT_MS,
      memoryLimitBytes: SCRIPT_MEMORY_BYTES,
    }),
    notify,
    now = () => Date.now(),
  } = options;
  const pluginBaseDir = options.baseDir ?? resolveExternalPluginBaseDir();
  const providedFfmpegManager = options.ffmpegManager;
  const resolveFfmpegManager = (): PluginFfmpegManager =>
    providedFfmpegManager ?? getPluginFfmpegManager(pluginBaseDir);
  const scriptEntry = manifest.main;
  if (!scriptEntry) {
    throw new Error(`脚本插件缺少入口：${manifest.id}`);
  }
  /** 每次执行时解析生效权限，确保撤销后立即失效 */
  const resolveEffectivePermissions = (): Set<DownloadPluginCapabilityName> =>
    new Set(
      options.resolvePermissions
        ? options.resolvePermissions(manifest)
        : manifest.permissions,
    );
  const sendNotify =
    notify ??
    ((pluginId: string, event: DownloadPluginNotifyEvent): void => {
      if (emitDownloadPluginNotification(pluginId, event)) {
        return;
      }
      const level =
        event.level === 'error'
          ? 'error'
          : event.level === 'warning'
            ? 'warn'
            : 'info';
      registry.appendLog(pluginId, level, `[通知] ${event.title}：${event.body}`);
    });

  /**
   * 构建沙箱宿主依赖
   * @param metadata 元数据映射
   * @returns 宿主依赖
   */
  const buildDependencies = (
    metadata: Map<string, string>,
    permissions: ReadonlySet<DownloadPluginCapabilityName>,
    ffmpegScope: DownloadPluginFfmpegScope,
  ): SandboxHostDependencies => {
    const fsStorage = createPluginFsStorage(pluginBaseDir, manifest.id);
    const usesFfmpeg = permissions.has('ffmpeg');
    return {
      appendLog: (level, message) =>
        registry.appendLog(manifest.id, level, message),
      getConfig: () => registry.getConfig(manifest.id),
      getStorage: () => registry.getStorage(manifest.id),
      setStorageItem: (key, value) =>
        registry.setStorageItem(manifest.id, key, value),
      deleteStorageItem: (key) =>
        registry.deleteStorageItem(manifest.id, key),
      getMetadata: () => Object.fromEntries(metadata),
      setMetadataItem: (key, value) => {
        metadata.set(key, value);
      },
      deleteMetadataItem: (key) => {
        metadata.delete(key);
      },
      notify: (event) => sendNotify(manifest.id, event),
      appInfo: {
        name: 'Yuna',
        version: process.env.npm_package_version ?? '0.0.0',
        platform: process.platform,
        locale: 'zh-CN',
      },
      translate: (key, params) => translatePluginMessage(key, params),
      http: (request) =>
        performSandboxHttp(request, {
          hostPermissions: manifest.hostPermissions ?? [],
          enforce: true,
        }),
      fsStorage,
      secret: createPluginSecretStore(pluginBaseDir, manifest.id),
      ffmpeg: usesFfmpeg
        ? createScriptFfmpegCapability({
            manager: resolveFfmpegManager(),
            pluginId: manifest.id,
            storage: fsStorage,
            storageRoot: resolvePluginFsRoot(pluginBaseDir, manifest.id),
            permissions,
            scope: ffmpegScope,
          })
        : undefined,
      ffmpegInfo: usesFfmpeg
        ? () => resolveFfmpegManager().info()
        : undefined,
    };
  };

  /**
   * 执行脚本钩子
   * @param hook 钩子名称
   * @param context 钩子上下文
   * @param scopeId 作用域
   * @returns 钩子结果
   */
  const runScriptHook = async (
    hook: DownloadPluginHookName,
    context: unknown,
    scopeId: string,
  ): Promise<unknown> => {
    const scriptSource = await readScriptSource(packageDir, scriptEntry);
    const metadata = new Map<string, string>();
    const permissions = resolveEffectivePermissions();
    return sandbox.runHook(
      {
        pluginId: manifest.id,
        hook,
        context,
        config: registry.getConfig(manifest.id),
        permissions: [...permissions],
        scriptSource,
        scopeId,
        timeoutMs: SCRIPT_TIMEOUT_MS,
        memoryLimitBytes: SCRIPT_MEMORY_BYTES,
      },
      createSandboxHostCall({
        pluginId: manifest.id,
        permissions,
        writableMetadata: hook === 'beforeCreate',
        dependencies: buildDependencies(
          metadata,
          permissions,
          buildScriptHookScope(hook, context),
        ),
      }),
    );
  };

  /**
   * 执行插件命令
   * @param commandId 命令标识
   * @param payload 命令载荷
   * @returns 命令结果
   */
  const runScriptCommand = async (
    commandId: string,
    payload: unknown,
  ): Promise<unknown> => {
    const scriptSource = await readScriptSource(packageDir, scriptEntry);
    const metadata = new Map<string, string>();
    const permissions = resolveEffectivePermissions();
    return sandbox.runCommand(
      {
        pluginId: manifest.id,
        commandId,
        payload,
        config: registry.getConfig(manifest.id),
        permissions: [...permissions],
        scriptSource,
        scopeId: `command:${commandId}:${now()}`,
        timeoutMs: SCRIPT_TIMEOUT_MS,
        memoryLimitBytes: SCRIPT_MEMORY_BYTES,
      },
      createSandboxHostCall({
        pluginId: manifest.id,
        permissions,
        writableMetadata: false,
        dependencies: buildDependencies(metadata, permissions, {
          mode: 'command',
        }),
      }),
    );
  };

  const commands: Record<string, DownloadPluginCommandHandler> = {};
  (manifest.commands ?? []).forEach((command) => {
    commands[command.id] = (payload) =>
      runScriptCommand(command.id, payload);
  });

  return {
    manifest,
    commands,
    beforeCreate: async (context) =>
      normalizeBeforeCreateResult(
        await runScriptHook(
          'beforeCreate',
          context,
          `before-create:${now()}`,
        ),
      ),
    beforeFinalize: async (context) =>
      normalizeBeforeFinalizeResult(
        await runScriptHook(
          'beforeFinalize',
          context,
          `before-finalize:${context.task.gid}`,
        ),
      ),
    afterComplete: async (context) => {
      await runScriptHook(
        'afterComplete',
        context,
        `after-complete:${context.task.gid}`,
      );
    },
    onError: async (context) => {
      await runScriptHook('onError', context, `on-error:${context.task.gid}`);
    },
  };
};
