import path from 'node:path';
import { LIMITS } from './constants';
import { BridgeError } from './errors';
import {
  assertMediaPolicy,
  buildSafeHeaderLines,
  deriveMediaFilename,
  normalizeMediaInfo,
} from './mediaPolicy';
import {
  assertSafeDownloadUrl,
  sanitizeFilename,
  sanitizeReferer,
  sanitizeUserAgent,
  type HostResolver,
} from './security';
import type {
  DownloadMediaInfo,
  DownloadSubmitRequest,
  DownloadSubmitResult,
} from './types';
import { Aria2Application } from '../aria2/Aria2Application';
import { getAria2HistoryStore } from '../aria2/storage/Aria2HistoryStore';
import { isSameDownloadUri } from '../aria2/task/uriDuplicate';
import { getSharedMediaDownloader } from './mediaDownload';
import { publishTaskNotice } from '../aria2/notice/aria2TaskNoticeSink';

/** 写入浏览器任务接收通知 */
const publishReceivedNotification = (
  taskId: string,
  filename: string | undefined,
): void => {
  publishTaskNotice({
    category: 'task-add',
    severity: 'info',
    title: `已接收下载：${filename ?? '下载任务'}`,
    body: '',
    gid: taskId,
  });
};

/** 构建结果 */
export interface BuiltDownloadRequest {
  /** 下载地址 */
  url: string;
  /** 输出文件名 */
  outs?: string[];
  /** 白名单引擎选项 */
  options: Record<string, string | string[]>;
  /** 是否携带 Cookie */
  hasCookies: boolean;
  /** 媒体流识别信息 */
  media?: DownloadMediaInfo;
}

/** 提交器依赖 */
export interface DownloadSubmitterDeps {
  /** 默认保存目录 */
  getDefaultDir?: () => string | undefined;
  /** 主机解析函数 */
  resolveHost?: HostResolver;
  /** 是否允许私网地址（仅显式配置开启） */
  allowPrivateHosts?: boolean;
}

/** 下载提交器 */
export interface DownloadSubmitter {
  /**
   * 提交下载任务
   * @param payload 扩展提交内容
   * @returns 任务 GID
   */
  submit(payload: DownloadSubmitRequest): Promise<DownloadSubmitResult>;
}

/** Cookie 名称表达式 */
const COOKIE_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/**
 * 构建安全的 Cookie 请求头
 * @param cookies 原始 Cookie 列表
 * @returns Cookie 头文本
 */
const buildCookieHeader = (cookies: unknown): string | undefined => {
  if (cookies === undefined) {
    return undefined;
  }
  if (!Array.isArray(cookies)) {
    throw new BridgeError('invalid-url', 'Cookie 数据格式不合法', 400);
  }
  if (cookies.length > LIMITS.cookieCount) {
    throw new BridgeError('invalid-url', 'Cookie 数量超出限制', 400);
  }
  const parts: string[] = [];
  for (const item of cookies) {
    if (!item || typeof item !== 'object') {
      continue;
    }
    const record = item as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name : '';
    const value = typeof record.value === 'string' ? record.value : '';
    if (!COOKIE_NAME_PATTERN.test(name) || value.length > 4096) {
      continue;
    }
    if (/[;\r\n]/.test(value)) {
      continue;
    }
    parts.push(`${name}=${value}`);
  }
  if (parts.length === 0) {
    return undefined;
  }
  const header = parts.join('; ');
  if (header.length > LIMITS.cookieHeader) {
    throw new BridgeError('invalid-url', 'Cookie 内容超出限制', 400);
  }
  return header;
};

/**
 * 构建下载请求（仅白名单字段与白名单引擎选项）
 * @param payload 扩展提交内容
 * @param deps 依赖
 * @returns 构建结果
 */
