import { createHash } from 'node:crypto';
import {
  lstatSync,
  readFileSync,
  readdirSync,
  statSync,
} from 'node:fs';
import path from 'node:path';
import {
  isIgnoredPackageEntry,
  isIgnoredPackagePath,
} from '../../../src/main/utils/downloadPlugins/external/packageExclusions';
import {
  MAX_ENTRY_COUNT,
  MAX_ENTRY_DEPTH,
  MAX_FILE_BYTES,
  MAX_MANIFEST_BYTES,
  MAX_TOTAL_BYTES,
} from '../../../src/main/utils/downloadPlugins/external/security';
import { PLUGIN_SIGNATURE_FILE } from '../../../src/main/utils/downloadPlugins/external/signature';

/** 固定 ZIP 时间戳 */
export const FIXED_ZIP_DATE = new Date('1980-01-01T00:00:00.000Z');

/** 包内文件 */
export interface PackageFile {
  /** 相对路径，统一正斜杠 */
  relative: string;
  /** 绝对路径 */
  absolute: string;
  /** 文件字节数 */
  size: number;
}

/**
 * 列出可打包文件
 * @param root 插件目录
 * @returns 文件列表
 */
export const listPackageFiles = (root: string): PackageFile[] => {
  const result: PackageFile[] = [];
  let totalBytes = 0;
  const walk = (current: string, relative: string, depth: number): void => {
    const entries = readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      if (isIgnoredPackageEntry(entry.name)) {
        continue;
      }
      const absolute = path.join(current, entry.name);
      const childRelative = relative
        ? `${relative}/${entry.name}`
        : entry.name;
      if (entry.isSymbolicLink()) {
        throw new Error(`插件包禁止符号链接：${childRelative}`);
      }
      if (entry.isDirectory()) {
        if (depth >= MAX_ENTRY_DEPTH) {
          throw new Error(`插件包目录层级超过限制：${childRelative}`);
        }
        walk(absolute, childRelative, depth + 1);
        continue;
      }
      if (!entry.isFile()) {
        throw new Error(`插件包包含不支持的文件类型：${childRelative}`);
      }
      const stat = statSync(absolute);
      if (stat.size > MAX_FILE_BYTES) {
        throw new Error(`插件包单文件超过限制：${childRelative}`);
      }
      totalBytes += stat.size;
      if (totalBytes > MAX_TOTAL_BYTES) {
        throw new Error('插件包解压总量超过限制');
      }
      result.push({ relative: childRelative, absolute, size: stat.size });
    }
  };
  walk(root, '', 0);
  // 使用码点排序，保证包摘要与安装端一致且不受运行环境语言影响
  result.sort((left, right) =>
    left.relative < right.relative
      ? -1
      : left.relative > right.relative
        ? 1
        : 0,
  );
  if (result.length > MAX_ENTRY_COUNT) {
    throw new Error(`插件包文件数量超过限制：${MAX_ENTRY_COUNT}`);
  }
  const manifest = result.find((file) => file.relative === 'plugin.json');
  if (!manifest) {
    throw new Error('插件包缺少 plugin.json');
  }
  if (manifest.size > MAX_MANIFEST_BYTES) {
    throw new Error('plugin.json 超过大小限制');
  }
  return result;
};

/**
 * 计算插件包摘要
 * @param files 文件列表
 * @returns SHA-256 摘要
 */
export const computeDigest = (files: PackageFile[]): string => {
  const hash = createHash('sha256');
  for (const file of files) {
    const relative = file.relative.replace(/\\/g, '/');
    if (
      relative === PLUGIN_SIGNATURE_FILE ||
      isIgnoredPackagePath(relative)
    ) {
      continue;
    }
    hash.update(relative);
    hash.update('\0');
    hash.update(createHash('sha256').update(readFileSync(file.absolute)).digest());
  }
  return hash.digest('hex');
};

/**
 * 读取清单
 * @param root 插件目录
 * @returns 原始清单
 */
export const readManifest = (root: string): unknown => {
  const file = path.join(root, 'plugin.json');
  if (!lstatSync(file).isFile()) {
    throw new Error('plugin.json 不是普通文件');
  }
  return JSON.parse(readFileSync(file, 'utf8'));
};
