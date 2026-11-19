/**
 * 分享包导入导出接口
 *
 * 口径：
 * - 创建默认执行类型化脱敏，可显式关闭；
 * - 读回时严格校验版本、编码、体积与校验和。
 */

import { redactShareSnapshot } from './shareRedactCore';
import { openSharePackage, sealSharePackage } from './shareSealCore';
import type {
  CreateSharePackageOptions,
  CreateSharePackageResult,
  ShareOpenOptions,
  ShareOpenResult,
  ShareRedactionCounts,
  ShareSnapshot,
} from './shareTypes';

/** 空命中统计 */
function emptyCounts(): ShareRedactionCounts {
  return { paths: 0, urls: 0, secrets: 0, hostnames: 0, usernames: 0 };
}

/**
 * 创建分享包
 *
 * @param snapshot 原始快照
 * @param options 选项
 * @returns 密封文本与脱敏统计
 */
export function createSharePackage(
  snapshot: ShareSnapshot,
  options: CreateSharePackageOptions = {},
): CreateSharePackageResult {
  const redact = options.redact ?? true;
  const { snapshot: output, counts } = redact
    ? redactShareSnapshot(snapshot)
    : { snapshot, counts: emptyCounts() };
  const sealed = sealSharePackage(output, {
    maxPayloadBytes: options.maxPayloadBytes,
    passphrase: options.passphrase,
  });
  return { ...sealed, snapshot: output, counts };
}

/**
 * 读取分享包
 *
 * @param text 密封文本
 * @param options 选项
 * @returns 解析后的快照
 */
export function readSharePackage(text: string, options: ShareOpenOptions = {}): ShareOpenResult {
  return openSharePackage(text, options);
}
