import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseExternalManifest } from '../../../src/main/utils/downloadPlugins/external/manifestValidator';
import {
  assertExternalManifestComplete,
  resolveScriptEntry,
} from '../../../src/main/utils/downloadPlugins/external/scriptEntry';
import {
  parseTrustedKeys,
  verifyPluginSignatureSync,
} from '../../../src/main/utils/downloadPlugins/external/signature';
import { parseHeadlessManifest } from '../../../src/server/core/plugins/manifest';
import { computeDigest, listPackageFiles, readManifest } from './files';

/** 校验结果 */
export interface ValidationReport {
  /** 是否通过 */
  ok: boolean;
  /** 插件标识 */
  id: string;
  /** 版本 */
  version: string;
  /** 包摘要 */
  digest: string;
  /** 文件数 */
  files: number;
  /** 签名状态 */
  signature: string;
  /** 警告 */
  warnings: string[];
}

/**
 * 校验插件目录
 * @param directory 插件目录
 * @param options 选项
 * @returns 校验报告
 */
export const validatePlugin = async (
  directory: string,
  options: { trustedKeysFile?: string; requireSignature?: boolean } = {},
): Promise<ValidationReport> => {
  const root = path.resolve(directory);
  const raw = readManifest(root);
  const external = parseExternalManifest(raw);
  parseHeadlessManifest(raw);
  await resolveScriptEntry(root, external);
  assertExternalManifestComplete(external);

  const files = listPackageFiles(root);
  const digest = computeDigest(files);
  const warnings: string[] = [];
  if (!external.engines?.yuna) {
    warnings.push('清单未声明 engines.yuna，安装时会被视为兼容所有版本');
  }
  if (external.hostPermissions?.includes('<all_urls>')) {
    warnings.push('hostPermissions 包含 <all_urls>，属于高风险权限');
  }

  let signature = 'missing';
  if (options.trustedKeysFile) {
    const trusted = parseTrustedKeys(
      JSON.parse(readFileSync(path.resolve(options.trustedKeysFile), 'utf8')),
    );
    const result = verifyPluginSignatureSync({
      packageDir: root,
      manifest: external,
      digest,
      trustedKeys: trusted,
    });
    signature = result.status;
    if (result.status !== 'verified') {
      throw new Error(`签名校验失败：${result.status}${result.error ? `（${result.error}）` : ''}`);
    }
  } else if (options.requireSignature) {
    throw new Error('要求签名校验时必须提供 --trusted-keys');
  } else if (!files.some((file) => file.relative === 'plugin.sig')) {
    warnings.push('未找到 plugin.sig；默认安装策略会拒绝未签名插件');
  }

  return {
    ok: true,
    id: external.id,
    version: external.version,
    digest,
    files: files.length,
    signature,
    warnings,
  };
};
