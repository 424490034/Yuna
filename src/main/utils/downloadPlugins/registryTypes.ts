import type {
  DownloadPluginConfig,
  DownloadPluginDefinition,
  DownloadPluginDescriptor,
  DownloadPluginHookName,
  DownloadPluginLogEntry,
  DownloadPluginLogLevel,
  DownloadPluginManifest,
} from './types';

/** 插件注册表接口 */
export interface DownloadPluginRegistry {
  /** 列出插件描述 */
  list(): DownloadPluginDescriptor[];
  /** 注册外部插件 */
  register(definition: DownloadPluginDefinition): DownloadPluginDescriptor;
  /** 注销外部插件 */
  unregister(pluginId: string): void;
  /** 判断插件是否已注册 */
  has(pluginId: string): boolean;
  /** 读取插件描述 */
  get(pluginId: string): DownloadPluginDescriptor | undefined;
  /** 读取插件清单 */
  getManifest(pluginId: string): DownloadPluginManifest | undefined;
  /** 读取启用插件 */
  getEnabled(hook: DownloadPluginHookName): DownloadPluginDefinition[];
  /** 读取插件定义 */
  getDefinition(pluginId: string): DownloadPluginDefinition | undefined;
  /** 启用或停用插件 */
  setEnabled(pluginId: string, enabled: boolean): DownloadPluginDescriptor;
  /** 读取插件配置 */
  getConfig(pluginId: string): DownloadPluginConfig;
  /** 更新插件配置 */
  updateConfig(
    pluginId: string,
    patch: Record<string, unknown>,
  ): DownloadPluginDescriptor;
  /** 读取插件存储 */
  getStorage(pluginId: string): Record<string, string>;
  /** 写入插件存储项 */
  setStorageItem(pluginId: string, key: string, value: string): void;
  /** 删除插件存储项 */
  deleteStorageItem(pluginId: string, key: string): void;
  /** 追加插件日志 */
  appendLog(
    pluginId: string,
    level: DownloadPluginLogLevel,
    message: string,
  ): void;
  /** 读取插件日志 */
  getLogs(pluginId: string, limit?: number): DownloadPluginLogEntry[];
  /** 立即写入持久化状态 */
  flush(): void;
  /** 释放资源 */
  dispose(): void;
}
