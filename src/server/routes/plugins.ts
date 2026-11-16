import { Router, type RequestHandler } from 'express';
import { HttpError } from '../core/errors';
import {
  readCommandName,
  readInstallOptions,
  readPluginId,
  runPluginAction,
} from '../core/plugins/routeValidation';
import type {
  PluginCommandResult,
  PluginDescriptor,
  PluginDiagnostics,
  PluginInstallOptions,
  PluginInstallResult,
} from '../core/plugins/types';
import { asyncHandler } from '../middleware/asyncHandler';
import { readBodyObject, readRequiredString } from './validation';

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
  /** 更新插件 */
  update(
    pluginId: string,
    sourcePath: string,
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

  router.get(
    '/plugins',
    asyncHandler(async (_req, res) => {
      const plugins = await runPluginAction(() => deps.plugins.list());
      res.status(200).json({ plugins });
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
      const plugin = await runPluginAction(() => {
        const found = deps.plugins.get(pluginId);
        if (!found) {
          throw new HttpError(
            404,
            'PLUGIN_NOT_FOUND',
            `插件不存在：${pluginId}`,
          );
        }
        return found;
      });
      res.status(200).json({ plugin });
    }),
  );

  router.post(
    '/plugins/install',
    asyncHandler(async (req, res) => {
      const body = readBodyObject(req.body);
      const sourcePath = readRequiredString(body.sourcePath, 'sourcePath');
      const result = await runPluginAction(() =>
        deps.plugins.install(sourcePath, readInstallOptions(body)),
      );
      res.status(201).json(result);
    }),
  );

  router.post(
    '/plugins/:pluginId/update',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      const body = readBodyObject(req.body);
      const sourcePath = readRequiredString(body.sourcePath, 'sourcePath');
      const result = await runPluginAction(() =>
        deps.plugins.update(
          pluginId,
          sourcePath,
          readInstallOptions(body),
        ),
      );
      res.status(200).json(result);
    }),
  );

  router.delete(
    '/plugins/:pluginId',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
      await runPluginAction(() => deps.plugins.uninstall(pluginId));
      res.status(200).json({ id: pluginId, removed: true });
    }),
  );

  router.post(
    '/plugins/:pluginId/enable',
    asyncHandler(async (req, res) => {
      const pluginId = readPluginId(req.params.pluginId);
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
