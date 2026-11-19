/**
 * Tiny 下载清单校验：复用缓存清单规则并强制每个文件携带 SHA-256。
 */

import { validateTinyModelManifest } from './tinyModelCacheManifestCore';
import type {
  TinyModelManifest,
  TinyModelManifestExpectation,
} from './tinyModelCacheTypes';

/** 下载清单校验状态 */
export type TinyModelDownloadManifestStatus = 'ok' | 'invalid-manifest' | 'oversize';

/** 下载清单校验结果 */
export interface TinyModelDownloadManifestValidation {
  /** 校验状态 */
  status: TinyModelDownloadManifestStatus;
  /** 校验后的清单 */
  manifest: TinyModelManifest | null;
  /** 原因说明 */
  reason: string | null;
}

/**
 * 校验下载清单：路径安全、重复名、数量与大小上限由缓存清单规则负责，此处追加摘要要求。
 * @param raw 原始清单
 * @param expectation 期望字段与上限
 * @returns 校验结果
 */
export function validateTinyModelDownloadManifest(
  raw: unknown,
  expectation: TinyModelManifestExpectation,
): TinyModelDownloadManifestValidation {
  /** 基础清单校验结果 */
  const base = validateTinyModelManifest(raw, expectation);
  if (base.status === 'oversize') {
    return { status: 'oversize', manifest: null, reason: base.reason };
  }
  if (base.status !== 'ok' || !base.manifest) {
    return { status: 'invalid-manifest', manifest: null, reason: base.reason ?? '清单非法' };
  }
  // info 下载必须先有摘要才能逐文件校验，缺失即拒绝
  for (const file of base.manifest.files) {
    if (!file.sha256) {
      return { status: 'invalid-manifest', manifest: null, reason: `文件缺少 SHA-256: ${file.name}` };
    }
  }
  return { status: 'ok', manifest: base.manifest, reason: null };
}
