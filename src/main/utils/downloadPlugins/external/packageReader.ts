import { mkdirSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseExternalManifest } from './manifestValidator';
import { computePackageDigest } from './packageDigest';
import {
  isIgnoredPackageDirectory,
  isIgnoredPackageFile,
} from './packageExclusions';
import {
  verifyPluginSignature,
  type TrustedPluginKey,
} from './signature';
import {
  describeUnsupportedPackageFormat,
  resolvePluginArchiveType,
  type PluginArchiveType,
} from './packageFormat';
import {
  MAX_ENTRY_COUNT,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_TOTAL_BYTES,
  resolveInside,
} from './security';
import {
  assertExternalManifestComplete,
  resolveScriptEntry,
} from './scriptEntry';
import { extractZip } from './zipExtractor';
import type { DownloadPluginPackage } from './externalTypes';

/** 包内清单文件名 */
const MANIFEST_FILE = 'plugin.json';

/** 读取文件信息并确认存在 */
const assertExists = async (target: string): Promise<void> => {
  try {
    await fsp.access(target);
  } catch {
    throw new Error(`插件来源不存在：${target}`);
  }
};

/** 判断是否为符号链接 */
const assertNotSymbolicLink = async (target: string): Promise<void> => {
  const stat = await fsp.lstat(target);
  if (stat.isSymbolicLink()) {
    throw new Error(`插件包禁止使用符号链接：${target}`);
  }
};

/** 复制目录到暂存目录 */
const copyDirectory = async (
  sourceDir: string,
  destDir: string,
): Promise<{ fileCount: number; totalBytes: number }> => {
  const target = path.resolve(destDir);
  let fileCount = 0;
  let totalBytes = 0;

  /** 递归复制 */
  const walk = async (current: string, relative: string): Promise<void> => {
    await assertNotSymbolicLink(current);
    const entries = await fsp.readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const childSource = path.join(current, entry.name);
      const childRelative = relative
        ? `${relative}/${entry.name}`
        : entry.name;
      const childTarget = resolveInside(target, childRelative);
      if (entry.isSymbolicLink()) {
        throw new Error(`插件包禁止使用符号链接：${entry.name}`);
      }
      if (entry.isDirectory()) {
        if (isIgnoredPackageDirectory(entry.name)) {
          continue;
        }
        await fsp.mkdir(childTarget, { recursive: true });
        await walk(childSource, childRelative);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`插件包包含不受支持的条目：${entry.name}`);
      }
      if (isIgnoredPackageFile(entry.name)) {
        continue;
      }
      const stat = await fsp.stat(childSource);
      fileCount += 1;
      totalBytes += stat.size;
      if (fileCount > MAX_ENTRY_COUNT) {
        throw new Error(`插件包文件数量超过限制：${MAX_ENTRY_COUNT}`);
      }
      if (stat.size > MAX_FILE_BYTES) {
        throw new Error(`插件包文件过大：${entry.name}`);
      }
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error('插件包解压后体积超过限制');
      }
      await fsp.mkdir(path.dirname(childTarget), { recursive: true });
      await fsp.copyFile(childSource, childTarget);
    }
  };

  await fsp.mkdir(target, { recursive: true });
  await walk(sourceDir, '');
  return { fileCount, totalBytes };
};

/** 折叠单层根目录 */
const collapseSingleRoot = async (root: string): Promise<void> => {
  const entries = await fsp.readdir(root, { withFileTypes: true });
  if (entries.length !== 1 || !entries[0].isDirectory()) {
    return;
  }
  const nested = path.join(root, entries[0].name);
  const children = await fsp.readdir(nested);
  for (const child of children) {
    await fsp.rename(path.join(nested, child), path.join(root, child));
  }
  await fsp.rm(nested, { recursive: true, force: true });
};

/** 判断文件是否存在 */
const isFile = async (target: string): Promise<boolean> => {
  try {
    return (await fsp.stat(target)).isFile();
  } catch {
    return false;
  }
};

/** 定位清单文件所在目录 */
const locateManifestRoot = async (root: string): Promise<string> => {
  if (await isFile(path.join(root, MANIFEST_FILE))) {
    return root;
  }
  const entries = await fsp.readdir(root, { withFileTypes: true });
  const directories = entries.filter((entry) => entry.isDirectory());
  if (directories.length === 1) {
    const nested = path.join(root, directories[0].name);
    if (await isFile(path.join(nested, MANIFEST_FILE))) {
      return nested;
    }
  }
  throw new Error('插件包缺少 plugin.json 清单文件');
};

/** 读取并校验清单 */
const readManifest = async (root: string): Promise<unknown> => {
  const manifestPath = path.join(root, MANIFEST_FILE);
  const stat = await fsp.stat(manifestPath);
  if (stat.size > MAX_MANIFEST_BYTES) {
    throw new Error('plugin.json 体积超过限制');
  }
  const raw = await fsp.readFile(manifestPath, 'utf8');
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    throw new Error('plugin.json 不是合法的 JSON');
  }
};

/** 读取已安装插件清单 */
export const readInstalledManifest = async (
  packageDir: string,
): Promise<DownloadPluginPackage['manifest']> => {
  const root = await locateManifestRoot(packageDir);
  const raw = await readManifest(root);
  const manifest = parseExternalManifest(raw);
  await resolveScriptEntry(root, manifest);
  assertExternalManifestComplete(manifest);
  return manifest;
};

/** 插件签名校验选项 */
export interface PluginPackageSignatureOptions {
  /** 是否必须提供有效签名 */
  required?: boolean;
  /** 可信公钥 */
  trustedKeys?: TrustedPluginKey[];
}

/** 读取并解包外部插件 */
export const readPluginPackage = async ({
  sourcePath,
  stagingRoot,
  signature,
}: {
  /** 来源路径 */
  sourcePath: string;
  /** 暂存根目录 */
  stagingRoot: string;
  /** 签名校验选项 */
  signature?: PluginPackageSignatureOptions;
}): Promise<DownloadPluginPackage> => {
  await assertExists(sourcePath);
  await assertNotSymbolicLink(sourcePath);
  const stat = await fsp.stat(sourcePath);
  const archiveType = resolvePluginArchiveType(sourcePath);
  if (!stat.isDirectory() && !archiveType) {
    throw new Error(describeUnsupportedPackageFormat(sourcePath));
  }
  const sourceType: 'directory' | PluginArchiveType = stat.isDirectory()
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
    const rawManifest = await readManifest(root);
    const manifest = parseExternalManifest(rawManifest);
    await resolveScriptEntry(root, manifest);
    assertExternalManifestComplete(manifest);
    const digest = await computePackageDigest(stagingDir);
    const signatureResult = await verifyPluginSignature({
      packageDir: stagingDir,
      manifest,
      digest,
      trustedKeys: signature?.trustedKeys ?? [],
    });
    if (signatureResult.status === 'missing') {
      if (signature?.required) {
        throw new Error('插件包缺少签名文件 plugin.sig');
      }
    } else if (signatureResult.status === 'untrusted') {
      throw new Error(
        `插件签名密钥不受信任：${signatureResult.keyId ?? 'unknown'}`,
      );
    } else if (signatureResult.status !== 'verified') {
      throw new Error(
        `插件签名校验失败：${signatureResult.error ?? signatureResult.status}`,
      );
    }
    return {
      manifest,
      sourceType,
      sourcePath,
      stagingDir,
      digest,
      signatureStatus: signatureResult.status,
      signatureKeyId: signatureResult.keyId,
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
