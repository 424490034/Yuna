import { randomUUID } from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { downloadRemotePackage } from '../../../main/utils/downloadPlugins/marketplaceRemote/fetcher';
import { MarketplaceIndexClient } from '../../../main/utils/downloadPlugins/marketplaceRemote/indexClient';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import { compareVersions } from './compatibility';
import { PluginError } from './errors';
import {
  PLUGIN_SOURCE_TIMEOUT_MS,
  type PluginResolveHost,
} from './sourceUrlGuard';

/** 注册表插件标识格式 */
const REGISTRY_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/** 注册表来源请求 */
export interface RegistryPluginRequest {
  /** 插件标识 */
  id: string;
  /** 目标版本 */
  version?: string;
}

/** 注册表来源参数 */
export interface RegistryPluginOptions {
  /** 注册表配置根目录 */
  baseDir: string;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
  /** 是否允许未签名索引 */
  allowUnsignedIndex: boolean;
  /** 请求实现 */
  fetchImpl?: typeof fetch;
  /** 主机解析 */
  resolveHost?: PluginResolveHost;
  /** 时间源 */
  now?: () => number;
}

/** 校验注册表请求 */
const assertRegistryRequest = (request: RegistryPluginRequest): void => {
  if (!REGISTRY_ID_PATTERN.test(request.id)) {
    throw new PluginError(
      'PLUGIN_SOURCE_INVALID',
      400,
      'registry.id 不合法',
    );
  }
  if (
    request.version !== undefined &&
    (!request.version.trim() || request.version.length > 64)
  ) {
    throw new PluginError(
      'PLUGIN_SOURCE_INVALID',
      400,
      'registry.version 不合法',
    );
  }
};

/**
 * 从注册表下载插件包
 * 复用市场源配置与信任锚，仅按标识与版本选择包。
 * @param request 注册表请求
 * @param options 注册表参数
 * @returns 临时文件与来源标签
 */
export const downloadRegistryPluginPackage = async (
  request: RegistryPluginRequest,
  options: RegistryPluginOptions,
): Promise<{
  filePath: string;
  cleanupDir: string;
  label: string;
  id: string;
  version: string;
}> => {
  assertRegistryRequest(request);
  const client = new MarketplaceIndexClient({
    baseDir: options.baseDir,
    trustedKeys: options.trustedKeys,
    allowUnsignedIndex: options.allowUnsignedIndex,
    ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
    ...(options.now ? { now: options.now } : {}),
  });
  const state = await client.load();
  if (state.status === 'unconfigured') {
    throw new PluginError(
      'PLUGIN_REGISTRY_UNAVAILABLE',
      503,
      '注册表未配置市场源',
    );
  }
  if (!state.index) {
    throw new PluginError(
      'PLUGIN_REGISTRY_UNAVAILABLE',
      503,
      `注册表不可用：${state.error?.message ?? state.status}`,
    );
  }
  const candidates = state.index.plugins.filter(
    (candidate) =>
      candidate.id === request.id &&
      (request.version === undefined || candidate.version === request.version),
  );
  const entry = candidates.sort((left, right) =>
    compareVersions(right.version, left.version),
  )[0];
  if (!entry) {
    throw new PluginError(
      'PLUGIN_REGISTRY_ENTRY_NOT_FOUND',
      404,
      `注册表条目不存在：${request.id}`,
    );
  }
  if (entry.revoked) {
    throw new PluginError(
      'PLUGIN_REGISTRY_REVOKED',
      409,
      `注册表条目已撤销：${request.id}`,
    );
  }
  if (!entry.package) {
    throw new PluginError(
      'PLUGIN_REGISTRY_PACKAGE_MISSING',
      400,
      `注册表条目缺少可安装包：${request.id}`,
    );
  }
  const stagingDir = path.join(
    options.baseDir,
    '.staging',
    'registry',
    randomUUID(),
  );
  await fsp.mkdir(stagingDir, { recursive: true });
  try {
    const download = await downloadRemotePackage({
      entry,
      stagingDir,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
      ...(options.resolveHost ? { resolveHost: options.resolveHost } : {}),
      timeoutMs: PLUGIN_SOURCE_TIMEOUT_MS,
    });
    return {
      filePath: download.filePath,
      cleanupDir: stagingDir,
      label: `registry:${entry.id}@${entry.version}`,
      id: entry.id,
      version: entry.version,
    };
  } catch (error) {
    await fsp.rm(stagingDir, { recursive: true, force: true }).catch(() => undefined);
    if (error instanceof PluginError) {
      throw error;
    }
    throw new PluginError(
      'PLUGIN_SOURCE_DOWNLOAD_FAILED',
      502,
      `注册表插件包下载失败：${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
};
