import type { MagnetMetadataEngine, MagnetMetadataSettings } from './magnetMetadataTypes';
import { DEFAULT_MAGNET_METADATA_SETTINGS } from './magnetMetadataTypes';

/** 元数据运行时提供者 */
export interface MagnetMetadataProviders {
  /** 获取引擎客户端 */
  getEngine: () => MagnetMetadataEngine | undefined;
  /** 读取磁力元数据设置 */
  getSettings?: () => MagnetMetadataSettings;
}

/** 引擎提供者 */
let engineProvider: (() => MagnetMetadataEngine | undefined) | null = null;

/** 设置提供者 */
let settingsProvider: (() => MagnetMetadataSettings) | null = null;

/**
 * 注册元数据运行时提供者
 * 由主进程处理器在调用时注入，避免存储模块直接依赖应用单例
 * @param providers 提供者集合
 */
export const setMagnetMetadataProviders = (
  providers: MagnetMetadataProviders,
): void => {
  engineProvider = providers.getEngine;
  settingsProvider = providers.getSettings ?? null;
};

/**
 * 获取引擎客户端
 * @returns 引擎客户端或空
 */
export const getMagnetMetadataEngine = ():
  | MagnetMetadataEngine
  | undefined => engineProvider?.() ?? undefined;

/**
 * 读取磁力元数据设置
 * @returns 设置快照
 */
export const getMagnetMetadataSettings = (): MagnetMetadataSettings =>
  settingsProvider?.() ?? { ...DEFAULT_MAGNET_METADATA_SETTINGS };

/**
 * 清空提供者
 * 仅用于测试与运行时重置
 */
export const clearMagnetMetadataProviders = (): void => {
  engineProvider = null;
  settingsProvider = null;
};
