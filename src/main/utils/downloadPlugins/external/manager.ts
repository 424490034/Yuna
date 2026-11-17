import { resolvePluginDataRoot } from '../dataPaths';
import type { PluginConsentPreview, PluginGrantsMap } from '../types';
import type { DownloadPluginRegistry } from '../registryTypes';
import type { DownloadPluginNotifyEvent } from '../types';
import { buildExternalDiagnostics } from './diagnostics';
import type {
  DownloadPluginDiagnostics,
  DownloadPluginInstallOptions,
  DownloadPluginInstallResult,
  DownloadPluginSyncResult,
} from './externalTypes';
import {
  installExternalPlugin,
  inspectInstallExternalPlugin,
  inspectUpdateExternalPlugin,
  uninstallExternalPlugin,
  updateExternalPlugin,
  type ExternalPluginLifecycleContext,
} from './lifecycle';
import {
  createExternalPluginRecordStore,
  resolveExternalPluginBaseDir,
  resolvePackageRoot,
  resolveStagingRoot,
} from './recordStore';
import type { ExternalPluginRecordStore } from './recordStore';
import type { TrustedPluginKey } from './signature';
import { syncInstalledPlugins } from './sync';
import {
  injectedTrustRoot,
  resolveTrustRoot,
  type TrustRootResolution,
} from './trustRoot';

/** 显式允许未签名插件的环境变量 */
export const ALLOW_UNSIGNED_ENV = 'YUNA_DOWNLOAD_PLUGIN_ALLOW_UNSIGNED';

/** 外部插件管理器参数 */
export interface ExternalPluginManagerOptions {
  /** 插件注册表 */
  registry: DownloadPluginRegistry;
  /** 外部插件根目录 */
  baseDir?: string;
  /** 安装记录存储 */
  store?: ExternalPluginRecordStore;
  /** 时间源 */
  now?: () => number;
  /** 通知投递 */
  notify?: (pluginId: string, event: DownloadPluginNotifyEvent) => void;
  /** 是否允许未签名插件（仅测试或迁移场景） */
  allowUnsigned?: boolean;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
  /** 预解析的信任根状态（测试或上层注入） */
  trustRoot?: TrustRootResolution;
}

/** 外部插件管理器 */
export interface ExternalPluginManager {
  /** 同步已安装插件 */
  sync(): Promise<DownloadPluginSyncResult>;
  /** 预检安装权限差异 */
  inspectInstall(
    sourcePath: string,
    grants?: PluginGrantsMap,
  ): Promise<PluginConsentPreview>;
  /** 预检更新权限差异 */
  inspectUpdate(
    id: string,
    sourcePath: string,
    grants?: PluginGrantsMap,
  ): Promise<PluginConsentPreview>;
  /** 安装插件 */
  install(
    sourcePath: string,
    options?: DownloadPluginInstallOptions,
  ): Promise<DownloadPluginInstallResult>;
  /** 更新插件 */
  update(
    id: string,
    sourcePath: string,
    options?: DownloadPluginInstallOptions,
  ): Promise<DownloadPluginInstallResult>;
  /** 卸载插件 */
  uninstall(id: string): void;
  /** 读取诊断快照 */
  getDiagnostics(): DownloadPluginDiagnostics;
}

/** 创建外部插件管理器 */
export const createExternalPluginManager = ({
  registry,
  baseDir = resolveExternalPluginBaseDir(),
  store = createExternalPluginRecordStore(baseDir),
  now = () => Date.now(),
  notify,
  allowUnsigned,
  trustedKeys,
  trustRoot,
}: ExternalPluginManagerOptions): ExternalPluginManager => {
  const envAllowUnsigned = process.env[ALLOW_UNSIGNED_ENV] === '1';
  const effectiveAllowUnsigned = allowUnsigned ?? envAllowUnsigned;
  const allowUnsignedSource: 'option' | 'environment' | 'default' =
    allowUnsigned !== undefined
      ? 'option'
      : envAllowUnsigned
        ? 'environment'
        : 'default';
  const resolution =
    trustRoot ??
    (trustedKeys ? injectedTrustRoot(trustedKeys) : resolveTrustRoot());
  const effectiveTrustedKeys = trustedKeys ?? resolution.keys;
  const packageRoot = resolvePackageRoot(baseDir);
  const stagingRoot = resolveStagingRoot(baseDir);
  const context: ExternalPluginLifecycleContext = {
    registry,
    store,
    baseDir,
    dataRoot: resolvePluginDataRoot(baseDir),
    packageRoot,
    stagingRoot,
    now,
    notify,
    allowUnsigned: effectiveAllowUnsigned,
    trustedKeys: effectiveTrustedKeys,
  };

  return {
    sync(): Promise<DownloadPluginSyncResult> {
      return syncInstalledPlugins({
        registry,
        store,
        packageRoot,
        notify,
        trustedKeys: effectiveTrustedKeys,
        allowUnsigned: effectiveAllowUnsigned,
      });
    },
    inspectInstall(
      sourcePath: string,
      grants?: PluginGrantsMap,
    ): Promise<PluginConsentPreview> {
      return inspectInstallExternalPlugin(context, sourcePath, grants);
    },
    inspectUpdate(
      id: string,
      sourcePath: string,
      grants?: PluginGrantsMap,
    ): Promise<PluginConsentPreview> {
      return inspectUpdateExternalPlugin(context, { id, sourcePath, grants });
    },
    install(
      sourcePath: string,
      options?: DownloadPluginInstallOptions,
    ): Promise<DownloadPluginInstallResult> {
      return installExternalPlugin(context, sourcePath, options);
    },
    update(
      id: string,
      sourcePath: string,
      options?: DownloadPluginInstallOptions,
    ): Promise<DownloadPluginInstallResult> {
      return updateExternalPlugin(context, { id, sourcePath, options });
    },
    uninstall(id: string): void {
      uninstallExternalPlugin(context, id);
    },
    getDiagnostics(): DownloadPluginDiagnostics {
      return buildExternalDiagnostics({
        registry,
        store,
        packageRoot,
        now,
        trustedKeys: effectiveTrustedKeys,
        trustRoot: resolution,
        allowUnsigned: effectiveAllowUnsigned,
        allowUnsignedSource,
      });
    },
  };
};
