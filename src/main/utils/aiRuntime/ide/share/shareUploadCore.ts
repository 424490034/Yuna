/**
 * 分享包上传核心
 *
 * 口径：
 * - 先以密封格式重新解析并核对校验和，校验不通过直接失败且不触网；
 * - 默认只落本地，gist 需要显式开启与可用令牌；
 * - gist 失败（未开启、无令牌、断网、服务端拒绝）统一回退本地并给出可读告警。
 */

import { openSharePackage } from './shareSealCore';
import { SharePackageError } from './sharePackageError';
import {
  ShareGistUploadError,
  type ShareUploadDeps,
  type ShareUploadInput,
  type ShareUploadResult,
  type ShareUploadWarning,
} from './shareUploadTypes';

/** 创建失败结论 */
function failure(input: {
  code: string;
  error: string;
  warnings?: ShareUploadWarning[];
}): ShareUploadResult {
  return {
    ok: false,
    method: 'local',
    checksum: '',
    payloadBytes: 0,
    fallback: false,
    warnings: input.warnings ?? [],
    error: input.error,
    code: input.code,
  };
}

/** 写入本地并构造成功结论 */
async function uploadLocal(input: {
  deps: ShareUploadDeps;
  text: string;
  checksum: string;
  payloadBytes: number;
  warnings: ShareUploadWarning[];
  fallback: boolean;
}): Promise<ShareUploadResult> {
  try {
    const path = await input.deps.writeLocal({ checksum: input.checksum, text: input.text });
    return {
      ok: true,
      method: 'local',
      path,
      checksum: input.checksum,
      payloadBytes: input.payloadBytes,
      fallback: input.fallback,
      warnings: input.warnings,
    };
  } catch {
    const warnings = [
      ...input.warnings,
      { code: 'LOCAL_WRITE_FAILED' as const, message: '本地分享包写入失败' },
    ];
    return {
      ok: false,
      method: 'local',
      checksum: input.checksum,
      payloadBytes: input.payloadBytes,
      fallback: input.fallback,
      warnings,
      error: '本地分享包写入失败',
      code: 'LOCAL_WRITE_FAILED',
    };
  }
}

/** 尝试 gist 上传，失败返回 null 并写入告警 */
async function tryGist(input: {
  deps: ShareUploadDeps;
  text: string;
  checksum: string;
  payloadBytes: number;
  warnings: ShareUploadWarning[];
}): Promise<ShareUploadResult | null> {
  let token: string | undefined;
  try {
    token = await input.deps.readGistToken();
  } catch {
    token = undefined;
  }
  if (!token) {
    input.warnings.push({ code: 'GIST_TOKEN_MISSING', message: '未配置可用 gist 令牌，已回退本地' });
    return null;
  }
  try {
    const url = await input.deps.uploadGist({ token, checksum: input.checksum, text: input.text });
    return {
      ok: true,
      method: 'gist',
      url,
      checksum: input.checksum,
      payloadBytes: input.payloadBytes,
      fallback: false,
      warnings: input.warnings,
    };
  } catch (error) {
    if (error instanceof ShareGistUploadError && error.kind === 'network') {
      input.warnings.push({ code: 'GIST_NETWORK_FAILED', message: `gist 网络不可用：${error.message}` });
    } else {
      const detail = error instanceof Error ? error.message : '未知错误';
      input.warnings.push({ code: 'GIST_UPLOAD_REJECTED', message: `gist 上传失败：${detail}` });
    }
    return null;
  }
}

/**
 * 上传分享密封包
 *
 * @param input 上传入参
 * @param deps 上传依赖
 * @returns 上传结论
 */
export async function uploadSharePackage(
  input: ShareUploadInput,
  deps: ShareUploadDeps,
): Promise<ShareUploadResult> {
  let opened;
  try {
    opened = openSharePackage(input.packageText, {
      maxPayloadBytes: input.maxPayloadBytes,
      passphrase: input.passphrase,
    });
  } catch (error) {
    if (error instanceof SharePackageError) {
      return failure({ code: error.code, error: error.message });
    }
    return failure({ code: 'EMPTY_PACKAGE', error: '分享包无法解析' });
  }
  if (input.expectedChecksum && input.expectedChecksum !== opened.checksum) {
    return failure({ code: 'CHECKSUM_MISMATCH', error: '分享包校验和不匹配，已拒绝上传' });
  }
  const warnings: ShareUploadWarning[] = [];
  const method = input.method ?? 'local';
  if (method === 'gist') {
    if (input.gistEnabled !== true) {
      warnings.push({ code: 'GIST_NOT_ENABLED', message: 'gist 未显式开启，已回退本地' });
    } else {
      const result = await tryGist({
        deps,
        text: input.packageText,
        checksum: opened.checksum,
        payloadBytes: opened.payloadBytes,
        warnings,
      });
      if (result) {
        return result;
      }
    }
  }
  return uploadLocal({
    deps,
    text: input.packageText,
    checksum: opened.checksum,
    payloadBytes: opened.payloadBytes,
    warnings,
    fallback: method === 'gist',
  });
}
