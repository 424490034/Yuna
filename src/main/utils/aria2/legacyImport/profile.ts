import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { LegacySnapshotFile, LegacySource } from './types';

/** 单个旧版文件最大字节数 */
export const MAX_LEGACY_BYTES = 8 * 1024 * 1024;

/** 旧版 profile 必需文件 */
export const LEGACY_PROFILE_FILES = [
  'user.json',
  'system.json',
  'download.session',
] as const;

/**
 * 计算内容摘要
 * @param bytes 内容
 * @returns sha256 摘要
 */
export const digestBytes = (bytes: Uint8Array | string): string =>
  createHash('sha256').update(bytes).digest('hex');

/**
 * 判断文件身份是否一致
 * @param left 左侧身份
 * @param right 右侧身份
 * @returns 是否一致
 */
const sameIdentity = (left: string, right: string): boolean => left === right;

/**
 * 构建文件身份
 * @param stat 文件状态
 * @returns 身份文本
 */
const buildIdentity = (stat: { dev: number; ino: number }): string =>
  `${stat.dev}:${stat.ino}`;

/**
 * 授权旧版来源目录
 * @param selectedRoot 用户选择的目录
 * @returns 来源信息
 */
export const authorizeLegacySource = async (
  selectedRoot: string,
): Promise<LegacySource> => {
  if (!selectedRoot || selectedRoot.includes('\0')) {
    throw new Error('legacyImport.invalidSource');
  }
  const root = await realpath(path.resolve(selectedRoot));
  const stat = await lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) {
    throw new Error('legacyImport.unsafeSource');
  }
  return { root, identity: buildIdentity(stat) };
};

/**
 * 校验来源目录与必需文件身份
 * @param source 来源信息
 */
export const probeLegacySource = async (source: LegacySource): Promise<void> => {
  const checkRoot = async (): Promise<void> => {
    const root = await lstat(source.root);
    if (
      !root.isDirectory() ||
      root.isSymbolicLink() ||
      !sameIdentity(buildIdentity(root), source.identity)
    ) {
      throw new Error('legacyImport.changedSource');
    }
  };
  try {
    await checkRoot();
    for (const name of LEGACY_PROFILE_FILES) {
      const file = await lstat(path.join(source.root, name));
      if (
        !file.isFile() ||
        file.isSymbolicLink() ||
        file.nlink !== 1 ||
        file.size > MAX_LEGACY_BYTES
      ) {
        throw new Error('legacyImport.unsafeSource');
      }
    }
    await checkRoot();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new Error('legacyImport.invalidSource');
    }
    throw error;
  }
};

/**
 * 读取来源内固定文件，拒绝目录逃逸与符号链接
 * @param source 来源信息
 * @param relativePath 相对路径
 * @param optional 缺失时是否返回 null
 * @returns 文件快照
 */
export const readLegacyFile = async (
  source: LegacySource,
  relativePath: string,
  optional = false,
): Promise<LegacySnapshotFile | null> => {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes('\0')) {
    throw new Error('legacyImport.unsafeSource');
  }
  const parts = relativePath.split(/[\\/]/);
  if (parts.some((part) => !part || part === '.' || part === '..')) {
    throw new Error('legacyImport.unsafeSource');
  }
  const root = await lstat(source.root);
  if (
    !root.isDirectory() ||
    root.isSymbolicLink() ||
    !sameIdentity(buildIdentity(root), source.identity)
  ) {
    throw new Error('legacyImport.changedSource');
  }
  let currentPath = source.root;
  try {
    for (const part of parts.slice(0, -1)) {
      currentPath = path.join(currentPath, part);
      const directory = await lstat(currentPath);
      if (!directory.isDirectory() || directory.isSymbolicLink()) {
        throw new Error('legacyImport.unsafeSource');
      }
    }
    const filename = path.join(source.root, ...parts);
    const before = await lstat(filename);
    if (
      !before.isFile() ||
      before.isSymbolicLink() ||
      before.nlink !== 1 ||
      before.size > MAX_LEGACY_BYTES
    ) {
      throw new Error('legacyImport.unsafeSource');
    }
    const handle = await open(
      filename,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0),
    );
    try {
      const opened = await handle.stat();
      if (
        opened.dev !== before.dev ||
        opened.ino !== before.ino ||
        opened.nlink !== 1 ||
        !opened.isFile() ||
        opened.size > MAX_LEGACY_BYTES
      ) {
        throw new Error('legacyImport.changedSource');
      }
      const buffer = Buffer.alloc(opened.size + 1);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      const after = await handle.stat();
      if (
        bytesRead !== opened.size ||
        after.size !== opened.size ||
        after.mtimeMs !== opened.mtimeMs ||
        after.ctimeMs !== opened.ctimeMs
      ) {
        throw new Error('legacyImport.changedSource');
      }
      const content = buffer.subarray(0, bytesRead);
      return {
        relativePath,
        bytes: Buffer.from(content),
        digest: digestBytes(content),
        identity: buildIdentity(opened),
      };
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (optional && (error as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw error;
  }
};

/**
 * 判断单个路径片段是否安全
 * @param value 片段
 * @returns 是否安全
 */
export const safeLegacyComponent = (value: string): boolean =>
  value.length > 0 &&
  value.length <= 255 &&
  value !== '.' &&
  value !== '..' &&
  !Array.from(value).some((character) => character.charCodeAt(0) < 32) &&
  !/[<>:"/\\|?*]/.test(value) &&
  !/[. ]$/.test(value) &&
  !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value);

/**
 * 规范化旧版下载目录
 * @param dir 原始目录
 * @returns 安全目录或 null
 */
export const safeLegacyDirectory = (dir: string): string | null => {
  if (!path.isAbsolute(dir) || dir.includes('\0') || dir.length > 4096) {
    return null;
  }
  let root = path.resolve(dir);
  if (process.platform === 'win32' && /^[a-z]:\\/.test(root)) {
    root = root[0].toUpperCase() + root.slice(1);
  }
  return root === path.parse(root).root ? null : root;
};

/**
 * 组合安全的输出路径
 * @param dir 下载目录
 * @param name 文件名
 * @returns 输出路径或 null
 */
export const safeLegacyOutput = (
  dir: string,
  name: string,
): string | null => {
  const root = safeLegacyDirectory(dir);
  return root && safeLegacyComponent(name) ? path.join(root, name) : null;
};

/**
 * 判断路径是否位于根目录内（含根）
 * @param root 根目录
 * @param candidate 候选路径
 * @returns 是否位于根目录内
 */
export const isPathWithin = (root: string, candidate: string): boolean => {
  const relative = path.relative(root, candidate);
  return (
    relative === '' ||
    (relative !== '..' &&
      !relative.startsWith(`..${path.sep}`) &&
      !path.isAbsolute(relative))
  );
};
