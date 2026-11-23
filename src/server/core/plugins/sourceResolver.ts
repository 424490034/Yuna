import fsp from 'node:fs/promises';
import path from 'node:path';
import type { PluginLifecycleContext } from './lifecycleContext';
import { downloadPluginSourceUrl } from './sourceUrl';
import { downloadRegistryPluginPackage } from './sourceRegistry';
import {
  MAX_PLUGIN_SOURCE_BYTES,
  MAX_PLUGIN_SOURCE_REDIRECTS,
} from './sourceUrlGuard';
import {
  validatePluginUploadName,
  writeUploadedPluginPackage,
} from './sourceUpload';
import type { PluginInstallSource } from './typesSource';

/** 已解析的安装来源 */
export interface ResolvedPluginSource {
  /** 本地包路径 */
  sourcePath: string;
  /** 来源展示标签 */
  sourceLabel: string;
  /** 期望插件身份 */
  expectedIdentity?: {
    /** 插件标识 */
    id: string;
    /** 插件版本 */
    version?: string;
  };
  /** 清理临时文件 */
  cleanup: () => Promise<void>;
}

/** 空清理函数 */
const noopCleanup = async (): Promise<void> => undefined;

/**
 * 创建临时文件清理函数
 * @param filePath 临时文件
 * @returns 清理函数
 */
const createCleanup = (filePath: string) => async (): Promise<void> => {
  await fsp.rm(filePath, { force: true }).catch(() => undefined);
};

/**
 * 解析插件安装来源为本地包路径
 * 远程与上传来源会写入插件暂存目录，调用方负责执行清理。
 * @param context 生命周期上下文
 * @param source 来源描述
 * @returns 已解析来源
 */
export const resolvePluginSource = async (
  context: PluginLifecycleContext,
  source: PluginInstallSource,
): Promise<ResolvedPluginSource> => {
  const downloadRoot = path.join(context.paths.stagingRoot, 'downloads');
  if (source.type === 'path') {
    return {
      sourcePath: source.sourcePath,
      sourceLabel: source.sourcePath,
      cleanup: noopCleanup,
    };
  }
  if (source.type === 'url') {
    const download = await downloadPluginSourceUrl({
      url: source.url,
      directory: downloadRoot,
      ...(context.fetchImpl ? { fetchImpl: context.fetchImpl } : {}),
      ...(context.resolveHost ? { resolveHost: context.resolveHost } : {}),
      maxBytes: context.maxSourceBytes ?? MAX_PLUGIN_SOURCE_BYTES,
      maxRedirects:
        context.maxSourceRedirects ?? MAX_PLUGIN_SOURCE_REDIRECTS,
    });
    return {
      sourcePath: download.filePath,
      sourceLabel: source.url,
      cleanup: createCleanup(download.filePath),
    };
  }
  if (source.type === 'upload') {
    const name = validatePluginUploadName(source.fileName);
    const filePath = await writeUploadedPluginPackage(
      source.content,
      name,
      downloadRoot,
      context.maxSourceBytes ?? MAX_PLUGIN_SOURCE_BYTES,
    );
    return {
      sourcePath: filePath,
      sourceLabel: `upload:${name.fileName}`,
      cleanup: createCleanup(filePath),
    };
  }
  const registry = await downloadRegistryPluginPackage(
    { id: source.id, ...(source.version ? { version: source.version } : {}) },
    {
      baseDir: context.marketplaceBaseDir ?? context.paths.baseDir,
      trustedKeys: context.trustRoot.keys,
      allowUnsignedIndex: context.allowUnsigned,
      ...(context.fetchImpl ? { fetchImpl: context.fetchImpl } : {}),
      ...(context.resolveHost ? { resolveHost: context.resolveHost } : {}),
      now: context.now,
    },
  );
  return {
    sourcePath: registry.filePath,
    sourceLabel: registry.label,
    expectedIdentity: {
      id: registry.id,
      version: registry.version,
    },
    cleanup: async () => {
      await fsp
        .rm(registry.cleanupDir, { recursive: true, force: true })
        .catch(() => undefined);
    },
  };
};
