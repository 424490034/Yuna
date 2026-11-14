import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import { isPathWithin } from './profile';

/** 已授权路径 */
export interface LegacyAuthorizedPath {
  /** 规范化路径 */
  path: string;
  /** 命中的授权根目录 */
  root: string;
}

/**
 * 判断异常是否表示路径缺失
 * @param error 异常
 * @returns 是否为缺失
 */
const isMissing = (error: unknown): boolean =>
  (error as NodeJS.ErrnoException).code === 'ENOENT';

/**
 * 授权迁移路径
 * 只允许来源目录或任务下载目录内的路径，拒绝目录逃逸与符号链接
 * @param input 授权参数
 * @returns 已授权路径
 */
export const authorizeLegacyPath = async (input: {
  /** 待授权路径 */
  candidate: string;
  /** 允许的根目录 */
  roots: string[];
  /** 路径缺失时是否放行 */
  allowMissing?: boolean;
}): Promise<LegacyAuthorizedPath> => {
  const { candidate, roots, allowMissing = false } = input;
  if (!candidate || candidate.includes('\0') || !path.isAbsolute(candidate)) {
    throw new Error('legacyImport.errors.unsafePath');
  }
  const resolved = path.resolve(candidate);
  const lexicalRoot = roots
    .filter((root) => typeof root === 'string' && root.length > 0)
    .map((root) => path.resolve(root))
    .filter((root) => isPathWithin(root, resolved))
    .sort((left, right) => right.length - left.length)[0];
  if (!lexicalRoot) {
    throw new Error('legacyImport.errors.unsafePath');
  }
  let canonicalRoot: string;
  try {
    canonicalRoot = await realpath(lexicalRoot);
  } catch (error) {
    if (allowMissing && isMissing(error)) {
      return { path: resolved, root: lexicalRoot };
    }
    throw new Error('legacyImport.errors.unsafePath');
  }
  const rootStat = await lstat(canonicalRoot);
  if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) {
    throw new Error('legacyImport.errors.unsafePath');
  }
  const relative = path.relative(lexicalRoot, resolved);
  const target = relative ? path.join(canonicalRoot, relative) : canonicalRoot;
  let current = canonicalRoot;
  for (const part of relative.split(path.sep).filter(Boolean)) {
    current = path.join(current, part);
    const stat = await lstat(current).catch((error) => {
      if (allowMissing && isMissing(error)) {
        return null;
      }
      throw error;
    });
    if (!stat) {
      return { path: target, root: canonicalRoot };
    }
    if (stat.isSymbolicLink() || (current !== target && !stat.isDirectory())) {
      throw new Error('legacyImport.errors.unsafePath');
    }
  }
  const actual = await realpath(target).catch((error) => {
    if (allowMissing && isMissing(error)) {
      return target;
    }
    throw error;
  });
  if (!isPathWithin(canonicalRoot, actual)) {
    throw new Error('legacyImport.errors.unsafePath');
  }
  return { path: actual, root: canonicalRoot };
};
