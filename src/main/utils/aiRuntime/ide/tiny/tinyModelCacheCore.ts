/**
 * Tiny 本地模型缓存门面：真实缓存路径、清单校验、版本目录、大小限制与安全删除。
 * 不执行网络下载；缺失或需要重建时明确返回 needsDownload 状态。
 */

export {
  DEFAULT_TINY_MODEL_MAX_BYTES,
  HARD_TINY_MODEL_MAX_BYTES,
  TINY_MODEL_CACHE_ENV,
  TINY_MODEL_MANIFEST_FILE,
  TINY_MODEL_MANIFEST_VERSION,
  TinyModelCacheError,
} from './tinyModelCacheTypes';
export type {
  TinyModelCacheErrorCode,
  TinyModelCacheInspection,
  TinyModelCacheRootOptions,
  TinyModelCacheStatus,
  TinyModelDeleteReason,
  TinyModelDeleteResult,
  TinyModelFileEntry,
  TinyModelInspectOptions,
  TinyModelManifest,
  TinyModelManifestExpectation,
  TinyModelManifestValidation,
  TinyModelVersionOptions,
} from './tinyModelCacheTypes';
export { resolveTinyModelCacheRoot, resolveTinyModelVersionDir } from './tinyModelCachePathCore';
export { validateTinyModelManifest } from './tinyModelCacheManifestCore';
export { deleteTinyModelVersion, inspectTinyModelCache } from './tinyModelCacheInspectCore';
export { downloadTinyModel, TinyModelDownloadError } from './tinyModelDownloadCore';
export type {
  TinyModelDownloadErrorCode,
  TinyModelDownloadOptions,
  TinyModelDownloadProgress,
  TinyModelDownloadResult,
} from './tinyModelDownloadCore';
