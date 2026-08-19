/* eslint-disable @typescript-eslint/no-explicit-any */
import express from 'express';
import path from 'path';
import windowClass from '../../mainWindow';
import { debugLogger } from '../../../logger';
import { isExistFolder } from '../../../node/utils';
import { sendNotification } from '../../../ElectronNotification';
import { staticResourceHost } from './staticFileHost';
import { staticFileHostAndFolder } from './staticFileHostAndFolder';
import { createUploadRouter } from './createUploadRouter';

// 单条路由注册记录（main 类型使用主应用端口）
type RouteRegistryEntry =
  | {
      type: 'main';
      app: express.Express;
      router: express.Router;
      basePath: string;
      absolutePath: string;
    }
  | {
      type: 'standalone';
      server: ReturnType<express.Express['listen']>;
      absolutePath: string;
    };

// 全局路由注册表，用于跟踪所有托管的路由
const routeRegistry = new Map<string, RouteRegistryEntry>();

// 已注册的共享文件夹路由前缀集合（用于快速识别共享文件夹路径）
const registeredRoutePrefixes = new Set<string>();

const host =
  (process as unknown as NodeJS.Process).env.NODE_ENV === 'development'
    ? 13114
    : 14520;

type DynamicCreateDownloadRouterProps = {
  absolutePath: string;
  routePrefix: string;
  isMessage?: boolean;
  openFolder?: boolean;
  openOperate?: boolean;
  openClipboard?: boolean;
  maxFileSizeMB?: number;
};

export function dynamicCreateDownloadRouter({
  absolutePath,
  routePrefix = 'download',
  isMessage = true,
  openFolder = false,
  openOperate = false,
  openClipboard = false,
  maxFileSizeMB,
}: DynamicCreateDownloadRouterProps) {
  const app = windowClass.app;

  const routeServePath = `/${routePrefix}`;

  const isHave = isExistFolder(absolutePath);

  if (!app || !isHave) {
    if (!app) debugLogger.error('后台服务器 is not defined');
    if (!isHave) debugLogger.error('文件服务器目录不存在');
    return;
  }
  const normalizedPrefix = normalizeRoutePath(routeServePath);
  // 同名路由前缀已注册过（如 store 自启动注册后又经全量注册），直接跳过避免重复注册与重复日志
  if (registeredRoutePrefixes.has(routePrefix)) {
    return;
  }
  debugLogger.info(`共享路径: ${absolutePath}`);
  if (isMessage) {
    sendNotification({
      title: '已开启文件夹共享',
      body: `请访问 http://localhost:${host}${routeServePath}`,
    });
  }
  let router;
  if (openFolder) {
    debugLogger.info(`全局文件夹共享: ${absolutePath}`);
    const uploadRoutePath = `/${routePrefix}-upload`;
    router = staticFileHostAndFolder({
      absolutePath,
      uploadRoutePath: openOperate ? uploadRoutePath : undefined,
      openClipboard,
    });

    try {
      if (openOperate) {
        const uploadRouter = createUploadRouter({
          targetDirectory: absolutePath,
          routePrefix: uploadRoutePath,
          hostPort: host,
          showNotification: isMessage,
          maxFileSizeMB,
        });

        app.use(uploadRoutePath, uploadRouter);
        routeRegistry.set(normalizeRoutePath(uploadRoutePath), {
          type: 'main',
          app: windowClass.app as express.Express,
          router: uploadRouter,
          basePath: uploadRoutePath,
          absolutePath,
        });
      }
    } catch (error) {
      debugLogger.error('文件上传路由创建失败', error);
    }
  } else {
    debugLogger.info(`强匹配文件夹共享: ${absolutePath}`);
    router = staticResourceHost(absolutePath);
  }

  app.use(routeServePath, router); // 通过 /media 访问上传目录
  routeRegistry.set(normalizedPrefix, {
    type: 'main',
    app: windowClass.app as express.Express,
    router,
    basePath: normalizedPrefix,
    absolutePath,
  });
  // 记录已注册的路由前缀，方便开发代理和懒加载识别
  registeredRoutePrefixes.add(routePrefix);
}

