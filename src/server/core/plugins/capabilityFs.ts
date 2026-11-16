import {
  MAX_KEY_LENGTH,
  MAX_VALUE_LENGTH,
  readString,
} from '../../../main/utils/downloadPlugins/sandbox/hostValidation';
import {
  requirePermission,
  type PluginCapabilityContext,
} from './capabilityContext';

/** 文件路径长度上限 */
const MAX_PATH_LENGTH = 4096;

/** 单次文件写入字符上限 */
const MAX_FS_DATA = 1_500_000;

/** 读取可选布尔值 */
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

/** 读取可选编码 */
const readEncoding = (value: unknown): 'utf8' | 'base64' | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (value === 'utf8' || value === 'base64') {
    return value;
  }
  throw new Error('文件编码不受支持');
};

/** 读取可省略路径 */
const readOptionalPath = (value: unknown): string =>
  value === undefined ? '' : readString(value, 'path', MAX_PATH_LENGTH);

/** 执行文件存储操作 */
export const callFsStorage = async (
  operation: string,
  payload: Record<string, unknown>,
  context: PluginCapabilityContext,
): Promise<unknown> => {
  const storage = context.fsStorage;
  if (!storage) {
    throw new Error('插件文件存储不可用');
  }
  if (operation === 'fsStorage.read') {
    requirePermission(context, 'fs.storage.read');
    return storage.read(readString(payload.path, 'path', MAX_PATH_LENGTH), {
      encoding: readEncoding(payload.encoding),
    });
  }
  if (operation === 'fsStorage.exists') {
    requirePermission(context, 'fs.storage.read');
    return storage.exists(readString(payload.path, 'path', MAX_PATH_LENGTH));
  }
  if (operation === 'fsStorage.stat') {
    requirePermission(context, 'fs.storage.read');
    return storage.stat(readString(payload.path, 'path', MAX_PATH_LENGTH));
  }
  if (operation === 'fsStorage.list') {
    requirePermission(context, 'fs.storage.read');
    return storage.list(readOptionalPath(payload.path));
  }
  if (operation === 'fsStorage.usage') {
    requirePermission(context, 'fs.storage.read');
    return storage.usage();
  }
  if (operation === 'fsStorage.write') {
    requirePermission(context, 'fs.storage.write');
    return storage.write(
      readString(payload.path, 'path', MAX_PATH_LENGTH),
      readString(payload.data, 'data', MAX_FS_DATA),
      {
        overwrite: readOptionalBoolean(payload.overwrite, 'overwrite'),
        encoding: readEncoding(payload.encoding),
      },
    );
  }
  if (operation === 'fsStorage.delete') {
    requirePermission(context, 'fs.storage.write');
    return storage.delete(readString(payload.path, 'path', MAX_PATH_LENGTH));
  }
  if (operation === 'fsStorage.rename') {
    requirePermission(context, 'fs.storage.write');
    return storage.rename(
      readString(payload.from, 'from', MAX_PATH_LENGTH),
      readString(payload.to, 'to', MAX_PATH_LENGTH),
    );
  }
  if (operation === 'fsStorage.mkdir') {
    requirePermission(context, 'fs.storage.write');
    return storage.mkdir(readString(payload.path, 'path', MAX_PATH_LENGTH));
  }
  throw new Error(`沙箱不支持文件存储操作：${operation}`);
};

/** 执行密钥存储操作 */
export const callSecretStore = async (
  operation: string,
  payload: Record<string, unknown>,
  context: PluginCapabilityContext,
): Promise<unknown> => {
  const store = context.secret;
  if (!store) {
    throw new Error('插件密钥存储不可用');
  }
  if (operation === 'secret.get') {
    requirePermission(context, 'secret.read');
    return store.get(readString(payload.key, 'key', MAX_KEY_LENGTH));
  }
  if (operation === 'secret.list') {
    requirePermission(context, 'secret.read');
    return store.list();
  }
  if (operation === 'secret.set') {
    requirePermission(context, 'secret.write');
    return store.set(
      readString(payload.key, 'key', MAX_KEY_LENGTH),
      readString(payload.value, 'value', MAX_VALUE_LENGTH),
    );
  }
  if (operation === 'secret.delete') {
    requirePermission(context, 'secret.write');
    return store.delete(readString(payload.key, 'key', MAX_KEY_LENGTH));
  }
  throw new Error(`沙箱不支持密钥操作：${operation}`);
};