export const buildAria2Request = async (
  payload: DownloadSubmitRequest,
  deps: DownloadSubmitterDeps = {},
): Promise<BuiltDownloadRequest> => {
  if (!payload || typeof payload !== 'object') {
    throw new BridgeError('invalid-url', '下载请求格式不合法', 400);
  }
  const url = await assertSafeDownloadUrl(payload.url, {
    resolveHost: deps.resolveHost,
    allowPrivateHosts: deps.allowPrivateHosts,
  });
  const media = normalizeMediaInfo(payload.media);
  assertMediaPolicy(url.toString(), media);
  const filename =
    sanitizeFilename(payload.filename) ?? deriveMediaFilename(url.toString(), media);
  const referer = sanitizeReferer(payload.referrer);
  const userAgent = sanitizeUserAgent(payload.userAgent);
  const cookieHeader = buildCookieHeader(payload.cookies);
  const headerLines = buildSafeHeaderLines(payload.headers).filter(
    (line) => !(referer && line.toLowerCase().startsWith('referer:')),
  );

  const options: Record<string, string | string[]> = {};
  const defaultDir = deps.getDefaultDir?.();
  if (defaultDir) {
    options.dir = defaultDir;
  }
  if (referer) {
    options.referer = referer;
  }
  if (userAgent) {
    options['user-agent'] = userAgent;
  }
  if (cookieHeader) {
    headerLines.push(`Cookie: ${cookieHeader}`);
  }
  if (headerLines.length > 0) {
    options.header = headerLines;
  }

  return {
    url: url.toString(),
    outs: filename ? [filename] : undefined,
    options,
    hasCookies: Boolean(cookieHeader),
    media,
  };
};

/**
 * 读取字符串选项
 * @param value 选项值
 * @returns 字符串或 undefined
 */
const readOptionString = (
  value: string | string[] | undefined,
): string | undefined => (typeof value === 'string' ? value : undefined);

/**
 * 将 aria2 请求头行转为对象
 * @param value 请求头行
 * @returns 请求头对象
 */
const parseHeaderLines = (
  value: string | string[] | undefined,
): Record<string, string> | undefined => {
  const lines = Array.isArray(value) ? value : value ? [value] : [];
  const result: Record<string, string> = {};
  for (const line of lines) {
    const separator = line.indexOf(':');
    if (separator <= 0) {
      continue;
    }
    const name = line.slice(0, separator).trim();
    const headerValue = line.slice(separator + 1).trim();
    if (name && headerValue) {
      result[name] = headerValue;
    }
  }
  return Object.keys(result).length > 0 ? result : undefined;
};

/**
 * 按下载地址查找已存在的任务
 * @param uri 规范化下载地址
 * @returns 命中任务标识；未命中返回 null
 */
const findExistingTaskIdByUri = (uri: string): string | null => {
  try {
    const store = getAria2HistoryStore() as {
      findTaskGidsByUri?: (value: string) => string[];
    };
    const finder = store.findTaskGidsByUri;
    if (typeof finder !== 'function') {
      return null;
    }
    const matches = finder.call(store, uri);
    return Array.isArray(matches) && matches.length > 0 ? matches[0] : null;
  } catch {
    return null;
  }
};

/** 引擎文件项 */
interface EngineFileEntry {
  /** 文件完整路径 */
  path?: string;
}

/**
 * 查询既有任务的真实保存路径
 * @param gid 既有任务标识
 * @returns 真实保存路径；查询不到时返回空字符串
 */
const resolveExistingTaskSavePath = async (gid: string): Promise<string> => {
  try {
    const engine = Aria2Application.engineClient;
    if (!engine?.getTaskFiles) {
      return '';
    }
    const files: unknown = await engine.getTaskFiles({ gid });
    const first = Array.isArray(files)
      ? (files[0] as EngineFileEntry | undefined)
      : undefined;
    if (first && typeof first.path === 'string' && first.path) {
      return first.path;
    }
    return '';
  } catch {
    // 引擎查询失败时退回调用方拼接路径
    return '';
  }
};

