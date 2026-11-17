import path from 'node:path';
import type { LogicFuncProps } from '../../../router';
import {
  getSharedMediaDownloader,
  type MediaDownloadTask,
} from '../../../../downloadBridge/mediaDownload';
import { BridgeError } from '../../../../downloadBridge/errors';
import { getFfmpegPath } from '../../../../node/ffmpeg';

/** 媒体类型 */
export type CreateMediaKind = 'hls' | 'dash';

/** 应用内创建媒体下载请求 */
export interface CreateMediaDownloadRequest {
  /** 媒体清单地址 */
  url: string;
  /** 输出目录 */
  dir: string;
  /** 媒体类型，缺省时按扩展名识别 */
  kind?: CreateMediaKind;
  /** 建议文件名 */
  filename?: string;
  /** 来源页面 */
  referrer?: string;
  /** User-Agent */
  userAgent?: string;
  /** 附加请求头 */
  headers?: Record<string, string>;
}

/** 应用内创建媒体下载响应 */
export interface CreateMediaDownloadResponse {
  /** 创建或命中的任务 */
  task: MediaDownloadTask;
  /** 最新任务列表 */
  tasks: MediaDownloadTask[];
  /** 是否命中已有活动任务 */
  duplicated: boolean;
}

/** 媒体清单地址最大长度 */
const MAX_URL_LENGTH = 4096;

/** 输出目录最大长度 */
const MAX_DIR_LENGTH = 2048;

/** 建议文件名最大长度 */
const MAX_FILENAME_LENGTH = 255;

/** 请求头名称最大长度 */
const MAX_HEADER_NAME_LENGTH = 128;

/** 请求头值最大长度 */
const MAX_HEADER_VALUE_LENGTH = 2048;

/** 最多透传的请求头数量 */
const MAX_HEADERS = 32;

/** 活动中的媒体任务状态 */
const ACTIVE_STATUSES = new Set<MediaDownloadTask['status']>([
  'queued',
  'downloading',
  'paused',
]);

/**
 * 校验并解析 http/https 媒体地址
 * @param value 原始地址
 * @returns 解析后的地址
 */
const parseHttpUrl = (value: unknown): URL => {
  if (typeof value !== 'string') {
    throw new BridgeError('invalid-url', '媒体链接不合法', 400);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_URL_LENGTH) {
    throw new BridgeError('invalid-url', '媒体链接长度不合法', 400);
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new BridgeError('invalid-url', '媒体链接无法解析', 400);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new BridgeError('invalid-url', '仅支持 http/https 媒体链接', 400);
  }
  if (url.username || url.password) {
    throw new BridgeError('invalid-url', '媒体链接不能携带凭据', 400);
  }
  return url;
};

/**
 * 根据清单扩展名识别媒体类型
 * @param url 媒体地址
 * @returns 媒体类型，无法识别时为 null
 */
export const inferMediaKind = (url: URL): CreateMediaKind | null => {
  const pathname = url.pathname.toLowerCase();
  if (pathname.endsWith('.m3u8')) {
    return 'hls';
  }
  if (pathname.endsWith('.mpd')) {
    return 'dash';
  }
  return null;
};

/**
 * 校验显式传入的媒体类型
 * @param value 原始值
 * @returns 媒体类型
 */
const parseMediaKind = (value: unknown): CreateMediaKind => {
  if (value === 'hls' || value === 'dash') {
    return value;
  }
  throw new BridgeError(
    'media-invalid-request',
    '媒体类型不合法，仅支持 hls/dash',
    400,
  );
};

/**
 * 校验输出目录
 * @param value 原始值
 * @returns 输出目录
 */
const parseOutputDir = (value: unknown): string => {
  if (typeof value !== 'string') {
    throw new BridgeError('media-invalid-request', '请选择媒体保存目录', 400);
  }
  const trimmed = value.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_DIR_LENGTH ||
    trimmed.includes('\0')
  ) {
    throw new BridgeError('media-invalid-request', '媒体保存目录不合法', 400);
  }
  return trimmed;
};

