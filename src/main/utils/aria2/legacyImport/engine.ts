import { Aria2Application } from '../Aria2Application';
import { createUnavailableCapabilities } from './activation';
import type {
  LegacyEngineCapabilities,
  LegacyImportEngine,
  LegacyImportEngineProvider,
} from './types';

/**
 * 解析引擎版本
 * @param value 版本响应
 * @returns 版本号
 */
const parseVersion = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') {
    return null;
  }
  const version = (value as { version?: unknown }).version;
  return typeof version === 'string' && version ? version : null;
};

/**
 * 解析引擎特性
 * @param value 版本响应
 * @returns 特性列表
 */
const parseFeatures = (value: unknown): string[] => {
  if (!value || typeof value !== 'object') {
    return [];
  }
  const features = (value as { enabledFeatures?: unknown }).enabledFeatures;
  return Array.isArray(features)
    ? features.filter((feature): feature is string => typeof feature === 'string')
    : [];
};

/** 默认引擎适配器 */
const createEngine = (): LegacyImportEngine => ({
  /**
   * 探测当前引擎能力
   * @returns 引擎能力
   */
  async capabilities(): Promise<LegacyEngineCapabilities> {
    const client = Aria2Application.engineClient;
    if (!client) {
      return createUnavailableCapabilities();
    }
    try {
      const versionInfo = await client.getVersion();
      const features = parseFeatures(versionInfo);
      return {
        available: true,
        supportsHttp: true,
        supportsBt: features.some(
          (feature) => feature.toLowerCase() === 'bittorrent',
        ),
        supportsCheckpoint: true,
        version: parseVersion(versionInfo),
        reason: null,
      };
    } catch {
      return createUnavailableCapabilities();
    }
  },

  /**
   * 添加 HTTP 任务
   * @param input 任务参数
   * @returns 新任务 GID
   */
  async addHttp(input): Promise<string> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    const gids = await client.addUri({
      uris: input.uris,
      options: input.options,
    });
    const gid = gids[0];
    if (!gid) {
      throw new Error('legacyImport.engineUnavailable');
    }
    return gid;
  },

  /**
   * 添加 BT 任务
   * @param input 任务参数
   * @returns 新任务 GID
   */
  async addTorrent(input): Promise<string> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    return client.addTorrent({
      torrent: input.torrentBase64,
      options: input.options,
    });
  },

  /**
   * 激活已导入任务
   * @param gid 任务 GID
   */
  async activate(gid: string): Promise<void> {
    const client = Aria2Application.engineClient;
    if (!client) {
      throw new Error('legacyImport.engineUnavailable');
    }
    await client.resumeTask({ gid });
  },
});

/** 默认引擎提供者 */
export const defaultLegacyImportEngineProvider: LegacyImportEngineProvider =
  () => createEngine();
