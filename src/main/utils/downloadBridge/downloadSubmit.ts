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
 * 创建基于 aria2 的下载提交器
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

  return {
    async submit(payload: DownloadSubmitRequest): Promise<DownloadSubmitResult> {
      const built = await buildAria2Request(payload, {
        getDefaultDir,
        resolveHost: deps.resolveHost,
      });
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
      return { taskId, duplicate: false };
    },
  };
};
