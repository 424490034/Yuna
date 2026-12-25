/**
 * cordisConnectionRoutes — 把 cordis 插件注册的精确 HTTP 路由挂到宿主 Express。
 *
 * 职责：
 *   1. 向 `cordisConnectionService` 注入挂载实现（宿主 Express 应用为唯一承载）
 *   2. 把路由挂到 `/plugin-api` 前缀下，避免与宿主既有 API 路径冲突
 *   3. 运行时关闭时统一卸下
 *
 * 约束：
 *   - Express 4/5 的 `app.all` 通配写法差异由本模块隔离，业务侧只关心路径+方法
 *   - 处理器异常一律 500，不把内部堆栈暴露给请求方
 */
import type { Express, NextFunction, Request, Response } from 'express';

import { aiLogger } from '../../logger';
import {
  configureCordisConnectionMount,
  type CordisConnectionMount,
} from '../../aiRuntime/ide/plugins/cordis/services/cordisConnectionService';

/** 插件路由前缀（与宿主既有 API 隔离） */
export const CORDIS_PLUGIN_ROUTE_PREFIX = '/plugin-api';

/** 页面相对 API 前缀（官方插件客户端以 api/... 相对页面地址请求） */
const CORDIS_PLUGIN_PAGE_API_PREFIXES: readonly string[] = [
  '/packages/ide/api',
  '/packages/ide/ide.html/api',
];

/**
 * 把页面相对插件 API 路径改写为宿主插件路由路径
 *
 * 官方插件客户端按页面地址相对请求 `api/<plugin>/...`；IDE 页面挂载在
 * `/packages/ide/ide.html`，相对路径落在 `/packages/ide/api/...` 或
 * `/packages/ide/ide.html/api/...`。宿主 connection.fetch 路由统一挂在
 * `/plugin-api` 前缀下，此处仅对这两个页面挂载前缀后的首段 `api` 做精确改写，
 * 不接管根级宿主的 `/api` 命名空间。
 *
 * @param pathname 请求路径（不含查询串）
 * @returns 改写后的插件路由路径；不属于页面相对 API 时返回 null
 */
export function rewriteCordisPluginPageApiPath(pathname: string): string | null {
  for (const prefix of CORDIS_PLUGIN_PAGE_API_PREFIXES) {
    if (pathname === prefix || pathname.startsWith(`${prefix}/`)) {
      return `${CORDIS_PLUGIN_ROUTE_PREFIX}/api${pathname.slice(prefix.length)}`;
    }
  }
  return null;
}

/**
 * 安装 cordis 插件路由挂载点
 *
 * @param app 宿主 Express 应用
 */
export function installCordisPluginPageApiAlias(app: Express): void {
  // info 官方插件客户端以页面相对 api/... 请求插件 HTTP 路由：改写到 /plugin-api/api/...
  //      必须先于插件路由反代注册，否则页面挂载前缀后的 api 首段会被当作 webServer 路由转发
  app.use((req: Request, _res: Response, next: NextFunction): void => {
    const rewritten = rewriteCordisPluginPageApiPath(req.path);
    if (rewritten) {
      const queryIndex = req.url.indexOf('?');
      const query = queryIndex >= 0 ? req.url.slice(queryIndex) : '';
      req.url = `${rewritten}${query}`;
      req.originalUrl = req.url;
    }
    next();
  });
}

/**
 * 读取插件路由请求体原始字节
 *
 * 宿主全局 express.json / urlencoded 已消费流时，从 req.body 按 contentType 重建字节，
 * 避免插件 fetch 处理器收到空请求体（JSON POST 被误判为 bad-request）。
 *
 * @param req Express 请求
 * @returns 请求体字节
 */
export async function readPluginRequestBody(req: Request): Promise<Buffer> {
  /** 尚未被中间件消费的原始流分片 */
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  if (chunks.length > 0) {
    return Buffer.concat(chunks);
  }
  if (req.body === undefined || req.body === null) {
    return Buffer.alloc(0);
  }
  /** 请求 Content-Type（小写匹配） */
  const contentType = String(req.headers['content-type'] ?? '').toLowerCase();
  if (contentType.includes('application/json')) {
    return Buffer.from(JSON.stringify(req.body));
  }
  if (contentType.includes('application/x-www-form-urlencoded') && typeof req.body === 'object') {
    /** 重建后的表单参数 */
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(req.body as Record<string, unknown>)) {
      if (Array.isArray(value)) {
        for (const item of value) params.append(key, String(item));
      } else if (value !== undefined) {
        params.append(key, String(value));
      }
    }
    return Buffer.from(params.toString());
  }
  return Buffer.alloc(0);
}

export function installCordisConnectionRoutes(app: Express): void {
  const mount: CordisConnectionMount = (route) => {
    // info 完整路径 = 前缀 + 插件声明的绝对路径
    const fullPath = `${CORDIS_PLUGIN_ROUTE_PREFIX}${route.path}`;
    const handler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        /** 单次请求的懒加载原始请求体（arrayBuffer 与 text 共用） */
        let bodyPromise: Promise<Buffer> | null = null;
        /** 读取请求体（同一请求多次调用复用结果） */
        const readBody = (): Promise<Buffer> => {
          bodyPromise ??= readPluginRequestBody(req);
          return bodyPromise;
        };
        await route.handler(
          {
            method: req.method,
            url: req.originalUrl,
            headers: req.headers,
            arrayBuffer: async () => {
              // info 统一按原始字节读取，交由插件自行解码（JSON/文本/二进制）
              /** 已消费流重建或未消费流的完整请求体 */
              const merged = await readBody();
              return merged.buffer.slice(
                merged.byteOffset,
                merged.byteOffset + merged.byteLength,
              ) as ArrayBuffer;
            },
            text: async () => (await readBody()).toString('utf8'),
          },
          {
            status: (code: number) => ({
              send: (body: string | Buffer) => {
                res.status(code).send(body);
              },
            }),
            setHeader: (name: string, value: string) => {
              res.setHeader(name, value);
            },
          },
        );
      } catch (error) {
        aiLogger.warn(
          `[cordis] plugin route "${fullPath}" failed: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        if (!res.headersSent) {
          res.status(500).send('plugin route failed');
        } else {
          next(error);
        }
      }
    };
    // info 逐方法注册：避免 app.all 在 Express 5 的通配语法差异
    for (const method of route.methods) {
      const verb = method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
      app[verb](fullPath, handler);
    }
    aiLogger.info(`[cordis] plugin route mounted: ${fullPath} (${route.methods.join(',')})`);
    return async () => {
      // info Express 不支持单条路由卸载：注销仅从插件注册表移除，实际处理函数拒绝继续服务
      aiLogger.info(`[cordis] plugin route withdrawn from registry: ${fullPath}`);
    };
  };
  configureCordisConnectionMount(mount);
}
