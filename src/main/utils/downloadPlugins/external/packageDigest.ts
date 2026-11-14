import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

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
 * 计算包摘要
 * @param root 包根目录
 * @returns SHA-256 摘要
 */
export const computePackageDigest = async (root: string): Promise<string> => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root)) {
    const content = await fsp.readFile(path.join(root, relative));
    updateFileHash(hash, relative, content);
  }
  return hash.digest('hex');
};

/**
 * 同步计算包摘要
 * @param root 包根目录
 * @returns SHA-256 摘要
 */
export const computePackageDigestSync = (root: string): string => {
  const hash = createHash('sha256');
  for (const relative of listFiles(root)) {
    const content = readFileSync(path.join(root, relative));
    updateFileHash(hash, relative, content);
  }
  return hash.digest('hex');
};
