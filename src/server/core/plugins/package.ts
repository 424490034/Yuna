import { mkdirSync, type Stats } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { computePackageDigest } from '../../../main/utils/downloadPlugins/external/packageDigest';
import {
  describeUnsupportedPackageFormat,
  resolvePluginArchiveType,
  type PluginArchiveType,
} from '../../../main/utils/downloadPlugins/external/packageFormat';
import { PluginEngineUnsupportedError } from '../../../main/utils/downloadPlugins/external/manifestValidator';
import {
  resolveScriptEntry,
  assertExternalManifestComplete,
} from '../../../main/utils/downloadPlugins/external/scriptEntry';
import { extractZip } from '../../../main/utils/downloadPlugins/external/zipExtractor';
import type { TrustedPluginKey } from '../../../main/utils/downloadPlugins/external/trustKeys';
import { PluginError } from './errors';
import { parseHeadlessManifest } from './manifest';
import {
  collapseSingleRoot,
  copyDirectory,
  locateManifestRoot,
  readManifestRaw,
} from './packageFs';
import {
  PLUGIN_SIGNATURE_FILE,
  verifyPluginSignature,
} from './signature';
import type {
  HeadlessPluginManifest,
  HeadlessPluginPackage,
  PluginSourceType,
} from './types';

/** 解包签名选项 */
export interface PackageSignatureOptions {
  /** 是否必须签名 */
  required: boolean;
  /** 可信公钥 */
  trustedKeys: TrustedPluginKey[];
}

/** 读取并解包外部插件 */
export const readHeadlessPluginPackage = async ({
  sourcePath,
  stagingRoot,
  signature,
}: {
  /** 来源路径 */
  sourcePath: string;
  /** 暂存根目录 */
  stagingRoot: string;
  /** 签名选项 */
  signature: PackageSignatureOptions;
}): Promise<HeadlessPluginPackage> => {
  let stat: Stats;
  try {
    const linkStat = await fsp.lstat(sourcePath);
    if (linkStat.isSymbolicLink()) {
      throw new Error('插件来源禁止使用符号链接');
    }
    stat = await fsp.stat(sourcePath);
  } catch (error) {
    throw new PluginError(
      'PLUGIN_NOT_FOUND',
      404,
      error instanceof Error ? error.message : String(error),
    );
  }
  const archiveType = resolvePluginArchiveType(sourcePath);
  if (!stat.isDirectory() && !archiveType) {
    throw new PluginError(
      'PLUGIN_INVALID_MANIFEST',
      400,
      describeUnsupportedPackageFormat(sourcePath),
    );
  }
  const sourceType: PluginSourceType = stat.isDirectory()
    ? 'directory'
    : (archiveType as PluginArchiveType);
  mkdirSync(stagingRoot, { recursive: true });
  const stagingDir = path.join(
    stagingRoot,
    `package-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
  );
  await fsp.mkdir(stagingDir, { recursive: true });

  try {
    const stats = stat.isDirectory()
      ? await copyDirectory(sourcePath, stagingDir)
      : await extractZip(sourcePath, stagingDir);
    await collapseSingleRoot(stagingDir);
    const root = await locateManifestRoot(stagingDir);
    const raw = await readManifestRaw(root);
    let manifest: HeadlessPluginManifest;
    try {
      manifest = parseHeadlessManifest(raw);
    } catch (error) {
      if (error instanceof PluginEngineUnsupportedError) {
        throw new PluginError(
          'PLUGIN_ENGINE_UNSUPPORTED',
          400,
          error.message,
        );
      }
      throw new PluginError(
        'PLUGIN_INVALID_MANIFEST',
        400,
        error instanceof Error ? error.message : String(error),
      );
    }
    await resolveScriptEntry(root, manifest);
    assertExternalManifestComplete(manifest);
    const digest = await computePackageDigest(stagingDir, {
      exclude: [PLUGIN_SIGNATURE_FILE],
    });
    const result = await verifyPluginSignature({
      packageDir: stagingDir,
      manifest,
      digest,
      trustedKeys: signature.trustedKeys,
    });
    if (result.status === 'missing' && signature.required) {
      throw new PluginError(
        'PLUGIN_SIGNATURE_MISSING',
        400,
        '插件包缺少签名文件 plugin.sig',
      );
    }
    if (result.status === 'untrusted') {
      throw new PluginError(
        'PLUGIN_SIGNATURE_UNTRUSTED',
        400,
        `插件签名密钥不受信任：${result.keyId ?? 'unknown'}`,
      );
    }
    if (result.status !== 'verified' && result.status !== 'missing') {
      throw new PluginError(
        'PLUGIN_SIGNATURE_INVALID',
        400,
        `插件签名校验失败：${result.error ?? result.status}`,
      );
    }
    return {
      manifest,
      sourceType,
      sourcePath,
      stagingDir,
      digest,
      signatureStatus: result.status,
      signatureKeyId: result.keyId,
      fileCount: stats.fileCount,
      totalBytes: stats.totalBytes,
    };
  } catch (error) {
    await fsp.rm(stagingDir, { recursive: true, force: true });
    throw error;
  }
};

/** 删除暂存目录 */
export const removePackageDirectory = async (
  directory: string,
): Promise<void> => {
  await fsp.rm(directory, { recursive: true, force: true });
};
