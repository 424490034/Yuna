/**
 * Tiny 模型下载门面：校验清单与路径、就绪跳过、暂存安装与失败清理。
 */

import fs from 'node:fs';

import { DEFAULT_DOWNLOAD_CONCURRENCY } from '../downloads/downloadTypes';
import { inspectTinyModelCache } from './tinyModelCacheInspectCore';
import { clampMaxBytes } from './tinyModelCacheManifestCore';
import { resolveTinyModelVersionDir } from './tinyModelCachePathCore';
import {
  cleanupDir,
  createStagingDir,
  downloadIntoStaging,
  publishStaging,
  verifyStagedFiles,
  writeManifestFile,
} from './tinyModelDownloadIoCore';
import { validateTinyModelDownloadManifest } from './tinyModelDownloadManifestCore';
import {
  TinyModelDownloadError,
  type TinyModelDownloadOptions,
  type TinyModelDownloadResult,
} from './tinyModelDownloadTypes';

export { TinyModelDownloadError } from './tinyModelDownloadTypes';
export type {
  TinyModelDownloadErrorCode,
  TinyModelDownloadOptions,
  TinyModelDownloadProgress,
  TinyModelDownloadResult,
} from './tinyModelDownloadTypes';

/**
 * 下载并安装 Tiny 模型到缓存目录。
 * 先写入唯一暂存目录，校验全部文件后原子替换版本目录；失败时清理暂存并保留旧版本。
 * @param options 下载选项
 * @returns 下载结果
 */
export async function downloadTinyModel(options: TinyModelDownloadOptions): Promise<TinyModelDownloadResult> {
  /** 模型总大小上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 版本目录 */
  let versionDir = '';
  try {
    versionDir = resolveTinyModelVersionDir(options);
  } catch (error) {
    /** 路径错误说明 */
    const message = error instanceof Error ? error.message : String(error);
    throw new TinyModelDownloadError('invalid-path', message);
  }
  /** 清单校验结果 */
  const validation = validateTinyModelDownloadManifest(options.manifest, {
    modelKey: options.modelKey,
    version: options.version,
    maxBytes,
  });
  if (validation.status === 'oversize') {
    throw new TinyModelDownloadError('oversize', validation.reason ?? '模型超过大小上限');
  }
  if (validation.status !== 'ok' || !validation.manifest) {
    throw new TinyModelDownloadError('invalid-manifest', validation.reason ?? '清单非法');
  }
  /** 校验后的清单 */
  const manifest = validation.manifest;
  /** 既有缓存检查结果 */
  const inspection = inspectTinyModelCache({
    cacheRoot: options.cacheRoot,
    modelKey: options.modelKey,
    version: options.version,
    maxBytes,
  });
  if (inspection.status === 'unavailable') {
    throw new TinyModelDownloadError('invalid-path', inspection.reason ?? '缓存路径不可用');
  }
  if (inspection.status === 'ready' && !options.force) {
    return {
      status: 'skipped',
      modelKey: options.modelKey,
      version: options.version,
      versionDir,
      manifest: inspection.manifest ?? manifest,
      totalBytes: inspection.totalBytes,
    };
  }
  /** 暂存目录 */
  const stagingDir = createStagingDir(versionDir);
  /** 是否已成功发布 */
  let published = false;
  try {
    fs.mkdirSync(stagingDir, { recursive: true });
    await downloadIntoStaging({
      stagingDir,
      baseUrl: options.baseUrl,
      manifest,
      concurrency: Math.max(1, Math.floor(options.concurrency ?? DEFAULT_DOWNLOAD_CONCURRENCY)),
      modelKey: options.modelKey,
      version: options.version,
      signal: options.signal,
      onProgress: options.onProgress,
    });
    if (options.signal?.aborted) {
      throw new TinyModelDownloadError('cancelled', '下载已取消');
    }
    verifyStagedFiles(stagingDir, manifest.files);
    writeManifestFile(stagingDir, manifest);
    await publishStaging({ stagingDir, versionDir });
    published = true;
  } finally {
    if (!published) {
      await cleanupDir(stagingDir);
    }
  }
  return {
    status: 'installed',
    modelKey: options.modelKey,
    version: options.version,
    versionDir,
    manifest,
    totalBytes: manifest.totalBytes,
  };
}