type AssignPortToCreateDownloadRouterProps = {
  absolutePath: string;
  routePrefix: string;
  isMessage?: boolean;
  openFolder?: boolean;
  openOperate?: boolean;
  openClipboard?: boolean;
  port: number;
  maxFileSizeMB?: number;
};

/**
 * 创建独立端口的静态资源服务器
 * @param absolutePath 本地绝对路径
 * @param port 监听的端口
 * @param routePrefix 路由前缀（可选）
 */
export async function assignPortToCreateDownloadRouter({
  absolutePath,
  port,
  routePrefix = 'download',
  isMessage = true,
  openFolder = false,
  openOperate = false,
  openClipboard = false,
  maxFileSizeMB,
}: AssignPortToCreateDownloadRouterProps) {
  const routeServePath = `/${routePrefix}`;
  const uploadRoutePath = `/${routePrefix}-upload`;

  const isHave = isExistFolder(absolutePath);

  if (!isHave) {
    debugLogger.error('文件服务器目录不存在');
    return;
  }

  const staticApp = express();

  if (openFolder) {
    staticApp.use(
      staticFileHostAndFolder({
        absolutePath,
        uploadRoutePath: openOperate ? uploadRoutePath : undefined,
        openClipboard,
      }),
    ); // 通过 /media 访问上传目录
    if (openOperate) {
      try {
        const uploadRouter = createUploadRouter({
          targetDirectory: absolutePath,
          routePrefix: uploadRoutePath,
          hostPort: host,
          showNotification: isMessage,
          maxFileSizeMB,
        });

        staticApp.use(uploadRoutePath, uploadRouter);
      } catch (error) {
        debugLogger.error('文件上传路由创建失败', error);
      }
    }
  } else {
    staticApp.use(staticResourceHost(absolutePath)); // 通过 /media 访问上传目录
  }

  const server = staticApp.listen(port);
  if (isMessage) {
    sendNotification({
      title: '已开启文件夹共享',
      body: `请访问 http://localhost:${port}${routeServePath}`,
    });
  }
  // 在注册表中记录独立服务器
  routeRegistry.set(normalizeRoutePath(routeServePath), {
    type: 'standalone',
    server,
    absolutePath,
  });
  routeRegistry.set(normalizeRoutePath(uploadRoutePath), {
    type: 'standalone',
    server,
    absolutePath,
  });
  return staticApp;
}
// 标准化路径处理函数
const normalizeRoutePath = (path: string) => {
  const normalized = path.replace(/\/+/g, '/').replace(/\/$/, '');
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
};

/**
 * 根据 baseUrl 解析出对应的物理路径
 * @param baseUrl URL 路径，如 /share/交接文档/
 * @returns 物理绝对路径，未找到注册路由则返回 null
 */
