import path from 'node:path';
import {
  createFsStorage,
  type PluginFsStorage,
} from './fsStorage/fsStorage';
import {
  createSecretStore,
  type PluginSecretStore,
} from './secretStore/secretStore';

/** 解析插件数据总目录 */
export const resolvePluginDataRoot = (baseDir: string): string =>
  path.join(baseDir, 'data');

/** 解析单个插件数据目录 */
export const resolvePluginDir = (baseDir: string, pluginId: string): string =>
  path.join(resolvePluginDataRoot(baseDir), pluginId);

/** 解析插件文件存储目录 */
export const resolvePluginFsRoot = (baseDir: string, pluginId: string): string =>
  path.join(resolvePluginDir(baseDir, pluginId), 'fs');

/** 解析插件密钥存储目录 */
export const resolvePluginSecretRoot = (
  baseDir: string,
  pluginId: string,
): string => path.join(resolvePluginDir(baseDir, pluginId), 'secrets');

/**
 * 创建插件文件存储
 * @param baseDir 外部插件根目录
 * @param pluginId 插件标识
 * @returns 文件存储
 */
export const createPluginFsStorage = (
  baseDir: string,
  pluginId: string,
): PluginFsStorage =>
  createFsStorage({ root: resolvePluginFsRoot(baseDir, pluginId) });

/**
 * 创建插件密钥存储
 * @param baseDir 外部插件根目录
 * @param pluginId 插件标识
 * @returns 密钥存储
 */
export const createPluginSecretStore = (
  baseDir: string,
  pluginId: string,
): PluginSecretStore =>
  createSecretStore({ root: resolvePluginSecretRoot(baseDir, pluginId) });
