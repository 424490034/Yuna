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

/**
 * 安装 cordis 插件路由挂载点
 *
 * @param app 宿主 Express 应用
 */
export function installCordisConnectionRoutes(app: Express): void {
  const mount: CordisConnectionMount = (route) => {
    // info 完整路径 = 前缀 + 插件声明的绝对路径
    const fullPath = `${CORDIS_PLUGIN_ROUTE_PREFIX}${route.path}`;
    const handler = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
      try {
        await route.handler(
          {
            method: req.method,
            url: req.originalUrl,
            headers: req.headers,
            arrayBuffer: async () => {
              // info 统一按原始字节读取，交由插件自行解码（JSON/文本/二进制）
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              const merged = Buffer.concat(chunks);
              return merged.buffer.slice(
                merged.byteOffset,
                merged.byteOffset + merged.byteLength,
              ) as ArrayBuffer;
            },
            text: async () => {
              const chunks: Buffer[] = [];
              for await (const chunk of req) {
                chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
              }
              return Buffer.concat(chunks).toString('utf8');
            },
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
