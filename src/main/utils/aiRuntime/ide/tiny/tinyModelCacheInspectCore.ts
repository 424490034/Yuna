/**
 * Tiny 缓存检查与删除核心：缺失/损坏/超限判定与安全删除。
 */

import fs from 'node:fs';
import path from 'node:path';

import { clampMaxBytes, validateTinyModelManifest } from './tinyModelCacheManifestCore';
import { isRealPathInside, resolveInsideRoot, resolveTinyModelVersionDir } from './tinyModelCachePathCore';
import {
  MAX_MANIFEST_BYTES,
  TINY_MODEL_MANIFEST_FILE,
  type TinyModelCacheInspection,
  type TinyModelDeleteResult,
  type TinyModelInspectOptions,
  type TinyModelVersionOptions,
} from './tinyModelCacheTypes';

/**
 * 检查本地模型缓存状态。
 * @param options 检查选项
 * @returns 缓存检查结果
 */
export function inspectTinyModelCache(options: TinyModelInspectOptions): TinyModelCacheInspection {
  /** 模型大小上限 */
  const maxBytes = clampMaxBytes(options.maxBytes);
  /** 基础结果 */
  const base = { modelKey: options.modelKey, version: options.version, manifest: null, totalBytes: 0 };
  /** 版本目录 */
  let versionDir = '';
  try {
    versionDir = resolveTinyModelVersionDir(options);
  } catch (error) {
    /** 路径错误说明 */
    const reason = error instanceof Error ? error.message : String(error);
    return { ...base, status: 'unavailable', ready: false, needsDownload: false, versionDir, reason };
  }
  if (!fs.existsSync(versionDir) || !fs.statSync(versionDir).isDirectory()) {
    return { ...base, status: 'missing', ready: false, needsDownload: true, versionDir, reason: '模型未下载' };
  }
  if (!isRealPathInside(options.cacheRoot, versionDir)) {
    return {
      ...base,
      status: 'unavailable',
      ready: false,
      needsDownload: false,
      versionDir,
      reason: '版本目录逃逸缓存根',
    };
  }
  /** 清单路径 */
  const manifestPath = path.join(versionDir, TINY_MODEL_MANIFEST_FILE);
  if (!fs.existsSync(manifestPath) || !fs.statSync(manifestPath).isFile()) {
    return { ...base, status: 'corrupt', ready: false, needsDownload: true, versionDir, reason: '清单缺失' };
  }
  try {
    // info 超大清单按损坏处理
    if (fs.statSync(manifestPath).size > MAX_MANIFEST_BYTES) {
      return { ...base, status: 'corrupt', ready: false, needsDownload: true, versionDir, reason: '清单过大' };
    }
    /** 解析后的清单 */
    const parsed: unknown = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
    /** 清单校验结果 */
    const validation = validateTinyModelManifest(parsed, {
      modelKey: options.modelKey,
      version: options.version,
      maxBytes,
    });
    if (validation.status !== 'ok' || !validation.manifest) {
      /** 校验未通过时的缓存状态（ok 但缺清单按损坏处理） */
      const status = validation.status === 'ok' ? 'corrupt' : validation.status;
      return {
        ...base,
        status,
        ready: false,
        needsDownload: status === 'corrupt',
        versionDir,
        manifest: validation.manifest,
        reason: validation.reason,
      };
    }
    // info 逐项核对模型文件存在性与实际大小
    for (const entry of validation.manifest.files) {
      /** 模型文件绝对路径 */
      const filePath = resolveInsideRoot(versionDir, entry.name);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile() || fs.statSync(filePath).size !== entry.bytes) {
        return {
          ...base,
          status: 'corrupt',
          ready: false,
          needsDownload: true,
          versionDir,
          reason: '模型文件缺失或大小不符',
        };
      }
    }
    return {
      ...base,
      status: 'ready',
      ready: true,
      needsDownload: false,
      versionDir,
      manifest: validation.manifest,
      totalBytes: validation.manifest.totalBytes,
      reason: null,
    };
  } catch (error) {
    /** 读取错误说明 */
    const reason = error instanceof Error ? error.message : String(error);
    return { ...base, status: 'corrupt', ready: false, needsDownload: true, versionDir, reason };
  }
}

/**
 * 安全删除指定模型版本目录。
 * @param options 版本目录选项
 * @returns 删除结果
 */
export function deleteTinyModelVersion(options: TinyModelVersionOptions): TinyModelDeleteResult {
  /** 版本目录 */
  let versionDir = '';
  try {
    versionDir = resolveTinyModelVersionDir(options);
  } catch {
    return { ok: false, deleted: false, versionDir, reason: 'invalid-path' };
  }
  if (!fs.existsSync(versionDir)) {
    return { ok: true, deleted: false, versionDir, reason: 'missing' };
  }
  if (!isRealPathInside(options.cacheRoot, versionDir)) {
    return { ok: false, deleted: false, versionDir, reason: 'invalid-path' };
  }
  try {
    fs.rmSync(versionDir, { recursive: true, force: true });
    return { ok: true, deleted: true, versionDir, reason: null };
  } catch {
    return { ok: false, deleted: false, versionDir, reason: 'delete-failed' };
  }
}
