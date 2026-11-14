import type { DownloadPluginRegistry } from '../registryTypes';
import type { DownloadPluginNotifyEvent } from '../types';
import { buildExternalDiagnostics } from './diagnostics';
import type {
  DownloadPluginDiagnostics,
  DownloadPluginInstallResult,
  DownloadPluginSyncResult,
} from './externalTypes';
import {
  installExternalPlugin,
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
import { syncInstalledPlugins } from './sync';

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
}

/** 外部插件管理器 */
export interface ExternalPluginManager {
  /** 同步已安装插件 */
  sync(): Promise<DownloadPluginSyncResult>;
  /** 安装插件 */
  install(sourcePath: string): Promise<DownloadPluginInstallResult>;
  /** 更新插件 */
  update(id: string, sourcePath: string): Promise<DownloadPluginInstallResult>;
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
}: ExternalPluginManagerOptions): ExternalPluginManager => {
  const packageRoot = resolvePackageRoot(baseDir);
  const stagingRoot = resolveStagingRoot(baseDir);
  const context: ExternalPluginLifecycleContext = {
    registry,
    store,
    packageRoot,
    stagingRoot,
    now,
    notify,
  };

  return {
    sync(): Promise<DownloadPluginSyncResult> {
      return syncInstalledPlugins({ registry, store, packageRoot, notify });
    },
    install(sourcePath: string): Promise<DownloadPluginInstallResult> {
      return installExternalPlugin(context, sourcePath);
    },
    update(
      id: string,
      sourcePath: string,
    ): Promise<DownloadPluginInstallResult> {
      return updateExternalPlugin(context, id, sourcePath);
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
      });
    },
  };
};
