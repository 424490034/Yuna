import { constants } from 'node:fs';
import { lstat, open } from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { lookup } from 'mime-types';
import { HttpError } from '../../core/errors';

/** 文件处置方式 */
export type NasFileDisposition = 'inline' | 'attachment';

/** 文件响应选项 */
export interface NasFileContentOptions {
  /** 已通过授权校验的文件绝对路径 */
  filePath: string;
  /** 浏览器处置方式 */
  disposition: NasFileDisposition;
}

/** 字节范围 */
export interface NasByteRange {
  /** 起始偏移，含 */
  start: number;
  /** 结束偏移，含 */
  end: number;
}

/** Range 请求头上限，避免解析超长输入 */
const MAX_RANGE_HEADER_LENGTH = 256;

/** 禁止内联渲染的高风险类型 */
const UNSAFE_INLINE_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'image/svg+xml',
  'text/xml',
  'application/xml',
  'text/javascript',
  'application/javascript',
  'application/ecmascript',
]);

/** 允许内联渲染的类型前缀 */
const SAFE_INLINE_PREFIXES = [
  'image/',
  'audio/',
  'video/',
  'text/plain',
  'application/pdf',
];

/**
 * 构造范围错误
 * @param message 错误描述
 * @returns 416 业务错误
 */
const rangeError = (message: string): HttpError =>
  new HttpError(416, 'RANGE_NOT_SATISFIABLE', message);

/**
 * 解析安全的十进制整数
 * @param value 原始文本
 * @returns 整数，非法时为 null
 */
const readSafeInteger = (value: string): number | null => {
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : null;
};

/**
 * 解析单段字节范围
 * 仅支持一段，拒绝多段、越界与无法确认大小的范围
 * @param header Range 请求头
 * @param size 文件大小
 * @returns 范围，未携带时返回 null
 */
export const parseNasByteRange = (
  header: string | undefined,
  size: number,
): NasByteRange | null => {
  if (!header) {
    return null;
  }
  const trimmed = header.trim();
  if (!trimmed || trimmed.length > MAX_RANGE_HEADER_LENGTH) {
    throw rangeError('Range 请求头非法');
  }
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) {
    throw rangeError('仅支持单段 bytes 范围');
  }
  if (!Number.isSafeInteger(size) || size < 0) {
    throw rangeError('文件大小未知');
  }
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') {
    throw rangeError('Range 请求头非法');
  }
  if (size === 0) {
    throw rangeError('空文件不支持范围请求');
  }
  if (rawStart === '') {
    const suffix = readSafeInteger(rawEnd);
    if (suffix === null || suffix <= 0) {
      throw rangeError('Range 请求头非法');
    }
    if (suffix > size) {
      throw rangeError('范围超出文件大小');
    }
    return { start: size - suffix, end: size - 1 };
  }
  const start = readSafeInteger(rawStart);
  if (start === null || start >= size) {
    throw rangeError('范围起点超出文件大小');
  }
  if (rawEnd === '') {
    return { start, end: size - 1 };
  }
  const end = readSafeInteger(rawEnd);
  if (end === null || end < start) {
    throw rangeError('Range 请求头非法');
  }
  if (end >= size) {
    throw rangeError('范围超出文件大小');
  }
  return { start, end };
};

/**
 * 读取文件内容类型
 * @param filePath 文件路径
 * @returns MIME 类型
 */
export const resolveContentType = (filePath: string): string => {
  const type = lookup(path.basename(filePath));
  return typeof type === 'string' && type ? type : 'application/octet-stream';
};

/**
 * 判断内容类型是否允许内联渲染
 * @param contentType MIME 类型
 * @returns 是否允许内联
 */
export const isInlineSafeContentType = (contentType: string): boolean => {
  const type = contentType.split(';')[0].trim().toLowerCase();
  if (UNSAFE_INLINE_TYPES.has(type)) {
    return false;
  }
  return SAFE_INLINE_PREFIXES.some((prefix) => type.startsWith(prefix));
};

/**
 * 编码 RFC 5987 文件名
 * @param value 文件名
 * @returns 编码后的文件名
 */
