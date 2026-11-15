import type { PluginFsStorage } from '../fsStorage/fsStorage';
import type { PluginSecretStore } from '../secretStore/secretStore';
import type { SandboxHostContext, SandboxHostDependencies } from './hostBridge';
import {
  MAX_KEY_LENGTH,
  MAX_VALUE_LENGTH,
  assertPermission,
  readString,
} from './hostValidation';

/** 沙箱路径长度上限 */
const MAX_FS_PATH_LENGTH = 4096;

/** 沙箱单次写入字符上限 */
const MAX_SANDBOX_FS_DATA = 1_500_000;

/** 文件与密钥存储操作 */
export const STORAGE_HOST_OPERATIONS: ReadonlySet<string> = new Set([
  'fsStorage.read',
  'fsStorage.write',
  'fsStorage.delete',
  'fsStorage.rename',
  'fsStorage.exists',
  'fsStorage.stat',
  'fsStorage.list',
  'fsStorage.mkdir',
  'fsStorage.usage',
  'secret.get',
  'secret.set',
  'secret.delete',
  'secret.list',
]);

/**
 * 读取可选编码
 * @param value 原始值
 * @returns 编码
 */
const readEncoding = (value: unknown): 'utf8' | 'base64' | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === 'utf8' || value === 'base64') {
    return value;
  }
  throw new Error('文件编码不受支持');
};

/**
 * 读取可选布尔值
 * @param value 原始值
 * @param field 字段名
 * @returns 布尔值
 */
const readOptionalBoolean = (
  value: unknown,
  field: string,
): boolean | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== 'boolean') {
    throw new Error(`字段 ${field} 必须为布尔值`);
  }
  return value;
};

/**
 * 读取文件路径
 * @param value 原始值
 * @returns 路径
 */
const readFsPath = (value: unknown): string =>
  readString(value, 'path', MAX_FS_PATH_LENGTH);

/**
 * 读取可省略的文件路径
 * @param value 原始值
 * @returns 路径
 */
const readOptionalFsPath = (value: unknown): string =>
  value === undefined ? '' : readFsPath(value);

/**
 * 读取插件文件存储
 * @param dependencies 宿主依赖
 * @returns 文件存储
 */
const requireFsStorage = (
  dependencies: SandboxHostDependencies,
): PluginFsStorage => {
  if (!dependencies.fsStorage) {
    throw new Error('宿主未提供插件文件存储');
  }
  return dependencies.fsStorage;
};

/**
 * 读取插件密钥存储
 * @param dependencies 宿主依赖
 * @returns 密钥存储
 */
const requireSecretStore = (
  dependencies: SandboxHostDependencies,
): PluginSecretStore => {
  if (!dependencies.secret) {
    throw new Error('宿主未提供插件密钥存储');
  }
  return dependencies.secret;
};

/**
 * 执行文件与密钥存储操作
 * @param operation 操作名称
 * @param payload 载荷
 * @param context 宿主上下文
 * @returns 操作结果
 */
export const callStorageHost = async (
  operation: string,
  payload: Record<string, unknown>,
  context: SandboxHostContext,
): Promise<unknown> => {
  const { dependencies } = context;
  switch (operation) {
    case 'fsStorage.read':
      assertPermission(context, 'fs.storage.read');
      return requireFsStorage(dependencies).read(readFsPath(payload.path), {
        encoding: readEncoding(payload.encoding),
      });
    case 'fsStorage.exists':
      assertPermission(context, 'fs.storage.read');
      return requireFsStorage(dependencies).exists(readFsPath(payload.path));
    case 'fsStorage.stat':
      assertPermission(context, 'fs.storage.read');
      return requireFsStorage(dependencies).stat(readFsPath(payload.path));
    case 'fsStorage.list':
      assertPermission(context, 'fs.storage.read');
      return requireFsStorage(dependencies).list(
        readOptionalFsPath(payload.path),
      );
    case 'fsStorage.usage':
      assertPermission(context, 'fs.storage.read');
      return requireFsStorage(dependencies).usage();
    case 'fsStorage.write':
      assertPermission(context, 'fs.storage.write');
      return requireFsStorage(dependencies).write(
        readFsPath(payload.path),
        readString(payload.data, 'data', MAX_SANDBOX_FS_DATA),
        {
          overwrite: readOptionalBoolean(payload.overwrite, 'overwrite'),
          encoding: readEncoding(payload.encoding),
        },
      );
    case 'fsStorage.delete':
      assertPermission(context, 'fs.storage.write');
      return requireFsStorage(dependencies).delete(readFsPath(payload.path));
    case 'fsStorage.rename':
      assertPermission(context, 'fs.storage.write');
      return requireFsStorage(dependencies).rename(
        readFsPath(payload.from),
        readFsPath(payload.to),
      );
    case 'fsStorage.mkdir':
      assertPermission(context, 'fs.storage.write');
      return requireFsStorage(dependencies).mkdir(readFsPath(payload.path));
    case 'secret.get':
      assertPermission(context, 'secret.read');
      return requireSecretStore(dependencies).get(
        readString(payload.key, 'key', MAX_KEY_LENGTH),
      );
    case 'secret.list':
      assertPermission(context, 'secret.read');
      return requireSecretStore(dependencies).list();
    case 'secret.set':
      assertPermission(context, 'secret.write');
      return requireSecretStore(dependencies).set(
        readString(payload.key, 'key', MAX_KEY_LENGTH),
        readString(payload.value, 'value', MAX_VALUE_LENGTH),
      );
    case 'secret.delete':
      assertPermission(context, 'secret.write');
      return requireSecretStore(dependencies).delete(
        readString(payload.key, 'key', MAX_KEY_LENGTH),
      );
    default:
      throw new Error(`沙箱不支持存储操作：${operation}`);
  }
};
