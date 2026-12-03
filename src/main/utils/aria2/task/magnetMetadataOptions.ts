import path from 'node:path';
import type ConfigManager from '../core/ConfigManager';
import type { TorrentFileEntry } from '../utils/torrent';
import {
  DEFAULT_MAGNET_METADATA_SETTINGS,
  type MagnetMetadataSettings,
} from './magnetMetadataTypes';
import { normalizeSelection } from './btInfoHash';

/** 元数据内部选项键 */
const METADATA_OPTION_KEYS = [
  'dir',
  'out',
  'gid',
  'select-file',
  'bt-metadata-only',
  'bt-save-metadata',
  'bt-load-saved-metadata',
  'follow-torrent',
  'max-file-not-found',
  'index-out',
  'indexOut',
];

/**
 * 读取磁力元数据设置
 * @param configManager 配置管理器
 * @returns 设置快照
 */
export const readMagnetMetadataSettings = (
  configManager: ConfigManager | undefined,
): MagnetMetadataSettings => {
  if (!configManager) {
    return { ...DEFAULT_MAGNET_METADATA_SETTINGS };
  }
  /**
   * 读取布尔配置
   * @param key 配置键
   * @param fallback 默认值
   * @returns 布尔值
   */
  const readBoolean = (key: string, fallback: boolean): boolean => {
    const value = configManager.getUserConfig<boolean>(key, fallback);
    return typeof value === 'boolean' ? value : fallback;
  };
  const enabled = readBoolean(
    'magnet-metadata-selection',
    DEFAULT_MAGNET_METADATA_SETTINGS.enabled,
  );
  const autoDownload = readBoolean(
    'magnet-metadata-auto-download',
    DEFAULT_MAGNET_METADATA_SETTINGS.autoDownload,
  );
  const timeoutValue = Number(
    configManager.getUserConfig<number>(
      'magnet-metadata-timeout-seconds',
      DEFAULT_MAGNET_METADATA_SETTINGS.timeoutSeconds,
    ),
  );
  const timeoutSeconds =
    Number.isFinite(timeoutValue) && timeoutValue > 0
      ? Math.min(Math.max(Math.round(timeoutValue), 5), 600)
      : DEFAULT_MAGNET_METADATA_SETTINGS.timeoutSeconds;
  return { enabled, autoDownload, timeoutSeconds };
};

/**
 * 构建元数据获取选项
 * @param options 用户原始选项
 * @param metadataDir 元数据临时目录
 * @returns 引擎选项
 */
export const buildMetadataAddOptions = (
  options: Record<string, unknown> | undefined,
  metadataDir: string,
): Record<string, unknown> => {
  const next: Record<string, unknown> = { ...(options ?? {}) };
  for (const key of METADATA_OPTION_KEYS) {
    delete next[key];
  }
  next.dir = metadataDir;
  next['bt-metadata-only'] = 'true';
  next['bt-save-metadata'] = 'true';
  next['follow-torrent'] = 'false';
  next['max-file-not-found'] = '0';
  return next;
};

/**
 * 构建最终下载选项
 * @param options 用户原始选项
 * @param targetDir 最终保存目录
 * @param selectedFiles 已选文件序号
 * @returns 引擎选项
 */
export const buildFinalAddOptions = (
  options: Record<string, unknown> | undefined,
  targetDir: string,
  selectedFiles: readonly number[],
): Record<string, unknown> => {
  const next: Record<string, unknown> = { ...(options ?? {}) };
  for (const key of METADATA_OPTION_KEYS) {
    delete next[key];
  }
  next.dir = targetDir;
  if (selectedFiles.length > 0) {
    next['select-file'] = selectedFiles.join(',');
  }
  return next;
};

/**
 * 规范化并校验用户选择
 * @param files 种子文件列表
 * @param selectedFiles 用户选择
 * @returns 合法的文件序号
 */
export const resolveSelectedFiles = (
  files: readonly TorrentFileEntry[],
  selectedFiles: readonly number[],
): number[] => {
  const available = new Set(files.map((file) => file.index));
  const selected = normalizeSelection(selectedFiles).filter((index) =>
    available.has(index),
  );
  if (selected.length === 0) {
    throw new Error('请至少选择一个文件');
  }
  return selected;
};

/**
 * 生成唯一副本目录
 * @param baseDir 基础目录
 * @param name 任务名称
 * @param exists 冲突判断
 * @returns 可用目录
 */
export const pickCopyDirectory = async (
  baseDir: string,
  name: string,
  exists: (directory: string) => Promise<boolean>,
): Promise<string> => {
  for (let index = 1; index <= 50; index += 1) {
    const candidate = path.join(baseDir, `${name || 'torrent'} (copy ${index})`);
    if (!(await exists(candidate))) {
      return candidate;
    }
  }
  throw new Error('无法为种子任务生成可用的副本目录');
};
