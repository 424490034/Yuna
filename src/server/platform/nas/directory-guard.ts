import type { Request, RequestHandler } from 'express';
import { HttpError } from '../../core/errors';
import { auditPermissionDenied, readPrincipal } from '../../middleware/auth';
import type { AuditLog } from '../../auth/audit';
import type { NasFilesLike } from './types';
import { readNasIdentity } from './middleware';

/** 目录守卫选项 */
export interface NasDirectoryGuardOptions {
  /** 文件访问 */
  files: NasFilesLike;
  /** 默认下载目录 */
  defaultDir: string;
  /** 审计日志 */
  audit?: AuditLog | null;
  /** 需要校验的路径集合，默认任务与媒体创建 */
  paths?: string[];
  /** 目录读取函数，默认读取请求体 dir */
  resolveDirectory?: (req: Request, fallback: string) => string;
}

/**
 * 判断值是否为普通对象
 * @param value 原始值
 * @returns 是否对象
 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * 读取请求体中的目录字段
 * @param body 请求体
 * @param fallback 默认目录
 * @returns 目录路径
 */
const readDirectory = (body: unknown, fallback: string): string => {
  if (!isRecord(body)) {
    return fallback;
  }
  const value = body.dir;
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
};

/**
 * 创建 NAS 下载目录守卫
 * 在任务与媒体创建前校验用户对目标目录的写权限
 * @param options 选项
 * @returns Express 中间件
 */
export const createNasDirectoryGuard = (
  options: NasDirectoryGuardOptions,
): RequestHandler => {
  const targets = options.paths ?? ['/tasks', '/media'];
  return (req, res, next): void => {
    if (req.method !== 'POST') {
      next();
      return;
    }
    const pathname = req.path.toLowerCase().replace(/\/+$/, '') || '/';
    if (!targets.includes(pathname)) {
      next();
      return;
    }
    const identity = readNasIdentity(res);
    if (!identity) {
      next(new HttpError(401, 'NAS_IDENTITY_REJECTED', 'NAS 账号校验失败'));
      return;
    }
    const directory = options.resolveDirectory
      ? options.resolveDirectory(req, options.defaultDir)
      : readDirectory(req.body as unknown, options.defaultDir);
    void options.files
      .prepareDirectory(identity, directory)
      .then(() => {
        next();
      })
      .catch((error: unknown) => {
        if (
          error instanceof HttpError &&
          error.code === 'NAS_PERMISSION_DENIED'
        ) {
          auditPermissionDenied(
            options.audit,
            req,
            readPrincipal(res),
            'nas:directory',
          );
        }
        next(error);
      });
  };
};
