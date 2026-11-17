import { createHash, createHmac, randomBytes } from 'node:crypto';
import {
  createFsStorageCapability,
  createSecretCapability,
} from './capabilityStorage';
import type { PluginFsStorage } from './fsStorage/fsStorage';
import { performSandboxHttp } from './sandbox/http';
import type { PluginSecretStore } from './secretStore/secretStore';
import type {
  DownloadPluginAppApi,
  DownloadPluginCapabilities,
  DownloadPluginConfig,
  DownloadPluginCryptoApi,
  DownloadPluginDigestAlgorithm,
  DownloadPluginFfmpegApi,
  DownloadPluginFfmpegScope,
  DownloadPluginHttpApi,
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
  /** 读取插件文件存储 */
  getFsStorage?(pluginId: string): PluginFsStorage;
  /** 读取插件密钥存储 */
  getSecretStore?(pluginId: string): PluginSecretStore;
  /** 创建 FFmpeg 能力会话 */
  createFfmpegCapability?(
    pluginId: string,
    scope: DownloadPluginFfmpegScope,
  ): DownloadPluginFfmpegApi;
}

/** 内置国际化文案 */
const MESSAGES: Record<string, string> = {
  'plugin.filenameTemplate.applied': '文件名模板已应用：{name}',
  'plugin.urlResolver.applied': '链接已替换为镜像：{url}',
  'plugin.pageScraper.applied': '页面解析出 {count} 个链接',
  'plugin.pageScraper.empty': '页面未找到可下载资源',
  'plugin.pageScraper.failed': '页面资源解析失败：{reason}',
  'plugin.pageScraper.unavailable': '页面解析需要 HTTP 权限',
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
 * 创建受控 HTTP 能力
 * @returns HTTP 接口
 */
const createHttp = (
  manifest: DownloadPluginManifest,
): DownloadPluginHttpApi => ({
  request: (request) =>
    manifest.builtin
      ? performSandboxHttp(request)
      : performSandboxHttp(request, {
          hostPermissions: manifest.hostPermissions ?? [],
          enforce: true,
        }),
});

/** Maximum text size accepted by crypto helpers */
const MAX_CRYPTO_TEXT = 1024 * 1024;

/**
 * Validate digest algorithm
 * @param algorithm Algorithm name
 * @returns Supported algorithm
 */
const readAlgorithm = (
  algorithm: DownloadPluginDigestAlgorithm,
): DownloadPluginDigestAlgorithm => {
  if (algorithm === 'md5' || algorithm === 'sha1' || algorithm === 'sha256') {
    return algorithm;
  }
  throw new Error(`不支持的摘要算法：${String(algorithm)}`);
};

/**
 * Validate crypto text input
 * @param value Input text
 * @returns Input text
 */
const readCryptoText = (value: string): string => {
  if (typeof value !== 'string' || value.length > MAX_CRYPTO_TEXT) {
    throw new Error('加密输入长度不合法');
  }
  return value;
};

/**
 * Create controlled crypto capability
 * @returns Crypto API
 */
export const createPluginCrypto = (): DownloadPluginCryptoApi => ({
  digest(algorithm, data) {
    return createHash(readAlgorithm(algorithm))
      .update(readCryptoText(data), 'utf8')
      .digest('hex');
  },
  hmac(algorithm, key, data) {
    return createHmac(readAlgorithm(algorithm), readCryptoText(key))
      .update(readCryptoText(data), 'utf8')
      .digest('hex');
  },
  randomBytes(length) {
    if (!Number.isInteger(length) || length < 1 || length > 64) {
      throw new Error('随机字节长度需在 1 到 64 之间');
    }
    return randomBytes(length).toString('hex');
  },
  base64Encode(data) {
    return Buffer.from(readCryptoText(data), 'utf8').toString('base64');
  },
  base64Decode(data) {
    return Buffer.from(readCryptoText(data), 'base64').toString('utf8');
  },
});

/**
 * 按清单权限构建能力集合
 * @param manifest 插件清单
 * @param host 能力宿主
 * @param scopeId 元数据作用域
 * @param writableMetadata 元数据是否可写
 * @param effective 实际生效权限
 * @param ffmpegScope FFmpeg 调用范围
 * @returns 能力集合
 */
export const createPluginCapabilities = (
  manifest: DownloadPluginManifest,
  host: DownloadPluginCapabilityHost,
  scopeId: string,
  writableMetadata: boolean,
  effective: ReadonlyArray<string> = manifest.permissions,
  ffmpegScope: DownloadPluginFfmpegScope = { mode: 'command' },
): DownloadPluginCapabilities => {
  const permissions = new Set(effective);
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
  if (permissions.has('http')) {
    capabilities.http = createHttp(manifest);
  }
  if (permissions.has('crypto')) {
    capabilities.crypto = createPluginCrypto();
  }
  if (permissions.has('ffmpeg') && host.createFfmpegCapability) {
    capabilities.ffmpeg = host.createFfmpegCapability(
      manifest.id,
      ffmpegScope,
    );
  }
  const fsStorage = createFsStorageCapability(manifest.id, permissions, host);
  if (fsStorage) {
    capabilities.fsStorage = fsStorage;
  }
  const secret = createSecretCapability(manifest.id, permissions, host);
  if (secret) {
    capabilities.secret = secret;
  }
  return Object.freeze(capabilities);
};
