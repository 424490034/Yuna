import crypto from 'crypto';
import { StoreStorageKey } from '../../../../consts';
import { DLNARemoteConfig, DLNARemoteConnectionConfig } from '../../types';
import { ListModel } from '../listModel';

/** 连接码长度 */
const CONNECTION_CODE_LENGTH = 6;

/** 连接码格式 */
const CONNECTION_CODE_PATTERN = /^\d{6}$/;

/** 生成 6 位连接码 */
const createConnectionCode = () => crypto.randomInt(0, 1000000).toString().padStart(CONNECTION_CODE_LENGTH, '0');

/** 校验连接码格式 */
export const isValidDLNARemoteConnectionCode = (connectionCode?: string) => CONNECTION_CODE_PATTERN.test(connectionCode?.trim() ?? '');

/** 标准化连接码 */
export const normalizeDLNARemoteConnectionCode = (connectionCode?: string) => connectionCode?.trim() ?? '';

/** DLNA 手机遥控器连接码配置存储 */
class DLNARemoteConnectionCodeStoreClass extends ListModel {
  /** 存储键 */
  modelKey = StoreStorageKey.DLNARemoteConnectionCodeStore;

  /** 查询连接码配置 */
  public query(): DLNARemoteConnectionConfig {
    const config = this.getStore<DLNARemoteConnectionConfig | undefined>(this.modelKey);

    if (!config || !isValidDLNARemoteConnectionCode(config.connectionCode)) {
      const now = +new Date();
      const nextConfig: DLNARemoteConnectionConfig = {
        connectionCode: createConnectionCode(),
        authVersion: now,
        createTime: now,
        updateTime: now,
        allowSystemOpen: false,
      };
      this.updateStore(nextConfig);
      return nextConfig;
    }

    return { ...config, allowSystemOpen: config.allowSystemOpen ?? false };
  }

  /** 更新远程配置 */
  public updateConfig(config: Partial<DLNARemoteConfig>): DLNARemoteConnectionConfig {
    const current = this.query();
    const now = +new Date();
    const nextConfig: DLNARemoteConnectionConfig = {
      ...current,
      ...config,
      updateTime: now,
    };

    this.updateStore(nextConfig);
    return nextConfig;
  }

  /** 更新连接码配置 */
  public update(connectionCode: string): DLNARemoteConnectionConfig {
    const normalizedCode = normalizeDLNARemoteConnectionCode(connectionCode);
    if (!isValidDLNARemoteConnectionCode(normalizedCode)) {
      throw new Error('CONNECTION_CODE_INVALID');
    }

    const current = this.query();
    const now = +new Date();
    const nextConfig: DLNARemoteConnectionConfig = {
      ...current,
      connectionCode: normalizedCode,
      authVersion: now,
      createTime: current.createTime ?? now,
      updateTime: now,
    };

    this.updateStore(nextConfig);
    return nextConfig;
  }

  /** 随机生成并保存连接码 */
  public regenerate(): DLNARemoteConnectionConfig {
    return this.update(createConnectionCode());
  }

  /** 写入存储 */
  private updateStore(config: DLNARemoteConnectionConfig) {
    this.setStore<DLNARemoteConnectionConfig>(this.modelKey, config);
  }
}

/** DLNA 手机遥控器连接码配置存储实例 */
export const DLNARemoteConnectionCodeStore = new DLNARemoteConnectionCodeStoreClass();
