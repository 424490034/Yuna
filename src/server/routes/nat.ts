import { Router } from 'express';
import type { NatService } from '../core/nat';
import { HttpError } from '../core/errors';
import { asyncHandler } from '../middleware/asyncHandler';

/** NAT 路由依赖 */
export interface NatRouterDeps {
  /** Headless NAT 服务 */
  service: NatService;
}

/**
 * 创建 NAT 状态与诊断路由
 * 路由只负责参数/错误映射，状态与映射操作由注入服务完成
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createNatRouter = (deps: NatRouterDeps): Router => {
  const router = Router();

  router.get(
    '/nat/status',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ status: deps.service.getStatus() });
    }),
  );

  router.get(
    '/nat/diagnostics',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ snapshot: deps.service.getSnapshot() });
    }),
  );

  router.post(
    '/nat/diagnostics/run',
    asyncHandler(async (_req, res) => {
      const snapshot = await deps.service.runDiagnostic();
      res.status(200).json({ snapshot });
    }),
  );

  router.get(
    '/nat/diagnostics/export',
    asyncHandler(async (_req, res) => {
      const bundle = deps.service.exportBundle();
      res.status(200).json(bundle);
    }),
  );

  router.post(
    '/nat/remap',
    asyncHandler(async (_req, res) => {
      try {
        const result = await deps.service.refreshMapping();
        res.status(200).json(result);
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        throw new HttpError(
          502,
          'NAT_REMAP_FAILED',
          `刷新端口映射失败：${message}`,
        );
      }
    }),
  );

  return router;
};
