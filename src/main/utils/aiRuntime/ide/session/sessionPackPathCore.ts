/**
 * 会话包路径安全核心
 *
 * 口径：
 * - 包内 ref/cwd 只接受相对路径，统一斜杠并去掉空段与当前目录段；
 * - 拒绝绝对路径、盘符路径、UNC 路径与任意 .. 穿越段；
 * - 包文件落点必须位于导出目录内，文件名不允许携带分隔符。
 */

import path from 'node:path';

import { SessionPackError } from './sessionPackTypes';

/** 盘符路径匹配（C:/ 或 C:） */
const DRIVE_RE = /^[A-Za-z]:/;

/** 包文件扩展名 */
const PACK_EXTENSION = '.ypack';

/** tar 归档扩展名 */
const ARCHIVE_EXTENSION = '.tar';

/** 抛出路径安全错误 */
function unsafePath(message: string): never {
  throw new SessionPackError('UNSAFE_PATH', message);
}

/**
 * 规整包内相对路径
 *
 * @param value 原始路径
 * @param field 字段名（用于错误提示）
 * @returns 斜杠分隔的相对路径
 */
export function normalizeSessionPackPath(value: string, field: string): string {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) {
    return unsafePath(`${field} 不能为空`);
  }
  if (raw.includes('\0')) {
    return unsafePath(`${field} 包含非法字符`);
  }
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.startsWith('/') || DRIVE_RE.test(normalized)) {
    return unsafePath(`${field} 不允许绝对路径：${raw}`);
  }
  const segments: string[] = [];
  for (const segment of normalized.split('/')) {
    if (segment === '' || segment === '.') {
      continue;
    }
    if (segment === '..') {
      return unsafePath(`${field} 不允许路径穿越：${raw}`);
    }
    segments.push(segment);
  }
  if (segments.length === 0) {
    return unsafePath(`${field} 不能为空`);
  }
  return segments.join('/');
}

/**
 * 规整包文件名
 *
 * @param fileName 原始文件名
 * @returns 仅含文件名的 .ypack 名称
 */
export function normalizeSessionPackFileName(fileName: string): string {
  const raw = typeof fileName === 'string' ? fileName.trim() : '';
  if (!raw) {
    return unsafePath('包文件名不能为空');
  }
  if (raw.includes('\0') || raw.includes('/') || raw.includes('\\') || raw.includes('..')) {
    return unsafePath(`包文件名非法：${raw}`);
  }
  if (!raw.toLowerCase().endsWith(PACK_EXTENSION)) {
    return unsafePath(`包文件名必须为 ${PACK_EXTENSION}：${raw}`);
  }
  return raw;
}

/**
 * 规整 tar 归档文件名
 *
 * @param fileName 原始文件名
 * @returns 仅含文件名的 .tar 名称
 */
export function normalizeSessionArchiveFileName(fileName: string): string {
  const raw = typeof fileName === 'string' ? fileName.trim() : '';
  if (!raw) {
    return unsafePath('归档文件名不能为空');
  }
  if (raw.includes('\0') || raw.includes('/') || raw.includes('\\') || raw.includes('..')) {
    return unsafePath(`归档文件名非法：${raw}`);
  }
  if (!raw.toLowerCase().endsWith(ARCHIVE_EXTENSION)) {
    return unsafePath(`归档文件名必须为 ${ARCHIVE_EXTENSION}：${raw}`);
  }
  return raw;
}

/**
 * 校验目标路径位于指定目录内
 *
 * @param directory 允许目录
 * @param target 目标路径
 * @returns 规范化后的目标绝对路径
 */
export function assertSessionPackPathInside(directory: string, target: string): string {
  const base = path.resolve(directory);
  const resolved = path.resolve(target);
  if (resolved !== base && !resolved.startsWith(`${base}${path.sep}`)) {
    return unsafePath(`包文件越出导出目录：${target}`);
  }
  return resolved;
}

/**
 * 解析包文件落点
 *
 * @param input 导出目录与文件名
 * @returns 目录内的绝对路径
 */
export function resolveSessionPackFile(input: {
  /** 导出目录 */
  directory: string;
  /** 包文件名 */
  fileName: string;
}): string {
  const fileName = normalizeSessionPackFileName(input.fileName);
  const directory = path.resolve(input.directory);
  return assertSessionPackPathInside(directory, path.join(directory, fileName));
}

/**
 * 解析 tar 归档文件落点
 *
 * @param input 归档目录与文件名
 * @returns 目录内的绝对路径
 */
export function resolveSessionArchiveFile(input: {
  /** 归档目录 */
  directory: string;
  /** 归档文件名 */
  fileName: string;
}): string {
  const fileName = normalizeSessionArchiveFileName(input.fileName);
  const directory = path.resolve(input.directory);
  return assertSessionPackPathInside(directory, path.join(directory, fileName));
}
