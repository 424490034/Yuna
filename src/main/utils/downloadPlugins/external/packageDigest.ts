import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {
  PACKAGE_DIGEST_ALWAYS_EXCLUDED,
  isIgnoredPackageDirectory,
  isIgnoredPackageFile,
} from './packageExclusions';

/** 包摘要选项 */
export interface PackageDigestOptions {
  /** 不参与摘要的相对路径 */
  exclude?: readonly string[];
}

/** 递归列出包内文件 */
const listFiles = (root: string, exclude: ReadonlySet<string>): string[] => {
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
        if (!isIgnoredPackageDirectory(entry.name)) {
          walk(childSource, childRelative);
        }
        return;
      }
      if (entry.isFile() && !isIgnoredPackageFile(entry.name)) {
        const normalized = childRelative.replace(/\\/g, '/');
        if (!exclude.has(normalized)) {
          result.push(childRelative);
        }
      }
    });
  };
  walk(root, '');
  return result.sort();
};

/** 将单个文件内容并入包摘要 */
const updateFileHash = (
  hash: ReturnType<typeof createHash>,
  relative: string,
  content: Buffer,
): void => {
  hash.update(relative.replace(/\\/g, '/'));
  hash.update('\0');
  hash.update(createHash('sha256').update(content).digest());
};

/**
 * 归一化摘要排除路径
 * @param options 摘要选项
 * @returns 排除集合
 */
const resolveExclude = (options?: PackageDigestOptions): Set<string> =>
  new Set(
    [...PACKAGE_DIGEST_ALWAYS_EXCLUDED, ...(options?.exclude ?? [])].map(
      (item) => item.replace(/\\/g, '/'),
    ),
  );

/**
 * 计算包摘要
 * @param root 包根目录
 * @param options 摘要选项
 * @returns SHA-256 摘要
 */
export const computePackageDigest = async (
  root: string,
  options?: PackageDigestOptions,
): Promise<string> => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root, resolveExclude(options))) {
    const content = await fsp.readFile(path.join(root, relative));
    updateFileHash(hash, relative, content);
  }
  return hash.digest('hex');
};

/**
 * 同步计算包摘要
 * @param root 包根目录
 * @param options 摘要选项
 * @returns SHA-256 摘要
 */
export const computePackageDigestSync = (
  root: string,
  options?: PackageDigestOptions,
): string => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root, resolveExclude(options))) {
    const content = readFileSync(path.join(root, relative));
    updateFileHash(hash, relative, content);
  }
  return hash.digest('hex');
};
