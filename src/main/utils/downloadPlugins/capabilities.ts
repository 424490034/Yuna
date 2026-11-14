import type {
  DownloadPluginAppApi,
  DownloadPluginCapabilities,
  DownloadPluginConfig,
  DownloadPluginLogLevel,
  DownloadPluginManifest,
  DownloadPluginNotifyEvent,
} from './types';

/** 能力宿主依赖 */
export interface DownloadPluginCapabilityHost {
  /** 读取插件配置 */
  getConfig(pluginId: string): DownloadPluginConfig;
  /** 读取插件存储快照 */
  getStorage(pluginId: string): Record<string, string>;
  /** 写入插件存储项 */
  setStorageItem(pluginId: string, key: string, value: string): void;
  /** 删除插件存储项 */
  deleteStorageItem(pluginId: string, key: string): void;
  /** 读取元数据快照 */
  getMetadata(pluginId: string, scopeId: string): Record<string, string>;
  /** 写入元数据项 */
  setMetadataItem(
    pluginId: string,
    scopeId: string,
    key: string,
    value: string,
  ): void;
  /** 删除元数据项 */
  deleteMetadataItem(
    pluginId: string,
    scopeId: string,
    key: string,
  ): void;
  /** 追加插件日志 */
  appendLog(
    pluginId: string,
    level: DownloadPluginLogLevel,
    message: string,
  ): void;
  /** 发送站内通知 */
  notify(pluginId: string, event: DownloadPluginNotifyEvent): void;
  /** 应用信息 */
  appInfo: DownloadPluginAppApi;
}

/** 内置国际化文案 */
const MESSAGES: Record<string, string> = {
  'plugin.filenameTemplate.applied': '文件名模板已应用：{name}',
  'plugin.urlResolver.applied': '链接已替换为镜像：{url}',
  'plugin.urlResolver.noMatch': '未匹配到镜像规则：{url}',
  'plugin.task.completed': '任务已完成：{name}',
  'plugin.task.failed': '任务失败：{name}',
  'plugin.permission.denied': '插件未声明该能力：{permission}',
};

/**
 * 解析并填充文案参数
 * @param template 文案模板
 * @param params 参数
 * @returns 解析后的文案
 */
const formatMessage = (
  template: string,
  params: Record<string, string | number> = {},
): string =>
  template.replace(/\{(\w+)\}/g, (match, key: string) => {
    const value = params[key];
    return value === undefined ? match : String(value);
  });

/**
 * 解析插件国际化文案
 * @param key 文案键
 * @param params 文案参数
 * @returns 解析后的文案
 */
export const translatePluginMessage = (
  key: string,
  params?: Record<string, string | number>,
): string => {
  const template = MESSAGES[key] ?? key;
  return formatMessage(template, params);
};

/**
 * 创建国际化能力
 * @returns 国际化能力
 */
const createI18n = () => ({
  t(key: string, params?: Record<string, string | number>): string {
    return translatePluginMessage(key, params);
  },
});

/**
 * 创建日志能力
 * @param pluginId 插件标识
 * @param host 能力宿主
 * @returns 日志能力
 */
const createLog = (
  pluginId: string,
  host: DownloadPluginCapabilityHost,
) => ({
  info(message: string): void {
    host.appendLog(pluginId, 'info', message);
  },
  warn(message: string): void {
    host.appendLog(pluginId, 'warn', message);
  },
  error(message: string): void {
    host.appendLog(pluginId, 'error', message);
  },
});

/**
 * 创建存储能力
 * @param pluginId 插件标识
 * @param host 能力宿主
 * @returns 存储能力
 */
const createStorage = (
  pluginId: string,
  host: DownloadPluginCapabilityHost,
) => ({
  get(key: string): string | undefined {
    return host.getStorage(pluginId)[key];
  },
  set(key: string, value: string): void {
    host.setStorageItem(pluginId, key, value);
  },
  delete(key: string): void {
    host.deleteStorageItem(pluginId, key);
  },
  getAll(): Record<string, string> {
    return { ...host.getStorage(pluginId) };
  },
});

/**
 * 创建元数据能力
 * @param pluginId 插件标识
 * @param scopeId 作用域标识
 * @param host 能力宿主
 * @param writable 是否可写
 * @returns 元数据能力
 */
const createMetadata = (
  pluginId: string,
  scopeId: string,
  host: DownloadPluginCapabilityHost,
  writable: boolean,
) => {
  const api = {
    get(key: string): string | undefined {
      return host.getMetadata(pluginId, scopeId)[key];
    },
    has(key: string): boolean {
      return key in host.getMetadata(pluginId, scopeId);
    },
    getAll(): Record<string, string> {
      return { ...host.getMetadata(pluginId, scopeId) };
    },
  };
  if (!writable) {
    return api;
  }
  return {
    ...api,
    set(key: string, value: string): void {
      host.setMetadataItem(pluginId, scopeId, key, value);
    },
    delete(key: string): void {
      host.deleteMetadataItem(pluginId, scopeId, key);
    },
  };
};

/**
 * 创建通知能力
 * @param pluginId 插件标识
 * @param host 能力宿主
 * @returns 通知能力
 */
const createNotify = (
  pluginId: string,
  host: DownloadPluginCapabilityHost,
) => ({
  notify(event: DownloadPluginNotifyEvent): void {
    host.notify(pluginId, event);
  },
});

/**
 * 按清单权限构建能力集合
 * @param manifest 插件清单
 * @param host 能力宿主
 * @param scopeId 元数据作用域
 * @param writableMetadata 元数据是否可写
 * @returns 能力集合
 */
export const createPluginCapabilities = (
  manifest: DownloadPluginManifest,
  host: DownloadPluginCapabilityHost,
  scopeId: string,
  writableMetadata: boolean,
): DownloadPluginCapabilities => {
  const permissions = new Set(manifest.permissions);
  const capabilities: DownloadPluginCapabilities = {};
  if (permissions.has('log')) {
    capabilities.log = createLog(manifest.id, host);
  }
  if (permissions.has('app')) {
    capabilities.app = { ...host.appInfo };
  }
  if (permissions.has('i18n')) {
    capabilities.i18n = createI18n();
  }
  if (permissions.has('storage')) {
    capabilities.storage = createStorage(manifest.id, host);
  }
  if (permissions.has('metadata')) {
    capabilities.metadata = createMetadata(
      manifest.id,
      scopeId,
      host,
      writableMetadata,
    );
  }
  if (permissions.has('notify')) {
    capabilities.notify = createNotify(manifest.id, host);
  }
  return Object.freeze(capabilities);
};
