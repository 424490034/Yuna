import fsp from 'node:fs/promises';
import path from 'node:path';

/** 路径长度上限 */
export const STORAGE_PATH_MAX = 4096;

/** 单个路径段长度上限 */
const SEGMENT_MAX = 255;

/** Windows 保留设备名 */
const RESERVED_NAMES: ReadonlySet<string> = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

/** 非法路径字符 */
const INVALID_SEGMENT_CHARS = '<>:"|?*';

/**
 * 判断路径段是否包含非法字符
 * @param segment 路径段
 * @returns 是否非法
 */
const hasInvalidChars = (segment: string): boolean =>
  [...segment].some(
    (char) => char.charCodeAt(0) < 0x20 || INVALID_SEGMENT_CHARS.includes(char),
  );

/** 文件存储路径错误 */
export class FsStoragePathError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'FsStoragePathError';
    this.code = code;
  }
}

/**
 * 校验虚拟 POSIX 相对路径
 * @param userPath 插件提供的路径
 * @returns 路径分段
 */
export const validateStoragePath = (userPath: string): string[] => {
  if (typeof userPath !== 'string' || userPath.length === 0) {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径不能为空');
  }
  if (userPath.length > STORAGE_PATH_MAX) {
    throw new FsStoragePathError('fs.storage.path_too_long', '路径过长');
  }
  if (userPath.includes('\0')) {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径包含非法字符');
  }
  const normalized = userPath.normalize('NFC');
  if (
    normalized.startsWith('/') ||
    normalized.startsWith('\\') ||
    /^[a-zA-Z]:/.test(normalized) ||
    normalized.includes('\\')
  ) {
    throw new FsStoragePathError(
      'fs.storage.invalid_path',
      '路径不合法：仅支持虚拟 POSIX 相对路径',
    );
  }
  const segments = normalized.split('/');
  segments.forEach((segment) => assertSegment(segment));
  return segments;
};

/**
 * 校验单个路径段
 * @param segment 路径段
 */
const assertSegment = (segment: string): void => {
  if (!segment || segment === '.' || segment === '..') {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径不合法');
  }
  if (segment.length > SEGMENT_MAX) {
    throw new FsStoragePathError('fs.storage.path_too_long', '路径段过长');
  }
  if (hasInvalidChars(segment)) {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径不合法');
  }
  if (segment.endsWith('.') || segment.endsWith(' ')) {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径不合法');
  }
  const baseName = segment.split('.')[0].toUpperCase();
  if (RESERVED_NAMES.has(baseName)) {
    throw new FsStoragePathError('fs.storage.invalid_path', '路径使用保留名');
  }
};

/**
 * 判断路径是否位于根目录内
 * @param root 根目录
 * @param target 目标路径
 * @returns 是否位于根目录内
 */
const isInsideRoot = (root: string, target: string): boolean => {
  const compare = (value: string): string =>
    process.platform === 'win32' || process.platform === 'darwin'
      ? value.toLowerCase()
      : value;
  const base = compare(path.resolve(root));
  const resolved = compare(path.resolve(target));
  return resolved === base || resolved.startsWith(`${base}${path.sep}`);
};

/**
 * 逐段检查已存在的符号链接
 * @param root 根目录
 * @param segments 路径分段
 * @returns 第一个不存在的绝对路径
 */
const walkExistingSegments = async (
  root: string,
  segments: string[],
): Promise<string> => {
  let current = root;
  for (const segment of segments) {
    current = path.join(current, segment);
    try {
      const stat = await fsp.lstat(current);
      if (stat.isSymbolicLink()) {
        throw new FsStoragePathError(
          'fs.storage.symlink',
          '路径包含符号链接，已拒绝',
        );
      }
    } catch (error) {
      const err = error as NodeJS.ErrnoException;
      if (err instanceof FsStoragePathError) {
        throw error;
      }
      if (err.code === 'ENOENT') {
        return current;
      }
      throw error;
    }
  }
  return current;
};

/**
 * 解析必须已存在的路径
 * @param root 根目录
 * @param userPath 相对路径
 * @returns 绝对路径
 */
export const resolveStoragePath = async (
  root: string,
  userPath: string,
): Promise<string> => {
  const segments = userPath === '' ? [] : validateStoragePath(userPath);
  const joined = path.join(root, ...segments);
  if (!isInsideRoot(root, joined)) {
    throw new FsStoragePathError(
      'fs.storage.path_outside_root',
      '路径不合法：超出插件存储根目录',
    );
  }
  const found = await walkExistingSegments(root, segments);
  if (found !== joined) {
    try {
      await fsp.lstat(found);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw new FsStoragePathError(
          'fs.storage.not_found',
          '路径不存在',
        );
      }
      throw error;
    }
  }
  let realRoot: string;
  let realTarget: string;
  try {
    [realRoot, realTarget] = await Promise.all([
      fsp.realpath(root),
      fsp.realpath(joined),
    ]);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new FsStoragePathError('fs.storage.not_found', '路径不存在');
    }
    throw error;
  }
  if (!isInsideRoot(realRoot, realTarget)) {
    throw new FsStoragePathError(
      'fs.storage.path_outside_root',
      '路径不合法：解析后超出插件存储根目录',
    );
  }
  return realTarget;
};

/**
 * 解析允许尚不存在的写入路径
 * @param root 根目录
 * @param userPath 相对路径
 * @returns 绝对路径
 */
export const resolveStorageWritePath = async (
  root: string,
  userPath: string,
): Promise<string> => {
  const segments = validateStoragePath(userPath);
  const joined = path.join(root, ...segments);
  if (!isInsideRoot(root, joined)) {
    throw new FsStoragePathError(
      'fs.storage.path_outside_root',
      '路径不合法：超出插件存储根目录',
    );
  }
  await walkExistingSegments(root, segments);
  return path.resolve(joined);
};
