import { createPluginCrypto } from '../capabilities';
import type { DownloadPluginFfmpegApi } from '../ffmpeg';
import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type { PluginSecretStore } from '../secretStore/secretStore';
import {
  FFMPEG_HOST_OPERATIONS,
  callFfmpegHost,
} from './ffmpegHostBridge';
import {
  STORAGE_HOST_OPERATIONS,
  callStorageHost,
} from './storageHostBridge';
import type {
  DownloadPluginAppApi,
  DownloadPluginCapabilityName,
  DownloadPluginConfig,
  DownloadPluginDigestAlgorithm,
  DownloadPluginHttpRequest,
  DownloadPluginHttpResponse,
  DownloadPluginLogLevel,
  DownloadPluginNotifyEvent,
} from '../types';
import {
  MAX_KEY_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_VALUE_LENGTH,
  assertPermission,
  isRecord,
  normalizeHttpRequest,
  normalizeNotifyEvent,
  readLogLevel,
  readPayload,
  readString,
} from './hostValidation';
import type { SandboxHostCall } from './sandboxTypes';

/** 沙箱宿主依赖 */
export interface SandboxHostDependencies {
  /** 追加日志 */
  appendLog(level: DownloadPluginLogLevel, message: string): void;
  /** 读取配置 */
  getConfig(): DownloadPluginConfig;
  /** 读取存储快照 */
  getStorage(): Record<string, string>;
  /** 写入存储项 */
  setStorageItem(key: string, value: string): void;
  /** 删除存储项 */
  deleteStorageItem(key: string): void;
  /** 读取元数据快照 */
  getMetadata(): Record<string, string>;
  /** 写入元数据项 */
  setMetadataItem(key: string, value: string): void;
  /** 删除元数据项 */
  deleteMetadataItem(key: string): void;
  /** 发送通知 */
  notify(event: DownloadPluginNotifyEvent): void;
  /** 应用信息 */
  appInfo: DownloadPluginAppApi;
  /** 国际化翻译 */
  translate(key: string, params?: Record<string, string | number>): string;
  /** 受控 HTTP 请求 */
  http(request: DownloadPluginHttpRequest): Promise<DownloadPluginHttpResponse>;
  /** 插件文件存储 */
  fsStorage?: PluginFsStorage;
  /** 插件密钥存储 */
  secret?: PluginSecretStore;
  /** 插件 FFmpeg 能力 */
  ffmpeg?: DownloadPluginFfmpegApi;
  /** 读取 FFmpeg 运行时信息 */
  ffmpegInfo?: () => Promise<{ available: boolean; version?: string }>;
}

/** 沙箱宿主上下文 */
export interface SandboxHostContext {
  /** 插件标识 */
  pluginId: string;
  /** 已声明能力 */
  permissions: ReadonlySet<DownloadPluginCapabilityName>;
  /** 元数据是否可写 */
  writableMetadata: boolean;
  /** 宿主依赖 */
  dependencies: SandboxHostDependencies;
}

/**
 * Read digest algorithm
 * @param value Raw value
 * @returns Supported algorithm
 */
const readDigestAlgorithm = (
  value: unknown,
): DownloadPluginDigestAlgorithm => {
  if (value === 'md5' || value === 'sha1' || value === 'sha256') {
    return value;
  }
  throw new Error(`不支持的摘要算法：${String(value)}`);
};

/**
 * 创建沙箱宿主调用函数
 * @param context 调用上下文
 * @returns 宿主调用函数
 */
export const createSandboxHostCall = (
  context: SandboxHostContext,
): SandboxHostCall => {
  const { dependencies } = context;
  const crypto = createPluginCrypto();
  return async (operation: string, payloadJson: string): Promise<string> => {
    const payload = readPayload(payloadJson);
    if (STORAGE_HOST_OPERATIONS.has(operation)) {
      const result = await callStorageHost(operation, payload, context);
      return JSON.stringify(result === undefined ? null : result);
    }
    if (FFMPEG_HOST_OPERATIONS.has(operation)) {
      const result = await callFfmpegHost(operation, payload, context);
      return JSON.stringify(result === undefined ? null : result);
    }
    let value: unknown;
    switch (operation) {
      case 'config':
        value = dependencies.getConfig();
        break;
      case 'app':
        assertPermission(context, 'app');
        value = dependencies.appInfo;
        break;
      case 'log':
        assertPermission(context, 'log');
        dependencies.appendLog(
          readLogLevel(payload.level),
          readString(payload.message, 'message', MAX_TEXT_LENGTH),
        );
        value = null;
        break;
      case 'i18n':
        assertPermission(context, 'i18n');
        value = dependencies.translate(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          isRecord(payload.params)
            ? (payload.params as Record<string, string | number>)
            : undefined,
        );
        break;
      case 'storage.get':
        assertPermission(context, 'storage');
        value =
          dependencies.getStorage()[
            readString(payload.key, 'key', MAX_KEY_LENGTH)
          ];
        break;
      case 'storage.getAll':
        assertPermission(context, 'storage');
        value = dependencies.getStorage();
        break;
      case 'storage.set':
        assertPermission(context, 'storage');
        dependencies.setStorageItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          readString(payload.value, 'value', MAX_VALUE_LENGTH),
        );
        value = null;
        break;
      case 'storage.delete':
        assertPermission(context, 'storage');
        dependencies.deleteStorageItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        value = null;
        break;
      case 'metadata.get':
        assertPermission(context, 'metadata');
        value =
          dependencies.getMetadata()[
            readString(payload.key, 'key', MAX_KEY_LENGTH)
          ];
        break;
      case 'metadata.has':
        assertPermission(context, 'metadata');
        value = Object.prototype.hasOwnProperty.call(
          dependencies.getMetadata(),
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        break;
      case 'metadata.getAll':
        assertPermission(context, 'metadata');
        value = dependencies.getMetadata();
        break;
      case 'metadata.set':
        assertPermission(context, 'metadata');
        if (!context.writableMetadata) {
          throw new Error('该钩子不允许写入元数据');
        }
        dependencies.setMetadataItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          readString(payload.value, 'value', MAX_VALUE_LENGTH),
        );
        value = null;
        break;
      case 'metadata.delete':
        assertPermission(context, 'metadata');
        if (!context.writableMetadata) {
          throw new Error('该钩子不允许写入元数据');
        }
        dependencies.deleteMetadataItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        value = null;
        break;
      case 'notify':
        assertPermission(context, 'notify');
        dependencies.notify(normalizeNotifyEvent(payload));
        value = null;
        break;
      case 'http':
        assertPermission(context, 'http');
        value = await dependencies.http(normalizeHttpRequest(payload));
        break;
      case 'crypto.digest':
        assertPermission(context, 'crypto');
        value = crypto.digest(
          readDigestAlgorithm(payload.algorithm),
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.hmac':
        assertPermission(context, 'crypto');
        value = crypto.hmac(
          readDigestAlgorithm(payload.algorithm),
          readString(payload.key, 'key', MAX_TEXT_LENGTH),
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.randomBytes':
        assertPermission(context, 'crypto');
        value = crypto.randomBytes(
          typeof payload.length === 'number' ? payload.length : Number.NaN,
        );
        break;
      case 'crypto.base64Encode':
        assertPermission(context, 'crypto');
        value = crypto.base64Encode(
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.base64Decode':
        assertPermission(context, 'crypto');
        value = crypto.base64Decode(
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      default:
        throw new Error(`沙箱不支持宿主操作：${operation}`);
    }
    return JSON.stringify(value === undefined ? null : value);
  };
};
