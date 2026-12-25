/**
 * knowledgeProjectPathCore — 项目工作区路径规范化与比较键纯函数
 */
import path from 'node:path';

/**
 * 规范化项目路径：绝对路径 + 正斜杠 + 去除多余末尾分隔符
 * @param raw 原始路径输入
 * @returns 规范化路径；非法/相对路径返回空串
 */
export function normalizeProjectPath(raw: string | undefined): string {
  // info 空值或非绝对路径直接拒绝
  const trimmed = (raw ?? '').trim();
  if (!trimmed || !path.isAbsolute(trimmed)) {
    return '';
  }
  // info 统一分隔符与点段
  let resolved = path.resolve(trimmed).replace(/\\/gu, '/');
  // info 去掉末尾斜杠（Windows 盘符根除外）
  if (resolved.length > 1 && resolved.endsWith('/') && !/^[A-Za-z]:\/$/u.test(resolved)) {
    resolved = resolved.replace(/\/+$/u, '');
  }
  return resolved;
}

/**
 * 项目路径比较键：Windows 不区分大小写，POSIX 区分
 * @param raw 路径
 * @returns 比较键（非法路径为空串）
 */
export function projectPathKey(raw: string | undefined): string {
  const normalized = normalizeProjectPath(raw);
  if (!normalized) {
    return '';
  }
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}
