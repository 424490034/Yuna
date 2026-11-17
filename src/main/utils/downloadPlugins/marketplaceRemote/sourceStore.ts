import fsp from 'node:fs/promises';
import path from 'node:path';
import { resolveExternalPluginBaseDir } from '../external/recordStore';
import {
  isHttpsUrl,
  isMarketplaceChannel,
  parseMarketplaceSource,
} from './schema';
import type { MarketplaceSource } from './types';

/** 市场源文件名 */
export const MARKETPLACE_SOURCE_FILENAME = 'marketplace-source.json';

/** 解析市场源文件路径 */
export const resolveMarketplaceSourcePath = (
  baseDir: string = resolveExternalPluginBaseDir(),
): string => path.join(baseDir, MARKETPLACE_SOURCE_FILENAME);

/**
 * 读取市场源配置
 * @param baseDir 插件数据根目录
 * @returns 市场源配置，未配置时返回 null
 */
export const readMarketplaceSource = async (
  baseDir?: string,
): Promise<MarketplaceSource | null> => {
  const envUrl = process.env.YUNA_PLUGIN_MARKET_URL?.trim();
  if (envUrl) {
    return {
      url: envUrl,
      channel: isMarketplaceChannel(process.env.YUNA_PLUGIN_MARKET_CHANNEL)
        ? process.env.YUNA_PLUGIN_MARKET_CHANNEL
        : 'stable',
    };
  }
  try {
    const raw = await fsp.readFile(
      resolveMarketplaceSourcePath(baseDir),
      'utf8',
    );
    return parseMarketplaceSource(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
};

/**
 * 原子写入市场源配置
 * @param source 市场源配置
 * @param baseDir 插件数据根目录
 * @returns 实际写入的市场源
 */
export const writeMarketplaceSource = async (
  source: MarketplaceSource,
  baseDir?: string,
): Promise<MarketplaceSource> => {
  const url = source.url.trim();
  if (!isHttpsUrl(url)) {
    throw new Error('市场源地址必须使用 HTTPS');
  }
  const next: MarketplaceSource = {
    url,
    channel: isMarketplaceChannel(source.channel) ? source.channel : 'stable',
  };
  const filePath = resolveMarketplaceSourcePath(baseDir);
  await fsp.mkdir(path.dirname(filePath), { recursive: true });
  const temporaryPath = `${filePath}.tmp`;
  await fsp.writeFile(temporaryPath, JSON.stringify(next), 'utf8');
  await fsp.rename(temporaryPath, filePath);
  return next;
};

/**
 * 清除市场源配置
 * @param baseDir 插件数据根目录
 */
export const clearMarketplaceSource = async (
  baseDir?: string,
): Promise<void> => {
  await fsp.rm(resolveMarketplaceSourcePath(baseDir), { force: true });
};
