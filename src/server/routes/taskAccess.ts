import type { Request, Response } from 'express';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import { HttpError } from '../core/errors';
import { auditPermissionDenied, readPrincipal } from '../middleware/auth';

/**
 * 断言当前身份可访问指定任务
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 * @param gid 任务 GID
 */
export const assertTaskAccess = (
  req: Request,
  res: Response,
  services: HeadlessAuthRuntime | undefined,
  gid: string,
): void => {
  const principal = readPrincipal(res);
  if (!services || !principal) {
    return;
  }
  if (!services.ownership.canAccess(principal, gid)) {
    auditPermissionDenied(services.audit, req, principal, `task:${gid}`);
    throw new HttpError(403, 'PERMISSION_DENIED', '无权访问该任务');
  }
};
