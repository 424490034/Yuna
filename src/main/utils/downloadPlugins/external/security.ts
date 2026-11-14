import { resolve, sep } from 'node:path';

/** 单包最大归档字节数 */
export const MAX_ARCHIVE_BYTES = 32 * 1024 * 1024;

/** 单包最大文件条目数 */
export const MAX_ENTRY_COUNT = 256;

/** 单包解压后最大总字节数 */
export const MAX_TOTAL_BYTES = 12 * 1024 * 1024;

/** 单文件最大字节数 */
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** 最大目录深度 */
export const MAX_ENTRY_DEPTH = 8;

/** 清单文件最大字节数 */
export const MAX_MANIFEST_BYTES = 256 * 1024;

/** 规范化包内相对路径 */
export const normalizeEntryPath = (raw: string): string => {
  if (!raw || raw.includes('\0')) {
    throw new Error('插件包条目路径为空或包含非法字符');
  }
  const normalized = raw.replace(/\\/g, '/');
  if (normalized.startsWith('/') || /^[a-zA-Z]:\//.test(normalized)) {
    throw new Error(`插件包条目使用绝对路径：${raw}`);
  }
  const segments = normalized.split('/');
  const result: string[] = [];
  for (const segment of segments) {
    if (!segment || segment === '.') {
      continue;
    }
    if (segment === '..') {
      throw new Error(`插件包条目存在路径穿越：${raw}`);
    }
    result.push(segment);
  }
  if (result.length === 0) {
    throw new Error(`插件包条目路径无效：${raw}`);
  }
  if (result.length > MAX_ENTRY_DEPTH) {
    throw new Error(`插件包条目层级过深：${raw}`);
  }
  return result.join('/');
};

/** 解析包内目标路径并确认位于根目录内 */
export const resolveInside = (root: string, relativePath: string): string => {
  const base = resolve(root);
  const target = resolve(base, relativePath);
  if (target !== base && !target.startsWith(`${base}${sep}`)) {
    throw new Error(`插件包目标路径越界：${relativePath}`);
  }
  return target;
};