/**
 * 读取可选文本字段
 * @param value 原始值
 * @param maxLength 最大长度
 * @param label 字段名称
 * @returns 清洗后的文本
 */
const readOptionalText = (
  value: unknown,
  maxLength: number,
  label: string,
): string | undefined => {
  if (value === undefined || value === null || value === '') {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new BridgeError('media-invalid-request', `${label}不合法`, 400);
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > maxLength) {
    throw new BridgeError('media-invalid-request', `${label}不合法`, 400);
  }
  return trimmed;
};

/**
 * 读取并清洗附加请求头
 * @param value 原始值
 * @returns 请求头，空对象时为 undefined
 */
const parseHeaders = (
  value: unknown,
): Record<string, string> | undefined => {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    throw new BridgeError('media-invalid-request', '请求头格式不合法', 400);
  }
  const headers: Record<string, string> = {};
  for (const [name, rawValue] of Object.entries(
    value as Record<string, unknown>,
  )) {
    if (Object.keys(headers).length >= MAX_HEADERS) {
      break;
    }
    if (
      !name ||
      name.length > MAX_HEADER_NAME_LENGTH ||
      /[\r\n]/.test(name) ||
      typeof rawValue !== 'string' ||
      rawValue.length > MAX_HEADER_VALUE_LENGTH ||
      /[\r\n]/.test(rawValue)
    ) {
      continue;
    }
    headers[name] = rawValue;
  }
  return Object.keys(headers).length > 0 ? headers : undefined;
};

/**
 * 查找同地址同目录的活动媒体任务
 * @param url 媒体地址
 * @param dir 输出目录
 * @returns 命中的任务
 */
const findActiveDuplicate = (
  url: string,
  dir: string,
): MediaDownloadTask | undefined => {
  const resolvedDir = path.resolve(dir);
  return getSharedMediaDownloader()
    .list()
    .find(
      (task) =>
        task.url === url &&
        ACTIVE_STATUSES.has(task.status) &&
        path.resolve(path.dirname(task.outputPath)) === resolvedDir,
    );
};

/**
 * 创建应用内媒体下载任务
 * @param props 路由参数
 * @returns 创建结果
 */
export const createMediaDownload = async (
  props: LogicFuncProps<
    CreateMediaDownloadRequest,
    CreateMediaDownloadResponse
  >,
): Promise<CreateMediaDownloadResponse> => {
  const body = props.requestBody.body;
  if (!body || typeof body !== 'object') {
    throw new BridgeError('media-invalid-request', '媒体请求不合法', 400);
  }
  const url = parseHttpUrl(body.url);
  const dir = parseOutputDir(body.dir);
  const kind =
    body.kind === undefined || body.kind === null
      ? inferMediaKind(url)
      : parseMediaKind(body.kind);
  if (!kind) {
    throw new BridgeError(
      'media-invalid-request',
      '媒体类型无法识别，请提供 .m3u8 或 .mpd 链接',
      400,
    );
  }
  const filename = readOptionalText(
    body.filename,
    MAX_FILENAME_LENGTH,
    '媒体文件名',
  );
  const referrer = readOptionalText(body.referrer, MAX_URL_LENGTH, '来源页面');
  const userAgent = readOptionalText(
    body.userAgent,
    MAX_HEADER_VALUE_LENGTH,
    'User-Agent',
  );
  const headers = parseHeaders(body.headers);
  const normalizedUrl = url.toString();
  const downloader = getSharedMediaDownloader();
  const duplicate = findActiveDuplicate(normalizedUrl, dir);
  if (duplicate) {
    return {
      task: duplicate,
      tasks: downloader.list(),
      duplicated: true,
    };
  }
  if (!getFfmpegPath().available) {
    throw new BridgeError(
      'engine-unavailable',
      'FFmpeg 不可用，请先安装或在媒体工具中配置 FFmpeg',
      400,
    );
  }
  const task = await downloader.start({
    url: normalizedUrl,
    dir,
    filename,
    referrer,
    userAgent,
    headers,
    media: { kind },
  });
  return {
    task,
    tasks: downloader.list(),
    duplicated: false,
  };
};
