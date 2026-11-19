import { Router } from 'express';
import { HttpError } from '../core/errors';
import {
  AUDIT_ACTIONS,
  type AuditAction,
  type AuditLog,
  type AuditOutcome,
} from '../auth/audit';
import { asyncHandler } from '../middleware/asyncHandler';
import { readPrincipal, requireRoles } from '../middleware/auth';

/** 最大分页数量 */
const MAX_PAGE_SIZE = 200;

/**
 * 读取整数
 * @param value 原始值
 * @param fallback 默认值
 * @returns 整数
 */
const readInt = (value: unknown, fallback: number): number => {
  if (value === undefined || value === null || value === '') {
    return fallback;
  }
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new HttpError(400, 'INVALID_QUERY', '分页参数非法');
  }
  return parsed;
};

/**
 * 读取时间戳
 * @param value 原始值
 * @param name 参数名
 * @returns 时间戳或 null
 */
const readTime = (value: unknown, name: string): number | null => {
  if (value === undefined || value === null || value === '') {
    return null;
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new HttpError(400, 'INVALID_QUERY', `${name} 必须为非负整数时间戳`);
  }
  return parsed;
};

/**
 * 创建审计查询路由
 * @param audit 审计日志
 * @returns 路由实例
 */
export const createAuditRouter = (audit: AuditLog): Router => {
  const router = Router();

  router.use('/audit', requireRoles(['operator', 'admin'], { audit }));

  router.get(
    '/audit',
    asyncHandler(async (req, res) => {
      const offset = readInt(req.query.offset, 0);
      const limit = Math.min(readInt(req.query.limit, 50), MAX_PAGE_SIZE);
      if (limit < 1) {
        throw new HttpError(400, 'INVALID_QUERY', 'limit 必须大于 0');
      }
      const rawAction =
        typeof req.query.action === 'string' ? req.query.action.trim() : '';
      if (
        rawAction &&
        !(AUDIT_ACTIONS as readonly string[]).includes(rawAction)
      ) {
        throw new HttpError(400, 'INVALID_QUERY', `action 非法：${rawAction}`);
      }
      const rawOutcome =
        typeof req.query.outcome === 'string' ? req.query.outcome.trim() : '';
      if (rawOutcome && rawOutcome !== 'success' && rawOutcome !== 'failure') {
        throw new HttpError(400, 'INVALID_QUERY', `outcome 非法：${rawOutcome}`);
      }
      const principalId =
        typeof req.query.principalId === 'string' &&
        req.query.principalId.trim()
          ? req.query.principalId.trim()
          : null;
      const from = readTime(req.query.from, 'from');
      const to = readTime(req.query.to, 'to');
      if (from !== null && to !== null && from > to) {
        throw new HttpError(400, 'INVALID_QUERY', 'from 不能大于 to');
      }
      const result = await audit.query({
        offset,
        limit,
        action: rawAction ? (rawAction as AuditAction) : null,
        outcome: rawOutcome ? (rawOutcome as AuditOutcome) : null,
        principalId,
        from,
        to,
      });
      const principal = readPrincipal(res);
      if (principal) {
        void audit
          .append({
            action: 'audit.query',
            outcome: 'success',
            principal: {
              id: principal.id,
              kind: principal.kind,
              username: principal.username,
              tenantId: principal.tenantId,
            },
            ip: req.ip ?? '',
            userAgent: req.header('user-agent') ?? '',
            detail: { total: result.total },
          })
          .catch(() => undefined);
      }
      res.status(200).json(result);
    }),
  );

  return router;
};
