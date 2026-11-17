import { Router, type Request, type Response } from 'express';
import {
  normalizeActivityDays,
  normalizeHistoryQuery,
  normalizeTransferRange,
} from '../history/query';
import type {
  HistoryListResult,
  HistoryQuery,
  HistoryQueryService,
} from '../history/types';
import type { HeadlessAuthRuntime } from '../auth/runtime';
import type { Principal } from '../auth/principal';
import { canManageAll } from '../auth/roles';
import { asyncHandler } from '../middleware/asyncHandler';
import { auditPermissionDenied, readPrincipal } from '../middleware/auth';
import type { RouteDeps } from './deps';

/** 单次扫描上限，避免过滤时无限拉取 */
const MAX_SCAN = 5000;

/**
 * 判断是否允许读取全局历史统计
 * @param req 请求
 * @param res 响应
 * @param services 认证运行时
 * @returns 是否允许
 */
const allowGlobalHistory = (
  req: Request,
  res: Response,
  services?: HeadlessAuthRuntime,
): boolean => {
  const principal = readPrincipal(res);
  if (!services || !principal) {
    return true;
  }
  if (canManageAll(principal.roles)) {
    return true;
  }
  auditPermissionDenied(services.audit, req, principal, 'history:global');
  res.status(403).json({
    error: { code: 'PERMISSION_DENIED', message: '权限不足' },
  });
  return false;
};

/**
 * 收集身份可见的历史任务
 * @param history 历史服务
 * @param query 查询参数
 * @param services 认证运行时
 * @param res 响应
 * @param maxChunk 单页上限
 * @returns 过滤后的结果
 */
const collectVisibleHistory = async (
  history: HistoryQueryService,
  query: HistoryQuery,
  services: HeadlessAuthRuntime,
  principal: Principal,
  maxChunk: number,
): Promise<HistoryListResult> => {
  const chunk = Math.max(1, Math.min(200, maxChunk));
  const visible = [];
  let cursor = 0;
  let total = 0;
  let degraded = false;
  while (cursor < MAX_SCAN) {
    const page = await history.listHistory({
      ...query,
      offset: cursor,
      limit: chunk,
    });
    degraded = page.degraded;
    total = page.total;
    visible.push(...services.ownership.filterAccessible(principal, page.tasks));
    cursor += page.tasks.length;
    if (page.tasks.length < chunk || cursor >= total) {
      break;
    }
  }
  return {
    tasks: visible.slice(query.offset, query.offset + query.limit),
    total: visible.length,
    offset: query.offset,
    limit: query.limit,
    status: query.status,
    from: query.from,
    to: query.to,
    degraded,
  };
};

/**
 * 创建历史记录路由
 * @param deps 路由依赖
 * @param history 历史查询服务
 * @param services 认证运行时
 * @returns 路由实例
 */
export const createHistoryRouter = (
  deps: RouteDeps,
  history: HistoryQueryService,
  services?: HeadlessAuthRuntime,
): Router => {
  const router = Router();

  router.get(
    '/history',
    asyncHandler(async (req, res) => {
      const query = normalizeHistoryQuery(
        req.query as Record<string, unknown>,
        deps.config.maxTaskQuery,
      );
      const principal = readPrincipal(res);
      if (!services || !principal || canManageAll(principal.roles)) {
        res.status(200).json(await history.listHistory(query));
        return;
      }
      res
        .status(200)
        .json(
          await collectVisibleHistory(
            history,
            query,
            services,
            principal,
            deps.config.maxTaskQuery,
          ),
        );
    }),
  );

  router.get(
    '/history/status',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ status: await history.getStatus() });
    }),
  );

  router.get(
    '/history/activity',
    asyncHandler(async (req, res) => {
      if (!allowGlobalHistory(req, res, services)) {
        return;
      }
      const days = normalizeActivityDays(
        (req.query as Record<string, unknown>).days,
      );
      res.status(200).json({ activity: await history.listActivity(days) });
    }),
  );

  router.get(
    '/history/transfer',
    asyncHandler(async (req, res) => {
      if (!allowGlobalHistory(req, res, services)) {
        return;
      }
      const range = normalizeTransferRange(
        req.query as Record<string, unknown>,
      );
      const transfer = await history.queryTransfer(range.from, range.to);
      res.status(200).json({ transfer, from: range.from, to: range.to });
    }),
  );

  return router;
};
