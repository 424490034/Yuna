import { basename } from 'node:path';
import { LogicFuncProps } from '../../../router';
import { Aria2Application } from '../../../../aria2/Aria2Application';
import { aria2Logger } from '../../../../logger';
import { getAria2HistoryStore } from '../../../../aria2/storage/Aria2HistoryStore';
import { collectReAddUris } from '../../../../aria2/utils/btTask';

/**
 * 获取任务重试预填数据请求
 */
export interface GetTaskRequestPrefillRequest {
  /** 任务 GID */
  gid: string;
}

/**
 * 任务重试预填数据
 */
export interface TaskRequestPrefill {
  /** 原始下载地址 */
  url: string;
  /** 下载目录 */
  dir: string;
  /** 文件名 */
  filename: string;
  /** 分片连接数 */
  split: number | null;
  /** 请求头列表 */
  header: string[];
  /** 代理地址 */
  proxy: string | null;
  /** User-Agent */
  userAgent: string | null;
  /** Referer */
  referer: string | null;
}

/** 任务状态中用于预填的字段 */
interface TaskPrefillStatus {
  /** 任务状态 */
  status?: string;
  /** 下载目录 */
  dir?: string;
  /** 文件列表 */
  files?: Array<{ path: string }>;
}

type GetTaskRequestPrefillProps = LogicFuncProps<
  GetTaskRequestPrefillRequest,
  TaskRequestPrefill
>;

/**
 * 读取字符串选项
 * @param value 原始选项值
 * @returns 去空白后的字符串
 */
const readString = (value: unknown): string =>
  typeof value === 'string' ? value.trim() : '';

/**
 * 解析请求头选项
 * @param value 原始 header 选项
 * @returns 请求头列表
 */
export const readHeaderLines = (value: unknown): string[] => {
  if (Array.isArray(value)) {
    return value
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  const text = readString(value);
  return text
    ? text
        .split('\n')
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
};

/**
 * 从请求头列表中读取指定头部
 * @param headers 请求头列表
 * @param name 头部名称
 * @returns 头部值
 */
const readHeaderValue = (headers: string[], name: string): string | null => {
  const prefix = `${name.toLowerCase()}:`;
  const line = headers.find((item) => item.toLowerCase().startsWith(prefix));
  return line ? line.slice(prefix.length).trim() : null;
};

/**
 * 读取代理选项，兼容驼峰与 kebab-case
 * @param options 任务选项
 * @returns 代理地址
 */
const readProxy = (options: Record<string, unknown>): string | null => {
  const candidates = [
    options.allProxy,
    options['all-proxy'],
    options.httpProxy,
    options['http-proxy'],
  ];
  for (const candidate of candidates) {
    const value = readString(candidate);
    if (value) {
      return value;
    }
  }
  return null;
};

/**
 * 获取任务重试预填数据
 * 汇总 URL、目录、文件名、分片、请求头与代理信息
 */
export default async function getTaskRequestPrefill({
  requestBody,
}: GetTaskRequestPrefillProps): Promise<TaskRequestPrefill> {
  const { gid } = requestBody.body;
  if (!gid) {
    throw new Error('任务 GID 不能为空');
  }

  const client = Aria2Application.engineClient;
  if (!client) {
    throw new Error('Aria2 引擎客户端未初始化');
  }

  aria2Logger.info('[Aria2-Server] 获取任务重试预填数据:', gid);

  // 读取任务文件与原始选项
  const task = (await client.fetchTaskItem({
    gid,
    keys: ['status', 'dir', 'files'],
  })) as TaskPrefillStatus | undefined;
  if (!task) {
    throw new Error('未找到任务');
  }
  const options = ((await client.getOption({ gid })) ?? {}) as Record<
    string,
    unknown
  >;

  // 引擎可能已清理 URI，失败时回退到历史缓存
  let taskUris: Array<Array<{ uri?: string }>> = [];
  try {
    taskUris =
      ((await client.getTaskUris({ gid })) as
        | Array<Array<{ uri?: string }>>
        | undefined) ?? [];
  } catch (err) {
    aria2Logger.warn(
      '[Aria2-Server] 读取任务 URI 失败:',
      (err as Error).message,
    );
  }
  const uris = collectReAddUris(taskUris, task.files ?? []);
  getAria2HistoryStore()
    .queryTaskUris(gid)
    .forEach((uri) => {
      if (!uris.includes(uri)) {
        uris.push(uri);
      }
    });

  const headers = readHeaderLines(options.header);
  const splitText = readString(options.split);
  const splitValue = Number.parseInt(splitText, 10);
  const filename =
    readString(options.out) || basename(task.files?.[0]?.path ?? '');

  return {
    url: uris[0] ?? '',
    dir: readString(options.dir) || (task.dir ?? ''),
    filename,
    split: Number.isFinite(splitValue) ? splitValue : null,
    header: headers,
    proxy: readProxy(options),
    userAgent:
      readString(options.userAgent) ||
      readString(options['user-agent']) ||
      readHeaderValue(headers, 'user-agent'),
    referer:
      readString(options.referer) || readHeaderValue(headers, 'referer'),
  };
}
