/**
 * 路径安全校验
 * 防止路径遍历攻击、系统敏感目录访问
 */
import { resolve, normalize } from 'path';
import fs from 'fs';
import type { PathValidationResult } from './types';

/* 系统敏感路径前缀（小写，用于路径段级别前缀匹配） */
const BLOCKED_PREFIXES_LOWER = [
  /* Linux/macOS 系统目录 */
  '/etc', '/proc', '/sys', '/usr', '/bin', '/sbin',
  /* Windows 系统目录 */
  'c:\\windows', 'c:\\program files', 'c:\\program files (x86)',
  'c:\\system volume information',
];

/* 用户敏感目录名（小写，检查路径中任意段是否匹配） */
const BLOCKED_DIR_NAMES_LOWER = [
  '.ssh', '.gnupg', '.aws', '.kube',
];

/* 根目录路径（小写） */
const ROOT_PATHS_LOWER = [
  '/',
  'c:\\', 'd:\\', 'e:\\', 'f:\\',
];

/**
 * 路径安全校验
 * 1. 解析并规范化路径（处理..遍历）
 * 2. 解析真实路径（解析符号链接）
 * 3. 统一小写比较（Windows大小写不敏感）
 * 4. 禁止系统敏感路径
 * 5. 禁止根目录扫描
 */
export function validatePath(folderPath: string): PathValidationResult {
  /* Step 1: 解析并规范化路径 */
  const resolvedPath = resolve(folderPath);
  const normalizedPath = normalize(resolvedPath);

  /* Step 2: 解析真实路径（解析符号链接） */
  let realPath: string;
  try {
    realPath = fs.realpathSync(normalizedPath);
  } catch {
    return { safe: false, reason: '路径无法解析' };
  }

  /* Step 3: 统一为小写比较（Windows大小写不敏感） */
  const lowerRealPath = realPath.toLowerCase();

  /* Step 4: 禁止系统敏感路径（路径段级别匹配，防止/c/etc_passwd误判） */
  const pathSegments = lowerRealPath.split(/[/\\]+/).filter(Boolean);
  if (BLOCKED_PREFIXES_LOWER.some((prefix) => {
    const prefixSegments = prefix.split(/[/\\]+/).filter(Boolean);
    if (prefixSegments.length === 0) {
      return false;
    }
    return prefixSegments.every((seg, index) => pathSegments[index] === seg);
  })) {
    return { safe: false, reason: '不允许扫描系统目录' };
  }

  /* Step 4.5: 禁止用户敏感目录（路径中任意段匹配） */
  if (pathSegments.some((seg) => BLOCKED_DIR_NAMES_LOWER.includes(seg))) {
    return { safe: false, reason: '不允许扫描敏感目录' };
  }

  /* Step 5: 禁止根目录扫描 */
  if (ROOT_PATHS_LOWER.some((root) => lowerRealPath === root)) {
    return { safe: false, reason: '不允许扫描根目录' };
  }

  return { safe: true };
}
