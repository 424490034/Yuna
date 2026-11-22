import { Router, type Response } from 'express';
import type { Principal } from '../auth/principal';
import type {
  PluginInstallOptions,
  PluginInstallResult,
  PluginInstallSource,
} from '../core/plugins/types';
import {
  readInstallOptions,
  readPluginId,
  runPluginAction,
} from '../core/plugins/routeValidation';
import { asyncHandler } from '../middleware/asyncHandler';
import { readPrincipal } from '../middleware/auth';
import { readBodyObject } from './validation';
import {
  MAX_PLUGIN_UPLOAD_BYTES,
  createUploadParser,
  readInstallSource,
  readUploadOptions,
  readUploadSource,
} from './pluginInstallSource';

/** 安装路由服务 */
export interface PluginInstallRouteService {
  /** 按来源安装 */
  installSource(
    source: PluginInstallSource,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 按来源更新 */
  updateSource(
    pluginId: string,
    source: PluginInstallSource,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
}

/** 安装路由依赖 */
export interface PluginInstallRouteDeps {
  /** 插件服务 */
  plugins: PluginInstallRouteService;
  /** 断言插件可访问 */
  requirePlugin: (pluginId: string, principal: Principal | null) => void;
  /** 上传大小上限 */
  maxUploadBytes?: number;
}

/**
 * 构造安装选项并注入归属
 * @param res 响应
 * @param body 请求体
 * @returns 安装选项
 */
const buildInstallOptions = (
  res: Response,
  body: Record<string, unknown>,
): PluginInstallOptions => {
  const principal = readPrincipal(res);
  return principal
    ? {
        ...readInstallOptions(body),
        owner: { id: principal.id, tenantId: principal.tenantId },
      }
    : readInstallOptions(body);
};

/**
 * 注册插件安装与更新路由
 * @param router 路由实例
 * @param deps 路由依赖
 */
export const registerPluginInstallRoutes = (
  router: Router,
  deps: PluginInstallRouteDeps,
): void => {
  const uploadParser = createUploadParser(
    deps.maxUploadBytes ?? MAX_PLUGIN_UPLOAD_BYTES,
  );

  router.post(
    '/plugins/install',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const source = readInstallSource(body);
      const result = await runPluginAction(() =>
        deps.plugins.installSource(source, buildInstallOptions(res, body)),
      );
      res.status(201).json(result);
    }),
  );

  router.post(
    '/plugins/install/upload',
    uploadParser,
    asyncHandler(async (req, res) => {
      const query = req.query as Record<string, unknown>;
      const source = readUploadSource(query, req.body);
      const result = await runPluginAction(() =>
        deps.plugins.installSource(source, {
          ...buildInstallOptions(res, {}),
          ...readUploadOptions(query),
        }),
      );
      res.status(201).json(result);
    }),
  );

  router.post(
    '/plugins/:pluginId/update',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      deps.requirePlugin(pluginId, readPrincipal(res));
      const body = readBodyObject(req.body);
      const source = readInstallSource(body);
      const result = await runPluginAction(() =>
        deps.plugins.updateSource(pluginId, source, readInstallOptions(body)),
      );
      res.status(200).json(result);
    }),
  );

  router.post(
    '/plugins/:pluginId/update/upload',
    uploadParser,
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      deps.requirePlugin(pluginId, readPrincipal(res));
      const query = req.query as Record<string, unknown>;
      const source = readUploadSource(query, req.body);
      const result = await runPluginAction(() =>
        deps.plugins.updateSource(pluginId, source, readUploadOptions(query)),
      );
      res.status(200).json(result);
    }),
  );
};