const encodeRfc5987 = (value: string): string =>
  encodeURIComponent(value).replace(
    /['()*]/g,
    (character) =>
      `%${character.charCodeAt(0).toString(16).toUpperCase()}`,
  );

/**
 * 构造安全的 Content-Disposition
 * @param fileName 文件名
 * @param requested 请求的处置方式
 * @param contentType MIME 类型
 * @returns 最终处置方式与响应头
 */
export const buildContentDisposition = (
  fileName: string,
  requested: NasFileDisposition,
  contentType: string,
): { disposition: NasFileDisposition; header: string } => {
  const inlineAllowed =
    requested === 'inline' && isInlineSafeContentType(contentType);
  const disposition: NasFileDisposition = inlineAllowed ? 'inline' : 'attachment';
  const fallback =
    fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_') || 'download';
  return {
    disposition,
    header: `${disposition}; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(fileName)}`,
  };
};

/**
 * 输出只读文件内容
 * @param req 请求
 * @param res 响应
 * @param options 文件响应选项
 */
export const sendNasFileContent = async (
  req: Request,
  res: Response,
  options: NasFileContentOptions,
): Promise<void> => {
  const isHead = req.method === 'HEAD';
  const linkStats = await lstat(options.filePath).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'NAS_PATH_NOT_FOUND', 'NAS 路径不存在');
    }
    throw error;
  });
  if (linkStats.isSymbolicLink()) {
    throw new HttpError(400, 'NAS_SYMLINK_NOT_ALLOWED', 'NAS 路径不允许符号链接');
  }
  if (!linkStats.isFile()) {
    throw new HttpError(400, 'NAS_NOT_A_FILE', 'NAS 路径不是普通文件');
  }
  const flags =
    constants.O_RDONLY | (constants.O_NOFOLLOW === undefined ? 0 : constants.O_NOFOLLOW);
  const handle = await open(options.filePath, flags).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      throw new HttpError(404, 'NAS_PATH_NOT_FOUND', 'NAS 路径不存在');
    }
    if ((error as NodeJS.ErrnoException).code === 'ELOOP') {
      throw new HttpError(400, 'NAS_SYMLINK_NOT_ALLOWED', 'NAS 路径不允许符号链接');
    }
    throw error;
  });
  /** 是否已把文件句柄交给流接管 */
  let streaming = false;
  try {
    const stats = await handle.stat();
    if (!stats.isFile()) {
      throw new HttpError(400, 'NAS_NOT_A_FILE', 'NAS 路径不是普通文件');
    }
    const size = stats.size;
    let range: NasByteRange | null;
    try {
      range = parseNasByteRange(
        typeof req.headers.range === 'string' ? req.headers.range : undefined,
        size,
      );
    } catch (error) {
      if (
        error instanceof HttpError &&
        error.code === 'RANGE_NOT_SATISFIABLE'
      ) {
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Range', `bytes */${size}`);
      }
      throw error;
    }
    const contentType = resolveContentType(options.filePath);
    const disposition = buildContentDisposition(
      path.basename(options.filePath),
      options.disposition,
      contentType,
    );
    const start = range ? range.start : 0;
    const length = range ? range.end - range.start + 1 : size;
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Type', contentType);
    res.setHeader('Content-Length', String(length));
    res.setHeader('Content-Disposition', disposition.header);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.setHeader('Cache-Control', 'private, no-store');
    if (range) {
      res.setHeader('Content-Range', `bytes ${range.start}-${range.end}/${size}`);
      res.status(206);
    } else {
      res.status(200);
    }
    if (isHead || size === 0) {
      res.end();
      return;
    }
    const stream = handle.createReadStream({
      start,
      ...(range ? { end: range.end } : {}),
      autoClose: true,
    });
    streaming = true;
    /** 客户端提前断开时终止读取 */
    const abortStream = (): void => {
      stream.destroy();
    };
    res.on('close', abortStream);
    try {
      await pipeline(stream, res);
    } catch (error) {
      if (!res.writableEnded) {
        res.destroy(error instanceof Error ? error : undefined);
      }
    } finally {
      res.off('close', abortStream);
    }
  } finally {
    if (!streaming) {
      await handle.close().catch(() => undefined);
    }
  }
};
