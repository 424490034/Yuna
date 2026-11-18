import { Router, type RequestHandler } from 'express';
import {
  isUnrestrictedPrincipal,
  OPERATOR_PRINCIPAL_ID,
  type Principal,
} from '../auth/principal';
import { HttpError } from '../core/errors';
import {
  readCommandName,
  readPluginId,
  runPluginAction,
} from '../core/plugins/routeValidation';
import type {
  PluginCommandResult,
  PluginDescriptor,
  PluginDiagnostics,
  PluginInstallOptions,
  PluginInstallRecord,
  PluginInstallResult,
  PluginInstallSource,
} from '../core/plugins/types';
import { asyncHandler } from '../middleware/asyncHandler';
import { readPrincipal } from '../middleware/auth';
import { registerPluginInstallRoutes } from './pluginInstall';
import { readBodyObject } from './validation';

/** 默认归属租户标识 */
const DEFAULT_TENANT_ID = 'default';

/**
 * 判断安装记录是否可被当前身份访问
 * @param record 安装记录
 * @param principal 当前身份
 * @returns 是否可访问
 */
const canAccessRecord = (
  record: PluginInstallRecord | undefined,
  principal: Principal | null,
): boolean => {
  if (!principal || isUnrestrictedPrincipal(principal)) {
    return true;
  }
  const ownerId = record?.ownerId ?? OPERATOR_PRINCIPAL_ID;
  const tenantId = record?.tenantId ?? DEFAULT_TENANT_ID;
  return ownerId === principal.id && tenantId === principal.tenantId;
};

/**
 * 构造插件不存在错误，未命中时不泄漏存在性
 * @param pluginId 插件标识
 * @returns HTTP 错误
 */
const pluginNotFoundError = (pluginId: string): HttpError =>
  new HttpError(404, 'PLUGIN_NOT_FOUND', `插件不存在：${pluginId}`);

/** 插件路由服务 */
export interface PluginsRouteService {
  /** 列出插件 */
  list(): PluginDescriptor[];
  /** 读取插件详情 */
  get(pluginId: string): PluginDescriptor | undefined;
  /** 安装插件 */
  install(
    sourcePath: string,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 按来源安装插件 */
  installSource(
    source: PluginInstallSource,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 更新插件 */
  update(
    pluginId: string,
    sourcePath: string,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 按来源更新插件 */
  updateSource(
    pluginId: string,
    source: PluginInstallSource,
    options?: PluginInstallOptions,
  ): Promise<PluginInstallResult>;
  /** 卸载插件 */
  uninstall(pluginId: string): Promise<void>;
  /** 启用或停用插件 */
  setEnabled(pluginId: string, enabled: boolean): PluginDescriptor;
  /** 执行插件命令 */
  executeCommand(
    name: string,
    args: unknown,
    options: { caller: 'route' },
  ): Promise<PluginCommandResult>;
  /** 读取诊断快照 */
  getDiagnostics(): PluginDiagnostics;
}

/** 插件路由依赖 */
export interface PluginsRouteDeps {
  /** 插件服务 */
  plugins: PluginsRouteService;
  /** 可选鉴权中间件 */
  requireAuth?: RequestHandler;
  /** 上传包大小上限 */
  maxUploadBytes?: number;
}

/**
 * 创建插件路由
 * @param deps 路由依赖
 * @returns 路由实例
 */
export const createPluginsRouter = (deps: PluginsRouteDeps): Router => {
  const router = Router();
  if (deps.requireAuth) {
    router.use(deps.requireAuth);
  }

  /**
   * 读取当前身份可访问的插件，未命中按不存在处理
   * @param pluginId 插件标识
   * @param principal 当前身份
   * @returns 插件摘要
   */
  const requireAccessiblePlugin = (
    pluginId: string,
    principal: Principal | null,
  ): PluginDescriptor => {
    const plugin = deps.plugins.get(pluginId);
    if (!plugin || !canAccessRecord(plugin.record, principal)) {
      throw pluginNotFoundError(pluginId);
    }
    return plugin;
  };

  registerPluginInstallRoutes(router, {
    plugins: deps.plugins,
    requirePlugin: (pluginId, principal) => {
      requireAccessiblePlugin(pluginId, principal);
    },
    ...(deps.maxUploadBytes !== undefined
      ? { maxUploadBytes: deps.maxUploadBytes }
      : {}),
  });

  router.get(
    '/plugins',
    asyncHandler(async (_req, res) => {
      const principal = readPrincipal(res);
      const plugins = await runPluginAction(() => deps.plugins.list());
      res.status(200).json({
        plugins: plugins.filter((plugin) =>
          canAccessRecord(plugin.record, principal),
        ),
      });
    }),
  );

  router.get(
    '/plugins/diagnostics',
    asyncHandler(async (_req, res) => {
      const diagnostics = await runPluginAction(() =>
        deps.plugins.getDiagnostics(),
      );
      res.status(200).json({ diagnostics });
    }),
  );

  router.get(
    '/plugins/:pluginId',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      const principal = readPrincipal(res);
      const plugin = await runPluginAction(() =>
        requireAccessiblePlugin(pluginId, principal),
      );
      res.status(200).json({ plugin });
    }),
  );

  router.delete(
    '/plugins/:pluginId',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      const principal = readPrincipal(res);
      requireAccessiblePlugin(pluginId, principal);
      await runPluginAction(() => deps.plugins.uninstall(pluginId));
      res.status(200).json({ id: pluginId, removed: true });
    }),
  );

  router.post(
    '/plugins/:pluginId/enable',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      const principal = readPrincipal(res);
      requireAccessiblePlugin(pluginId, principal);
      const plugin = await runPluginAction(() =>
        deps.plugins.setEnabled(pluginId, true),
      );
      res.status(200).json({ plugin });
    }),
  );

  router.post(
    '/plugins/:pluginId/disable',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      const principal = readPrincipal(res);
      requireAccessiblePlugin(pluginId, principal);
      const plugin = await runPluginAction(() =>
        deps.plugins.setEnabled(pluginId, false),
      );
      res.status(200).json({ plugin });
    }),
  );

  router.post(
    '/plugins/commands/execute',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const name = readCommandName(body.name);
      const result = await runPluginAction(() =>
        deps.plugins.executeCommand(name, body.args, { caller: 'route' }),
      );
      res.status(200).json(result);
    }),
  );

  return router;
};
