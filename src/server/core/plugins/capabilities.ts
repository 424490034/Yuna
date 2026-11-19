import {
  createPluginCrypto,
  translatePluginMessage,
} from '../../../main/utils/downloadPlugins/capabilities';
import { performSandboxHttp } from '../../../main/utils/downloadPlugins/sandbox/http';
import {
  MAX_KEY_LENGTH,
  MAX_TEXT_LENGTH,
  MAX_VALUE_LENGTH,
  isRecord,
  normalizeHttpRequest,
  normalizeNotifyEvent,
  readLogLevel,
  readPayload,
  readString,
} from '../../../main/utils/downloadPlugins/sandbox/hostValidation';
import type { SandboxHostCall } from '../../../main/utils/downloadPlugins/sandbox/sandboxTypes';
import type {
  DownloadPluginDigestAlgorithm,
  DownloadPluginHttpRequest,
} from '../../../main/utils/downloadPlugins/types';
import { callFfmpeg } from './capabilityFfmpeg';
import { callFsStorage, callSecretStore } from './capabilityFs';
import {
  requirePermission,
  type PluginCapabilityContext,
} from './capabilityContext';

export type { PluginCapabilityContext } from './capabilityContext';

/** 读取摘要算法 */
const readDigestAlgorithm = (
  value: unknown,
): DownloadPluginDigestAlgorithm => {
  if (value === 'md5' || value === 'sha1' || value === 'sha256') {
    return value;
  }
  throw new Error(`不支持的摘要算法：${String(value)}`);
};

/**
 * 创建沙箱宿主调用
 * @param context 能力上下文
 * @returns 宿主调用函数
 */
export const createPluginHostCall = (
  context: PluginCapabilityContext,
): SandboxHostCall => {
  const crypto = createPluginCrypto();
  return async (operation, payloadJson) => {
    const payload = readPayload(payloadJson);
    if (operation.startsWith('fsStorage.')) {
      return JSON.stringify(
        (await callFsStorage(operation, payload, context)) ?? null,
      );
    }
    if (operation.startsWith('secret.')) {
      return JSON.stringify(
        (await callSecretStore(operation, payload, context)) ?? null,
      );
    }
    if (operation.startsWith('ffmpeg.')) {
      return JSON.stringify(
        (await callFfmpeg(operation, payload, context)) ?? null,
      );
    }
    let value: unknown;
    switch (operation) {
      case 'config':
        value = context.config;
        break;
      case 'app':
        requirePermission(context, 'app');
        value = context.appInfo;
        break;
      case 'log':
        requirePermission(context, 'log');
        context.appendLog(
          readLogLevel(payload.level),
          readString(payload.message, 'message', MAX_TEXT_LENGTH),
        );
        value = null;
        break;
      case 'i18n':
        requirePermission(context, 'i18n');
        value = translatePluginMessage(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          isRecord(payload.params)
            ? (payload.params as Record<string, string | number>)
            : undefined,
        );
        break;
      case 'storage.get':
        requirePermission(context, 'storage');
        value =
          context.getStorage()[
            readString(payload.key, 'key', MAX_KEY_LENGTH)
          ];
        break;
      case 'storage.getAll':
        requirePermission(context, 'storage');
        value = { ...context.getStorage() };
        break;
      case 'storage.set':
        requirePermission(context, 'storage');
        context.setStorageItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          readString(payload.value, 'value', MAX_VALUE_LENGTH),
        );
        value = null;
        break;
      case 'storage.delete':
        requirePermission(context, 'storage');
        context.deleteStorageItem(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        value = null;
        break;
      case 'metadata.get':
        requirePermission(context, 'metadata');
        value = context.metadata.get(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        break;
      case 'metadata.has':
        requirePermission(context, 'metadata');
        value = context.metadata.has(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        break;
      case 'metadata.getAll':
        requirePermission(context, 'metadata');
        value = Object.fromEntries(context.metadata);
        break;
      case 'metadata.set':
        requirePermission(context, 'metadata');
        if (!context.writableMetadata) {
          throw new Error('该钩子不允许写入元数据');
        }
        context.metadata.set(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
          readString(payload.value, 'value', MAX_VALUE_LENGTH),
        );
        value = null;
        break;
      case 'metadata.delete':
        requirePermission(context, 'metadata');
        if (!context.writableMetadata) {
          throw new Error('该钩子不允许写入元数据');
        }
        context.metadata.delete(
          readString(payload.key, 'key', MAX_KEY_LENGTH),
        );
        value = null;
        break;
      case 'notify':
        requirePermission(context, 'notify');
        context.notify(normalizeNotifyEvent(payload));
        value = null;
        break;
      case 'http': {
        requirePermission(context, 'http');
        const request: DownloadPluginHttpRequest = normalizeHttpRequest(payload);
        value = await performSandboxHttp(request, {
          hostPermissions: context.hostPermissions,
          enforce: true,
        });
        break;
      }
      case 'crypto.digest':
        requirePermission(context, 'crypto');
        value = crypto.digest(
          readDigestAlgorithm(payload.algorithm),
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.hmac':
        requirePermission(context, 'crypto');
        value = crypto.hmac(
          readDigestAlgorithm(payload.algorithm),
          readString(payload.key, 'key', MAX_TEXT_LENGTH),
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.randomBytes':
        requirePermission(context, 'crypto');
        value = crypto.randomBytes(
          typeof payload.length === 'number' ? payload.length : Number.NaN,
        );
        break;
      case 'crypto.base64Encode':
        requirePermission(context, 'crypto');
        value = crypto.base64Encode(
          readString(payload.data, 'data', MAX_TEXT_LENGTH),
        );
        break;
      case 'crypto.base64Decode':
        requirePermission(context, 'crypto');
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
