import * as z from 'zod';
import fs from 'node:fs';
import path from 'node:path';
import type { AnyAgentTool } from '../_shared/toolTypes';
import windowClass from '../../../nodeServer/mainWindow';
import { store } from '../../../nodeServer/store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { staticResourceHost } from '../../../nodeServer/utils/staticResourceHost/staticFileHost';
import { getServerIP } from '../../../dlna';

/**
 * hostStaticResource 工具的参数类型定义
 */
type HostStaticResourceParams = {
  /** 需要托管的本地绝对路径（文件或目录） */
  absolutePath: string;
  /** 自定义路由前缀（无需包含斜杠）。不传则自动生成，避免与现有路由冲突 */
  routePrefix?: string;
};

/**
 * hostStaticResource 工具的输入参数 Schema
 */
const parameters = z.object({
  absolutePath: z.string().describe('需要托管的本地绝对路径（文件或目录）。'),
  routePrefix: z.string().describe('自定义路由前缀（无需包含斜杠）。不传则自动生成，避免与现有路由冲突。').optional(),
});

/**
 * 规范化路由前缀
 * @param prefix - 原始前缀
 * @returns 规范化后的前缀
 */
function normalizePrefix(prefix: string): string {
  const trimmed = prefix.trim().replace(/^\/+/, '').replace(/\/+$/, '');
  const safe = trimmed.replace(/[^a-zA-Z0-9_-]/g, '-').replace(/-+/g, '-');
  return safe.length > 0 ? safe : 'download';
}

/**
 * 计算字符串哈希值
 * @param input - 输入字符串
 * @returns 哈希值字符串
 */
function hashString(input: string): string {
  let hash = 5381;
  for (let i = 0; i < input.length; i += 1) {
    hash = (hash * 33) ^ input.charCodeAt(i);
  }
  return (hash >>> 0).toString(36);
}

/**
 * 获取服务端口
 * @returns 服务端口号
 */
function getServePort(): number {
  const portUnknown = store.get<unknown>(StoreStorageKey.LocalServePort);
  if (typeof portUnknown === 'number' && portUnknown > 0) return portUnknown;
  const env = (process.env.NODE_ENV ?? 'production').toLowerCase();
  return env === 'development' ? 13114 : 14520;
}

/**
 * 带句柄的层类型
 */
type LayerWithHandle = { handle?: unknown };

/** AI 托管路由映射表 */
const aiHostedRouters = new Map<string, unknown>();

/**
 * 移除已挂载的路由
 * @param prefix - 路由前缀
 */
function removeMountedRouter(prefix: string): void {
  const app = windowClass.app;
  if (!app) return;

  const mounted = aiHostedRouters.get(prefix);
  if (!mounted) return;

  const routerStack = (app as unknown as { _router?: { stack?: unknown } })
    ?._router?.stack;
  if (!Array.isArray(routerStack)) return;

  const idx = (routerStack as LayerWithHandle[]).findIndex(
    (layer) => layer?.handle === mounted,
  );
  if (idx >= 0) {
    (routerStack as LayerWithHandle[]).splice(idx, 1);
  }
  aiHostedRouters.delete(prefix);
}

/**
 * 将本地文件/目录通过应用内置 HTTP 服务托管为可访问 URL
 * 便于 AI 在后续步骤中通过 httpRequest/openBrowser 等工具访问或分享
 * 托管逻辑使用后端的 staticResourceHost，包含路径解码、规范化与遍历防护
 * 托管单文件时会严格校验文件名
 */
export const hostStaticResource: AnyAgentTool<HostStaticResourceParams> = {
  name: 'hostStaticResource',
  description:
    '将本地文件/目录通过应用内置 HTTP 服务托管为可访问 URL，便于 AI 在后续步骤中通过 httpRequest/openBrowser 等工具访问或分享。托管逻辑使用后端的 staticResourceHost，包含路径解码、规范化与遍历防护；托管单文件时会严格校验文件名。',
  parameters,
  execute: async (params: HostStaticResourceParams): Promise<unknown> => {
    const { absolutePath, routePrefix } = params;
    try {
      if (!windowClass.app) {
        return '静态资源托管失败：本地服务未启动（express app 不存在）。';
      }

      if (!fs.existsSync(absolutePath)) {
        return `静态资源托管失败：路径不存在：${absolutePath}`;
      }

      const stat = fs.statSync(absolutePath);
      if (!stat.isFile() && !stat.isDirectory()) {
        return `静态资源托管失败：路径不是文件或目录：${absolutePath}`;
      }

      const prefix = normalizePrefix(
        routePrefix ?? `ai-static-${hashString(absolutePath)}`,
      );

      removeMountedRouter(prefix);
      const router = staticResourceHost(absolutePath);
      windowClass.app.use(`/${prefix}`, router);
      aiHostedRouters.set(prefix, router);

      const port = getServePort();
      const serverIP = getServerIP();
      const baseUrl = `http://${serverIP}:${port}/${prefix}`;

      if (stat.isFile()) {
        const fileName = path.basename(absolutePath);
        return {
          url: `${baseUrl}/${encodeURIComponent(fileName)}`,
          routePrefix: prefix,
          port,
        };
      }

      return { url: baseUrl, routePrefix: prefix, port };
    } catch (error) {
      if (error instanceof Error) {
        return `静态资源托管失败: ${error.message}`;
      }
      return `静态资源托管失败: ${String(error)}`;
    }
  },
};
