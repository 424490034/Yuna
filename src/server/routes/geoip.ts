import { Router } from 'express';
import { HttpError } from '../core/errors';
import type { GeoIpService } from '../core/geoip';
import { isQueryableAddress } from '../core/geoip';
import { asyncHandler } from '../middleware/asyncHandler';
import { readBodyObject } from './validation';

/** 单次批量查询上限 */
const MAX_LOOKUP_IPS = 200;

/** GeoIP 路由依赖 */
export interface GeoIpRouterDeps {
  /** Headless GeoIP 服务 */
  service: GeoIpService;
}

/**
 * 读取待查询地址列表
 * @param body 请求体
 * @returns 去重后的 IP 列表
 */
const readLookupIps = (body: Record<string, unknown>): string[] => {
  const hasIp = Object.prototype.hasOwnProperty.call(body, 'ip');
  const hasIps = Object.prototype.hasOwnProperty.call(body, 'ips');
  if (hasIp && hasIps) {
    throw new HttpError(
      400,
      'INVALID_BODY',
      'ip 与 ips 只能二选一',
    );
  }

  const raw = hasIps ? body.ips : body.ip;
  if (hasIps) {
    if (!Array.isArray(raw) || raw.length === 0) {
      throw new HttpError(400, 'INVALID_BODY', 'ips 必须为非空数组');
    }
    if (raw.length > MAX_LOOKUP_IPS) {
      throw new HttpError(
        400,
        'INVALID_BODY',
        `ips 数量不能超过 ${MAX_LOOKUP_IPS}`,
      );
    }
    return raw.map((item) => {
      if (typeof item !== 'string') {
        throw new HttpError(400, 'INVALID_BODY', 'ips 的元素必须为字符串');
      }
      return readAddress(item);
    });
  }

  if (typeof raw !== 'string') {
    throw new HttpError(400, 'INVALID_BODY', 'ip 必须为字符串');
  }
  return [readAddress(raw)];
};

/**
 * 校验单个地址
 * @param value 原始地址
 * @returns 去空后的地址
 */
const readAddress = (value: string): string => {
  const trimmed = value.trim();
  if (!trimmed || !isQueryableAddress(trimmed)) {
    throw new HttpError(400, 'INVALID_IP', `IP 地址非法：${value}`);
  }
  return trimmed;
};

/**
 * 创建 GeoIP 状态、查询与更新路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createGeoIpRouter = (deps: GeoIpRouterDeps): Router => {
  const router = Router();

  router.get(
    '/geoip/status',
    asyncHandler(async (_req, res) => {
      res.status(200).json({ status: deps.service.getStatus() });
    }),
  );

  router.post(
    '/geoip/lookup',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const ips = readLookupIps(body);
      const results = deps.service.lookupMany(ips);
      res.status(200).json({ results });
    }),
  );

  router.post(
    '/geoip/reload',
    asyncHandler(async (_req, res) => {
      const status = await deps.service.reload();
      res.status(200).json({ status });
    }),
  );

  router.post(
    '/geoip/update',
    asyncHandler(async (_req, res) => {
      try {
        const status = await deps.service.triggerUpdate();
        res.status(200).json({ status });
      } catch (error) {
        const message =
          error instanceof Error ? error.message : String(error);
        throw new HttpError(
          502,
          'GEOIP_UPDATE_FAILED',
          `GeoIP 数据库更新失败：${message}`,
        );
      }
    }),
  );

  return router;
};