export function getShareFolderPhysicalPath(baseUrl: string): string | null {
  // 提取路由前缀（第一个路径段，如 /share）
  const match = baseUrl.match(/^\/[^/]+/);
  if (!match) {
    return null;
  }

  const routePrefix = normalizeRoutePath(match[0]);
  const entry = routeRegistry.get(routePrefix);

  if (!entry) {
    return null;
  }

  // 从 baseUrl 中去除路由前缀，得到相对路径
  const relativePath = path.posix
    .normalize(baseUrl.slice(routePrefix.length))
    .replace(/^\//, '');

  return path.join(entry.absolutePath, relativePath);
}

/**
 * 关闭指定路由的文件服务
 * @param routePrefix 路由前缀
 */
export function closeStaticResource(routePrefix: string): void {
  const routeServePath = `/${routePrefix}`;
  const normalizedPrefix = normalizeRoutePath(routeServePath);
  const entry = routeRegistry.get(normalizedPrefix) as any;

  if (!entry) {
    debugLogger.error(`路由未注册: ${normalizedPrefix}`);
    return;
  }

  try {
    if (entry.type === 'main') {
      // 主应用路由移除逻辑
      const { app, basePath, router } = entry;
      const routerStack = (app._router as any)?.stack;

      if (!Array.isArray(routerStack)) {
        throw new Error('主应用路由栈不可访问');
      }

      // 精确查找路由层
      const layerIndex = routerStack.findIndex(
        (layer: any) => layer.handle === router,
      );
      if (layerIndex === -1) {
        debugLogger.warn(`路由层 ${basePath} 不存在`);
        return;
      }

      // 执行路由移除
      routerStack.splice(layerIndex, 1);
      debugLogger.info(`主应用路由已移除: ${basePath}`);
    } else if (entry.type === 'standalone') {
      // 独立服务器关闭逻辑
      const { server, port } = entry;
      server.close(() => {
        debugLogger.info(`端口 ${port} 服务已关闭`);
      });

      // 处理异步错误
      server.on('error', (err: Error) => {
        debugLogger.error(`服务器关闭错误: ${err.message}`);
      });
    }

    // 清理注册记录
    routeRegistry.delete(normalizedPrefix);
    registeredRoutePrefixes.delete(routePrefix);
    sendNotification({
      title: '文件服务已关闭',
      body: `路由前缀: ${normalizedPrefix}`,
    });
  } catch (error) {
    debugLogger.error(
      `服务关闭失败: ${normalizedPrefix} - ${(error as { message: string }).message}`,
    );
  } finally {
    closeUploadRouter(routePrefix);
  }
}

export function closeUploadRouter(routePrefix: string): void {
  const routeServePath = `/${routePrefix}-upload`;
  const normalizedPrefix = normalizeRoutePath(routeServePath);
  const entry = routeRegistry.get(normalizedPrefix) as any;

  if (entry) {
    try {
      if (entry.type === 'main') {
        // 主应用路由移除逻辑
        const { app, basePath, router } = entry;
        const routerStack = (app._router as any)?.stack;

        if (!Array.isArray(routerStack)) {
          throw new Error('主应用路由栈不可访问');
        }

        // 精确查找路由层
        const layerIndex = routerStack.findIndex(
          (layer: any) => layer.handle === router,
        );

        if (layerIndex === -1) {
          debugLogger.warn(`路由层 ${basePath} 不存在`);
          return;
        }

        // 执行路由移除
        routerStack.splice(layerIndex, 1);
        debugLogger.info(`主应用上传路由已移除: ${basePath}`);
      } else if (entry.type === 'standalone') {
        // 独立服务器关闭逻辑
        const { server, port } = entry;
        server.close(() => {
          debugLogger.info(`端口 ${port} 服务已关闭`);
        });

        // 处理异步错误
        server.on('error', (err: Error) => {
          debugLogger.error(`服务器关闭错误: ${err.message}`);
        });
      }

      // 清理注册记录
      routeRegistry.delete(normalizedPrefix);
      sendNotification({
        title: '上传文件服务已关闭',
        body: `路由前缀: ${normalizedPrefix}`,
      });
    } catch (error) {
      debugLogger.error(
        `上传服务关闭失败: ${normalizedPrefix} - ${(error as { message: string }).message}`,
      );
    }
  }
}

/**
 * 判断请求路径是否属于已注册的共享文件夹路由
 * 用于开发代理中间件动态识别共享文件夹路径，避免硬编码路由前缀白名单
 * @param reqPath 请求路径（如 /download/list 或 /share/folder）
 * @returns 是否匹配已注册的共享文件夹路由前缀
 */
export function isSharedFolderRoute(reqPath: string): boolean {
  // 提取第一段路径作为路由前缀
  const match = reqPath.match(/^\/([^/?#]+)/);
  if (!match) {
    return false;
  }
  return registeredRoutePrefixes.has(match[1]);
}

/**
 * 获取所有已注册的共享文件夹路由前缀（用于外部初始化时批量注册）
 */
export function getRegisteredRoutePrefixes(): Set<string> {
  return registeredRoutePrefixes;
}
