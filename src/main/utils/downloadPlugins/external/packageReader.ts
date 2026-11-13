import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { parseExternalManifest } from './manifestValidator';
import {
  MAX_ENTRY_COUNT,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_TOTAL_BYTES,
  resolveInside,
} from './security';
import { extractZip } from './zipExtractor';
import type { DownloadPluginPackage } from './externalTypes';

/** 包内清单文件名 */
const MANIFEST_FILE = 'plugin.json';

/** 忽略复制目录 */
const IGNORED_DIRS: ReadonlySet<string> = new Set(['.git', 'node_modules']);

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
        if (IGNORED_DIRS.has(entry.name)) {
          continue;
        }
        await fsp.mkdir(childTarget, { recursive: true });
        await walk(childSource, childRelative);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`插件包包含不受支持的条目：${entry.name}`);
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

/** 递归列出包内文件 */
const listFiles = (root: string): string[] => {
  const result: string[] = [];
  /** 递归遍历 */
  const walk = (current: string, relative: string): void => {
    const entries = readdirSync(current, { withFileTypes: true });
    entries.forEach((entry) => {
      const childSource = path.join(current, entry.name);
      const childRelative = relative
        ? `${relative}/${entry.name}`
        : entry.name;
      if (entry.isDirectory()) {
        walk(childSource, childRelative);
        return;
      }
      if (entry.isFile()) {
        result.push(childRelative);
      }
    });
  };
  walk(root, '');
  return result.sort();
};

/** 计算包摘要 */
const computeDigest = async (root: string): Promise<string> => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root)) {
    const content = await fsp.readFile(path.join(root, relative));
    hash.update(relative.replace(/\\/g, '/'));
    hash.update('\0');
    hash.update(createHash('sha256').update(content).digest());
  }
  return hash.digest('hex');
};

/** 读取已安装插件清单 */
export const readInstalledManifest = async (
  packageDir: string,
): Promise<DownloadPluginPackage['manifest']> => {
  await locateManifestRoot(packageDir);
  const raw = await readManifest(packageDir);
  return parseExternalManifest(raw);
};

/** 读取并解包外部插件 */
export const readPluginPackage = async ({
  sourcePath,
  stagingRoot,
}: {
  /** 来源路径 */
  sourcePath: string;
  /** 暂存根目录 */
  stagingRoot: string;
}): Promise<DownloadPluginPackage> => {
  await assertExists(sourcePath);
  await assertNotSymbolicLink(sourcePath);
  const stat = await fsp.stat(sourcePath);
  const isZip = path.extname(sourcePath).toLowerCase() === '.zip';
  if (!stat.isDirectory() && !isZip) {
    throw new Error('插件来源必须是目录或 .zip 压缩包');
  }
  const sourceType: 'directory' | 'zip' = stat.isDirectory()
    ? 'directory'
    : 'zip';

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
    await locateManifestRoot(stagingDir);
    const rawManifest = await readManifest(stagingDir);
    const manifest = parseExternalManifest(rawManifest);
    const digest = await computeDigest(stagingDir);
    return {
      manifest,
      sourceType,
      sourcePath,
      stagingDir,
      digest,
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
