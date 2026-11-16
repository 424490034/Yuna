import { Router } from 'express';
import { HttpError } from '../core/errors';
import { readPrincipal, requireRoles } from '../middleware/auth';
import { normalizeRoles, type Role } from '../auth/roles';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { UserRecord } from '../auth/userStore';
import { asyncHandler } from '../middleware/asyncHandler';
import { readBodyObject, readOptionalString } from './validation';

/** 分页参数上限 */
const MAX_PAGE_SIZE = 200;

/**
 * 读取路径参数
 * @param value 原始值
 * @returns 字符串
 */
const readPathParam = (value: unknown): string => {
  if (typeof value === 'string') {
    return value;
  }
  if (Array.isArray(value) && typeof value[0] === 'string') {
    return value[0];
  }
  return '';
};

/**
 * 读取分页参数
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
 * 转换用户摘要
 * @param record 用户记录
 * @returns 摘要
 */
const toUserSummary = (record: UserRecord): Record<string, unknown> => ({
  id: record.id,
  username: record.username,
  displayName: record.displayName,
  email: record.email,
  provider: record.provider,
  tenantId: record.tenantId,
  roles: [...record.roles],
  rolesManaged: record.rolesManaged,
  disabled: record.disabled,
  createdAt: record.createdAt,
  updatedAt: record.updatedAt,
  lastLoginAt: record.lastLoginAt,
});

/**
 * 读取角色数组
 * @param value 原始值
 * @returns 角色数组
 */
const readRoles = (value: unknown): Role[] => {
  if (!Array.isArray(value)) {
    throw new HttpError(400, 'INVALID_BODY', 'roles 必须为数组');
  }
  const roles = normalizeRoles(value);
  if (roles.length !== value.length) {
    throw new HttpError(400, 'INVALID_ROLE', '存在非法角色');
  }
  if (roles.length === 0) {
    throw new HttpError(400, 'INVALID_ROLE', 'roles 不能为空');
  }
  return roles;
};

/**
 * 创建用户管理路由
 * @param services 认证运行时
 * @returns 路由实例
 */
export const createUsersRouter = (services: HeadlessAuthRuntime): Router => {
  const router = Router();

  router.use(
    '/users',
    requireRoles(['operator', 'admin'], { audit: services.audit }),
  );

  router.get('/users', (req, res) => {
    const offset = readInt(req.query.offset, 0);
    const limit = Math.min(readInt(req.query.limit, 50), MAX_PAGE_SIZE);
    const query = readOptionalString(req.query.q, 'q')?.toLowerCase() ?? '';
    const all = services.users.list();
    const filtered = query
      ? all.filter(
          (item) =>
            item.username.toLowerCase().includes(query) ||
            item.displayName.toLowerCase().includes(query),
        )
      : all;
    res.status(200).json({
      users: filtered.slice(offset, offset + limit).map(toUserSummary),
      total: filtered.length,
      offset,
      limit,
    });
  });

  router.get('/users/:id', (req, res) => {
    const record = services.users.get(readPathParam(req.params.id));
    if (!record) {
      throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
    }
    res.status(200).json({ user: toUserSummary(record) });
  });

  router.post(
    '/users/:id/roles',
    asyncHandler(async (req, res) => {
      const actor = readPrincipal(res);
      const body = readBodyObject(req.body);
      const roles = readRoles(body.roles);
      const target = services.users.get(readPathParam(req.params.id));
      if (!target) {
        throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
      }
      const actorRoles = actor?.roles ?? [];
      const actorIsOperator = actorRoles.includes('operator');
      if (!actorIsOperator && (roles.includes('operator') || target.roles.includes('operator'))) {
        throw new HttpError(403, 'PERMISSION_DENIED', '仅操作员可管理操作员角色');
      }
      const updated = services.users.setRoles(target.id, roles);
      await services.audit.append({
        action: 'user.role.update',
        outcome: 'success',
        principal: actor
          ? {
              id: actor.id,
              kind: actor.kind,
              username: actor.username,
              tenantId: actor.tenantId,
            }
          : null,
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
        target: target.id,
        detail: { before: target.roles, after: roles },
      });
      res.status(200).json({ user: updated ? toUserSummary(updated) : null });
    }),
  );

  router.post(
    '/users/:id/disable',
    asyncHandler(async (req, res) => {
      const actor = readPrincipal(res);
      const target = services.users.get(readPathParam(req.params.id));
      if (!target) {
        throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
      }
      if (actor?.id === target.id) {
        throw new HttpError(409, 'CANNOT_DISABLE_SELF', '不能禁用当前账号');
      }
      if (
        !actor?.roles.includes('operator') &&
        target.roles.includes('operator')
      ) {
        throw new HttpError(403, 'PERMISSION_DENIED', '仅操作员可禁用操作员账号');
      }
      services.users.setDisabled(target.id, true);
      const revoked = services.sessions.revokeByPrincipal(target.id);
      await services.audit.append({
        action: 'user.disable',
        outcome: 'success',
        principal: actor
          ? {
              id: actor.id,
              kind: actor.kind,
              username: actor.username,
              tenantId: actor.tenantId,
            }
          : null,
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
        target: target.id,
        detail: { revokedSessions: revoked },
      });
      res.status(200).json({ id: target.id, disabled: true, revokedSessions: revoked });
    }),
  );

  router.post(
    '/users/:id/enable',
    asyncHandler(async (req, res) => {
      const actor = readPrincipal(res);
      const target = services.users.get(readPathParam(req.params.id));
      if (!target) {
        throw new HttpError(404, 'USER_NOT_FOUND', '用户不存在');
      }
      services.users.setDisabled(target.id, false);
      await services.audit.append({
        action: 'user.enable',
        outcome: 'success',
        principal: actor
          ? {
              id: actor.id,
              kind: actor.kind,
              username: actor.username,
              tenantId: actor.tenantId,
            }
          : null,
        ip: req.ip ?? '',
        userAgent: req.header('user-agent') ?? '',
        target: target.id,
      });
      res.status(200).json({ id: target.id, disabled: false });
    }),
  );

  return router;
};
