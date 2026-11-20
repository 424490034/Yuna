import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  isIgnoredPackageDirectory,
  isIgnoredPackageFile,
} from '../../../main/utils/downloadPlugins/external/packageExclusions';
import {
  MAX_ENTRY_COUNT,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_TOTAL_BYTES,
  resolveInside,
} from '../../../main/utils/downloadPlugins/external/security';

/** 清单文件名 */
const MANIFEST_FILE = 'plugin.json';

/** 判断是否为符号链接 */
const assertNotSymbolicLink = async (target: string): Promise<void> => {
  const stat = await fsp.lstat(target);
  if (stat.isSymbolicLink()) {
    throw new Error(`插件包禁止使用符号链接：${target}`);
  }
};

/** 复制目录到暂存目录 */
export const copyDirectory = async (
  sourceDir: string,
  destDir: string,
): Promise<{ fileCount: number; totalBytes: number }> => {
  const target = path.resolve(destDir);
  let fileCount = 0;
  let totalBytes = 0;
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
export const collapseSingleRoot = async (root: string): Promise<void> => {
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
export const locateManifestRoot = async (root: string): Promise<string> => {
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

/** 读取清单原始 JSON */
export const readManifestRaw = async (root: string): Promise<unknown> => {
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