/**
 * 创建基于 aria2 引擎的提交器
 * @param deps 依赖
 * @returns 提交器
 */
export const createAria2Submitter = (
  deps: DownloadSubmitterDeps = {},
): DownloadSubmitter => {
  const getDefaultDir =
    deps.getDefaultDir ??
    (() => {
      const configured = Aria2Application.configManager?.getSystemConfig('dir');
      return typeof configured === 'string' ? configured : undefined;
    });
  const mediaDownloader = getSharedMediaDownloader();

  return {
    async submit(payload: DownloadSubmitRequest): Promise<DownloadSubmitResult> {
      const built = await buildAria2Request(payload, {
        getDefaultDir,
        resolveHost: deps.resolveHost,
        allowPrivateHosts: deps.allowPrivateHosts,
      });
      if (!built.media) {
        // 同一地址已有任务（含已完成）时复用，避免浏览器重复触发造成重下
        const existingTaskId = findExistingTaskIdByUri(built.url);
        if (existingTaskId) {
          // 优先返回既有任务的真实保存路径，避免拼接路径与实际输出不一致导致前端等待挂起
          const realPath = await resolveExistingTaskSavePath(existingTaskId);
          if (realPath) {
            return {
              taskId: existingTaskId,
              duplicate: true,
              savePath: realPath,
              filename: path.basename(realPath),
            };
          }
          const filename = built.outs?.[0];
          const dir = readOptionString(built.options.dir) ?? getDefaultDir();
          return {
            taskId: existingTaskId,
            duplicate: true,
            ...(filename ? { filename } : {}),
            ...(dir && filename ? { savePath: path.join(dir, filename) } : {}),
          };
        }
      }
      if (built.media) {
        // 媒体清单地址相同同样视为重复提交，重启后依旧生效
        const existingMedia = mediaDownloader
          .list()
          .find(
            (task) =>
              task.status !== 'cancelled' &&
              isSameDownloadUri(task.url, built.url),
          );
        if (existingMedia) {
          return {
            taskId: existingMedia.id,
            duplicate: true,
            savePath: existingMedia.outputPath,
            filename: existingMedia.filename,
          };
        }
        const dir = readOptionString(built.options.dir) ?? getDefaultDir();
        if (!dir) {
          throw new BridgeError('protocol', '缺少媒体下载目录', 400);
        }
        const task = await mediaDownloader.start({
          url: built.url,
          dir,
          filename: built.outs?.[0],
          referrer: readOptionString(built.options.referer),
          userAgent: readOptionString(built.options['user-agent']),
          headers: parseHeaderLines(built.options.header),
          media: built.media,
        });
        return {
          taskId: task.id,
          duplicate: false,
          savePath: task.outputPath,
          filename: task.filename,
        };
      }
      const engine = Aria2Application.engineClient;
      if (!engine) {
        throw new BridgeError('engine-unavailable', '下载引擎尚未初始化', 503);
      }
      const gids = await engine.addUri({
        uris: [built.url],
        outs: built.outs,
        options: built.options,
      });
      const taskId = gids[0] ?? '';
      if (!taskId) {
        throw new BridgeError('engine-unavailable', '下载任务创建失败', 503);
      }
      try {
        getAria2HistoryStore().upsertTaskUris([{ gid: taskId, uris: [built.url] }]);
      } catch {
        // 历史记录失败不影响任务创建
      }
      const filename = built.outs?.[0];
      const dir = readOptionString(built.options.dir) ?? getDefaultDir();
      // 浏览器提交成功即写入接收通知，后续监控轮询会按 sourceKey 去重
      publishReceivedNotification(taskId, filename);
      return {
        taskId,
        duplicate: false,
        ...(filename ? { filename } : {}),
        ...(dir && filename ? { savePath: path.join(dir, filename) } : {}),
      };
    },
  };
};
