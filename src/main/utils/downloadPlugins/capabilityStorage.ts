import type {
  DownloadPluginFsStorageApi,
  DownloadPluginSecretApi,
} from './types';
import type { PluginFsStorage } from './fsStorage/fsStorage';
import type { PluginSecretStore } from './secretStore/secretStore';

/** 存储能力宿主 */
export interface StorageCapabilityHost {
  /** 获取插件文件存储 */
  getFsStorage?(pluginId: string): PluginFsStorage;
  /** 获取插件密钥存储 */
  getSecretStore?(pluginId: string): PluginSecretStore;
}

/**
 * 断言具备能力
 * @param permissions 生效权限
 * @param permission 能力名称
 */
const assertPermission = (
  permissions: ReadonlySet<string>,
  permission: string,
): void => {
  if (!permissions.has(permission)) {
    throw new Error(`插件未声明该能力：${permission}`);
  }
};

/**
 * 读取插件文件存储
 * @param host 能力宿主
 * @param pluginId 插件标识
 * @returns 文件存储
 */
const requireFsStorage = (
  host: StorageCapabilityHost,
  pluginId: string,
): PluginFsStorage => {
  const storage = host.getFsStorage?.(pluginId);
  if (!storage) {
    throw new Error('插件文件存储不可用');
  }
  return storage;
};

/**
 * 读取插件密钥存储
 * @param host 能力宿主
 * @param pluginId 插件标识
 * @returns 密钥存储
 */
const requireSecretStore = (
  host: StorageCapabilityHost,
  pluginId: string,
): PluginSecretStore => {
  const store = host.getSecretStore?.(pluginId);
  if (!store) {
    throw new Error('插件密钥存储不可用');
  }
  return store;
};

/**
 * 创建插件文件存储能力
 * @param pluginId 插件标识
 * @param permissions 生效权限
 * @param host 能力宿主
 * @returns 文件存储能力
 */
export const createFsStorageCapability = (
  pluginId: string,
  permissions: ReadonlySet<string>,
  host: StorageCapabilityHost,
): DownloadPluginFsStorageApi | undefined => {
  const canRead = permissions.has('fs.storage.read');
  const canWrite = permissions.has('fs.storage.write');
  if (!canRead && !canWrite) {
    return undefined;
  }
  return {
    read(path, options) {
      assertPermission(permissions, 'fs.storage.read');
      return requireFsStorage(host, pluginId).read(path, options);
    },
    exists(path) {
      assertPermission(permissions, 'fs.storage.read');
      return requireFsStorage(host, pluginId).exists(path);
    },
    stat(path) {
      assertPermission(permissions, 'fs.storage.read');
      return requireFsStorage(host, pluginId).stat(path);
    },
    list(path) {
      assertPermission(permissions, 'fs.storage.read');
      return requireFsStorage(host, pluginId).list(path);
    },
    usage() {
      assertPermission(permissions, 'fs.storage.read');
      return requireFsStorage(host, pluginId).usage();
    },
    write(path, data, options) {
      assertPermission(permissions, 'fs.storage.write');
      return requireFsStorage(host, pluginId).write(path, data, options);
    },
    delete(path) {
      assertPermission(permissions, 'fs.storage.write');
      return requireFsStorage(host, pluginId).delete(path);
    },
    rename(source, target) {
      assertPermission(permissions, 'fs.storage.write');
      return requireFsStorage(host, pluginId).rename(source, target);
    },
    mkdir(path) {
      assertPermission(permissions, 'fs.storage.write');
      return requireFsStorage(host, pluginId).mkdir(path);
    },
  };
};

/**
 * 创建插件密钥存储能力
 * @param pluginId 插件标识
 * @param permissions 生效权限
 * @param host 能力宿主
 * @returns 密钥存储能力
 */
export const createSecretCapability = (
  pluginId: string,
  permissions: ReadonlySet<string>,
  host: StorageCapabilityHost,
): DownloadPluginSecretApi | undefined => {
  const canRead = permissions.has('secret.read');
  const canWrite = permissions.has('secret.write');
  if (!canRead && !canWrite) {
    return undefined;
  }
  return {
    get(key) {
      assertPermission(permissions, 'secret.read');
      return requireSecretStore(host, pluginId).get(key);
    },
    list() {
      assertPermission(permissions, 'secret.read');
      return requireSecretStore(host, pluginId).list();
    },
    set(key, value) {
      assertPermission(permissions, 'secret.write');
      return requireSecretStore(host, pluginId).set(key, value);
    },
    delete(key) {
      assertPermission(permissions, 'secret.write');
      return requireSecretStore(host, pluginId).delete(key);
    },
  };
};
