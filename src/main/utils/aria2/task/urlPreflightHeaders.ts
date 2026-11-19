import fs from 'node:fs/promises';
import path from 'node:path';
import { sanitizeFilename } from '../../downloadBridge/urlPolicy';
import type { UrlPreflightConflict } from './urlPreflightTypes';

/** 读取响应头类型 */
export interface HeaderReader {
  /** 读取响应头 */
  get(name: string): string | null;
}

/**
 * 解析响应头中的内容长度
 * @param headers 响应头
 * @returns 内容长度
 */
export const parseContentLength = (
  headers: HeaderReader,
): number | undefined => {
  const raw = headers.get('content-length');
  if (!raw) {
    return undefined;
  }
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) && value >= 0 ? value : undefined;
};

/**
 * 解析分段响应中的完整长度
 * @param value Content-Range 响应头
 * @returns 完整长度
 */
export const parseContentRangeTotal = (
  value: string | null | undefined,
): number | undefined => {
  if (!value) {
    return undefined;
  }
  const matched = /\/(\d+)\s*$/.exec(value);
  if (!matched) {
    return undefined;
  }
  const total = Number.parseInt(matched[1], 10);
  return Number.isFinite(total) && total >= 0 ? total : undefined;
};

/**
 * 解析 Content-Disposition 中的文件名
 * @param value 响应头原文
 * @returns 安全文件名
 */
export const parseContentDispositionFilename = (
  value: string | null | undefined,
): string | undefined => {
  const header = (value ?? '').trim();
  if (!header) {
    return undefined;
  }
  const extended = /filename\*\s*=\s*([^;]+)/i.exec(header);
  if (extended) {
    const raw = extended[1].trim().replace(/^["']|["']$/g, '');
    const parts = raw.split("'");
    if (parts.length >= 3) {
      try {
        // 优先按 RFC 5987 解码非 ASCII 文件名
        return sanitizeFilename(
          decodeURIComponent(parts.slice(2).join("'")),
        );
      } catch {
        // 编码非法时回退原始文本
      }
    }
    return sanitizeFilename(raw);
  }
  const quoted = /filename\s*=\s*"([^"]*)"/i.exec(header);
  if (quoted) {
    return sanitizeFilename(quoted[1]);
  }
  const bare = /filename\s*=\s*([^;]+)/i.exec(header);
  return bare ? sanitizeFilename(bare[1].trim()) : undefined;
};

/**
 * 提取来源文件名
 * 响应头优先，缺失时回退最终地址的路径名
 * @param finalUrl 最终地址
 * @param contentDisposition Content-Disposition 响应头
 * @returns 安全文件名
 */
export const resolveSourceFilename = (
  finalUrl: string,
  contentDisposition?: string | null,
): string | undefined => {
  const fromHeader = parseContentDispositionFilename(contentDisposition);
  if (fromHeader) {
    return fromHeader;
  }
  try {
    const pathname = new URL(finalUrl).pathname;
    const lastSegment = pathname.split('/').filter(Boolean).pop() ?? '';
    return sanitizeFilename(decodeURIComponent(lastSegment));
  } catch {
    return undefined;
  }
};

/**
 * 规范化最终文件名，拒绝路径分隔符与空值
 * @param value 原始文件名
 * @param fallback 兜底名称
 * @returns 安全文件名
 */
export const normalizeOutputFilename = (
  value: string | undefined,
  fallback = 'download',
): string => {
  const base = path.basename((value ?? '').replace(/\\/g, '/')).trim();
  return sanitizeFilename(base) ?? fallback;
};

/**
 * 判断路径是否位于目录内
 * @param parent 父目录
 * @param child 子路径
 * @returns 是否在目录内
 */
const isPathInside = (parent: string, child: string): boolean => {
  const relative = path.relative(path.resolve(parent), path.resolve(child));
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
};

/**
 * 判断文件是否已存在
 * @param target 目标路径
 * @returns 是否存在
 */
const fileExists = async (target: string): Promise<boolean> => {
  try {
    await fs.lstat(target);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return false;
    }
    return false;
  }
};

/**
 * 生成可用的自动改名文件名
 * @param dir 目标目录
 * @param filename 原始文件名
 * @returns 可用文件名
 */
export const suggestAvailableFilename = async (
  dir: string,
  filename: string,
): Promise<string> => {
  const extension = path.extname(filename);
  const base = extension
    ? filename.slice(0, filename.length - extension.length)
    : filename;
  for (let index = 1; index <= 1000; index += 1) {
    const candidate = `${base} (${index})${extension}`;
    if (!(await fileExists(path.join(dir, candidate)))) {
      return candidate;
    }
  }
  return `${base} (${Date.now()})${extension}`;
};

/**
 * 检查目标目录中的同名文件冲突
 * @param dir 已校验的目标目录
 * @param filename 最终文件名
 * @returns 冲突信息或 null
 */
export const findOutputConflict = async (
  dir: string,
  filename: string,
): Promise<UrlPreflightConflict | null> => {
  const root = path.resolve(dir);
  const target = path.resolve(root, filename);
  if (!isPathInside(root, target)) {
    return null;
  }
  if (!(await fileExists(target))) {
    return null;
  }
  return {
    existingPath: target,
    suggestedFilename: await suggestAvailableFilename(root, filename),
  };
};
