import type { TaskRequestPrefill } from '../../../../apis/aria2/query';
import type { TaskPrefillInput } from './types';

/** 需要单独映射到表单字段的请求头 */
const CORE_HEADERS = new Set([
  'user-agent',
  'referer',
  'cookie',
  'authorization',
]);

/**
 * 从请求头列表读取指定请求头
 * @param headers 请求头列表
 * @param name 请求头名称
 * @returns 请求头值
 */
const readHeader = (headers: string[], name: string): string | undefined => {
  const prefix = `${name.toLowerCase()}:`;
  const line = headers.find((item) =>
    item.toLowerCase().startsWith(prefix),
  );
  if (!line) {
    return undefined;
  }
  const value = line.slice(prefix.length).trim();
  return value || undefined;
};

/**
 * 判断请求头是否属于核心字段
 * @param line 请求头行
 * @returns 是否为核心字段
 */
const isCoreHeader = (line: string): boolean => {
  const name = line.split(':')[0]?.trim().toLowerCase() ?? '';
  return CORE_HEADERS.has(name);
};

/**
 * 将后端预填数据转换为新建任务表单预填数据
 * 核心请求头拆分为独立字段，其余请求头保留为自定义 Header
 * @param source 后端预填数据
 * @returns 表单预填数据
 */
export const buildTaskPrefill = (
  source: TaskRequestPrefill,
): TaskPrefillInput => {
  const headers = source.header ?? [];
  const customHeaders = headers.filter((line) => !isCoreHeader(line));
  return {
    url: source.url,
    dir: source.dir || undefined,
    filename: source.filename || undefined,
    split: source.split ?? undefined,
    userAgent: source.userAgent ?? readHeader(headers, 'user-agent'),
    referer: source.referer ?? readHeader(headers, 'referer'),
    allProxy: source.proxy ?? undefined,
    cookie: readHeader(headers, 'cookie'),
    authorization: readHeader(headers, 'authorization'),
    headers: customHeaders.length > 0 ? customHeaders.join('\n') : undefined,
  };
};
