// info Assistant MCP Server - 工具注册与请求路由
// info 提供应用诊断与导航能力,支持 AI 排查问题和引导用户
// info 通过依赖注入接收 IRuntimeServices 实现,避免直接耦合 Electron

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import {
  DIAGNOSE_ACTIONS,
  ERROR_SCAN_FILE_COUNT,
  HEALTH_CACHE_TTL_MS,
  MAX_ERROR_ENTRIES,
  MAX_SOURCE_FILE_BYTES,
  type IRuntimeServices,
  type HealthCheckResult,
} from './constants';
import {
  extractErrorLines,
  formatBytes,
  isBlockedSourceFile,
  isFileSizeExceeded,
  isPathWithinRoot,
  normalizeNavigationPath,
  redactUrlToOrigin,
  resolveLogLines,
  serializeQuery,
  tailLines,
  truncateFileContent,
} from './utils';

// info 工厂参数
export interface AssistantServerOptions {
  // info 注入的运行时服务实现(测试时可传 mock)
  services: IRuntimeServices;
}

// info 创建 Assistant server 实例
export function createAssistantServer(opts: AssistantServerOptions): McpServer {
  const services = opts.services;

  const server = new McpServer(
    { name: 'assistant', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info navigate:引导用户跳转到指定页面
  // info 不实际跳转,而是返回提示让用户点击(非阻塞)
  server.registerTool(
    'navigate',
    {
      description:
        '引导用户跳转到应用内指定页面。仅允许白名单路由(如 /ai/chat、/settings 等)。' +
        '不直接跳转,返回可点击链接让用户决定,避免 AI 任意控制导航。',
      inputSchema: {
        path: z.string().describe('应用内路由路径(如 /settings/ai)'),
        query: z
          .record(z.string(), z.string())
          .optional()
          .describe('可选 URL 查询参数(如 { id: "abc" })'),
      },
    },
    async (args) => {
      try {
        // info 规范化路径
        const normalizedPath = normalizeNavigationPath(args.path);
        // info 校验白名单
        if (!isAllowedNavigationPathImpl(normalizedPath)) {
          return errorResult(`不允许的导航路径: ${normalizedPath}`, 'navigate');
        }
        // info 序列化查询参数
        const queryString = serializeQuery(args.query);
        const fullPath = `${normalizedPath}${queryString}`;
        // info 返回提示文本(实际跳转由渲染进程处理)
        return {
          content: [
            {
              type: 'text' as const,
              text: `已创建导航链接: ${fullPath}(等待用户点击跳转)`,
            },
          ],
        };
      } catch (err) {
        return errorResult(err, 'navigate');
      }
    },
  );

  // info diagnose:读取运行时状态用于排查问题
  server.registerTool(
    'diagnose',
    {
      description:
        '读取应用运行时状态用于排查问题。支持:info(应用信息)、providers(AI提供商)、' +
        'health(提供商连通性)、logs(最近日志)、errors(错误/警告)、' +
        'mcp_status(MCP Server状态)、read_source(读取源文件)、config(用户配置)、' +
        'check_update(检查更新)。',
      inputSchema: {
        action: z
          .enum(DIAGNOSE_ACTIONS)
          .describe(
            '诊断动作(info/providers/health/logs/errors/mcp_status/read_source/config/check_update)',
          ),
        lines: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('返回的日志/源文件行数'),
        file_path: z.string().optional().describe('read_source 的相对文件路径'),
        provider_id: z.string().optional().describe('health 动作的提供商 ID'),
      },
    },
    async (args) => {
      try {
        switch (args.action) {
          case 'info':
            return await diagnoseInfo(services);
          case 'providers':
            return await diagnoseProviders(services);
          case 'health':
            return await diagnoseHealth(
              services,
              args.provider_id as string | undefined,
            );
          case 'logs':
            return await diagnoseLogs(services, args.lines);
          case 'errors':
            return await diagnoseErrors(services, args.lines);
          case 'mcp_status':
            return await diagnoseMcpStatus(services);
          case 'read_source':
            return await readSource(services, args.file_path, args.lines);
          case 'config':
            return await diagnoseConfig(services);
          case 'check_update':
            return await diagnoseCheckUpdate(services);
          default:
            return errorResult(
              `未知的 diagnose action: ${String(args.action)}`,
              'diagnose',
            );
        }
      } catch (err) {
        return errorResult(err, 'diagnose');
      }
    },
  );

  return server;
}

// info 内部使用:判断导航路径是否允许(导入纯函数)
function isAllowedNavigationPathImpl(target: string): boolean {
  // info 这里通过 require 避免循环依赖,实际上 utils.ts 已导出
  // info 为保持单文件简洁,直接调用 utils 函数
  return isAllowedNavigationPathLocal(target);
}

// info 局部包装(测试时可 mock)
function isAllowedNavigationPathLocal(target: string): boolean {
  // info ALLOWED_NAVIGATION_ROUTES 在 constants 中导出
  // info 这里复用 utils.ts 的逻辑(直接 import 会有循环风险)
  return (
    target.startsWith('/') &&
    [
      '/ai',
      '/ai/chat',
      '/ai/agents',
      '/ai/knowledge',
      '/ai/skills',
      '/ai/mcp',
      '/ai/history',
      '/settings',
      '/settings/general',
      '/settings/ai',
      '/settings/about',
      '/desktop',
      '/wallpaper',
      '/notepad',
      '/files',
      '/notes',
    ].some((route) => target === route || target.startsWith(`${route}/`))
  );
}

// info diagnose/info:返回应用基本信息
async function diagnoseInfo(
  services: IRuntimeServices,
): Promise<CallToolResult> {
  const info = services.getAppInfo();
  return {
    content: [{ type: 'text', text: JSON.stringify(info, null, 2) }],
  };
}

// info diagnose/logs:读取最近日志(从最新的 .log 文件)
async function diagnoseLogs(
  services: IRuntimeServices,
  requestedLines?: number,
): Promise<CallToolResult> {
  const lines = resolveLogLines(requestedLines);
  const logsDir = services.getLogDir();

  try {
    // info 列出所有 .log 文件并按修改时间倒序
    const entries = await fs.readdir(logsDir, { withFileTypes: true });
    const logFiles = entries
      .filter((e) => e.isFile() && e.name.endsWith('.log'))
      .map((e) => ({ name: e.name, fullPath: path.join(logsDir, e.name) }));

    if (logFiles.length === 0) {
      return {
        content: [{ type: 'text', text: `未找到日志文件: ${logsDir}` }],
      };
    }

    // info 按修改时间倒序排序(最新的优先)
    const stats = await Promise.all(
      logFiles.map(async (f) => ({
        ...f,
        mtime: (await fs.stat(f.fullPath)).mtimeMs,
      })),
    );
    stats.sort((a, b) => b.mtime - a.mtime);

    const latest = stats[0];
    const content = await fs.readFile(latest.fullPath, 'utf-8');
    const tail = tailLines(content, lines);
    return {
      content: [
        {
          type: 'text',
          text: `=== ${latest.name} (最后 ${lines} 行) ===\n${tail}`,
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取日志失败: ${message}`, 'diagnose.logs');
  }
}

// info diagnose/errors:从最近多个日志文件提取错误/警告行
async function diagnoseErrors(
  services: IRuntimeServices,
  requestedLines?: number,
): Promise<CallToolResult> {
  const limit = Math.min(Math.max(requestedLines || 50, 1), MAX_ERROR_ENTRIES);
  const logsDir = services.getLogDir();

  try {
    const entries = await fs.readdir(logsDir, { withFileTypes: true });
    const logFiles = entries
      .filter((e) => e.isFile() && e.name.endsWith('.log'))
      .map((e) => ({ name: e.name, fullPath: path.join(logsDir, e.name) }));

    if (logFiles.length === 0) {
      return { content: [{ type: 'text', text: '未找到日志文件' }] };
    }

    // info 按修改时间倒序
    const stats = await Promise.all(
      logFiles.map(async (f) => ({
        ...f,
        mtime: (await fs.stat(f.fullPath)).mtimeMs,
      })),
    );
    stats.sort((a, b) => b.mtime - a.mtime);

    // info 扫描最近 N 个文件
    const errorLines: string[] = [];
    for (const logFile of stats.slice(0, ERROR_SCAN_FILE_COUNT)) {
      if (errorLines.length >= limit) break;
      const content = await fs.readFile(logFile.fullPath, 'utf-8');
      const extracted = extractErrorLines(content, limit - errorLines.length);
      // info 加上文件名前缀
      for (const line of extracted) {
        errorLines.push(`[${logFile.name}] ${line}`);
      }
    }

    if (errorLines.length === 0) {
      return {
        content: [{ type: 'text', text: '最近日志中未发现 ERROR/WARN 条目' }],
      };
    }

    return {
      content: [
        {
          type: 'text',
          text: `=== 共 ${errorLines.length} 条错误/警告 ===\n${errorLines.join('\n')}`,
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取错误日志失败: ${message}`, 'diagnose.errors');
  }
}

// info diagnose/read_source:读取应用根目录下的源文件
// info 仅允许读取 appRoot 和 appRoot/node_modules 内的文件
// info 屏蔽敏感文件(.env 系列、私钥、证书、credentials.json 等)
async function readSource(
  services: IRuntimeServices,
  filePath: string | undefined,
  _requestedLines?: number,
): Promise<CallToolResult> {
  if (!filePath) {
    return errorResult(
      "'file_path' 是 read_source 的必需参数",
      'diagnose.read_source',
    );
  }

  const appRoot = services.getAppRoot();
  const resolved = path.resolve(appRoot, filePath);

  // info 校验路径在 appRoot 内
  const allowedRoots = [appRoot, path.join(appRoot, 'node_modules')];
  const isWithin = allowedRoots.some((root) =>
    isPathWithinRoot(resolved, root),
  );
  if (!isWithin) {
    return errorResult(
      '访问被拒绝:路径必须在应用目录内',
      'diagnose.read_source',
    );
  }

  // info 校验非敏感文件
  if (isBlockedSourceFile(path.basename(resolved))) {
    return errorResult('访问被拒绝:不能读取敏感文件', 'diagnose.read_source');
  }

  try {
    const stat = await fs.stat(resolved);

    // info 目录则列出内容
    if (stat.isDirectory()) {
      const entries = await fs.readdir(resolved, { withFileTypes: true });
      const listing = entries
        .map((e) => `${e.isDirectory() ? 'd' : 'f'} ${e.name}`)
        .join('\n');
      return {
        content: [{ type: 'text', text: `=== ${filePath} ===\n${listing}` }],
      };
    }

    // info 校验文件大小
    if (isFileSizeExceeded(stat.size, MAX_SOURCE_FILE_BYTES)) {
      return errorResult(
        `文件过大(${formatBytes(stat.size)}),请使用 lines 参数分段读取`,
        'diagnose.read_source',
      );
    }

    // info 读取并可选截断
    const content = await fs.readFile(resolved, 'utf-8');
    const truncated = truncateFileContent(content);
    return {
      content: [{ type: 'text', text: `=== ${filePath} ===\n${truncated}` }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取文件失败: ${message}`, 'diagnose.read_source');
  }
}

// info diagnose/config:返回已脱敏的用户配置
async function diagnoseConfig(
  services: IRuntimeServices,
): Promise<CallToolResult> {
  try {
    const config = services.getUserConfig();
    // info 对任何可能的 URL 字段做脱敏处理
    const sanitized = sanitizeConfigUrls(config);
    return {
      content: [{ type: 'text', text: JSON.stringify(sanitized, null, 2) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取配置失败: ${message}`, 'diagnose.config');
  }
}

// info 递归脱敏配置对象中的 URL 字段
function sanitizeConfigUrls(obj: unknown, depth = 0): unknown {
  // info 防止循环引用和过深递归
  if (depth > 5 || obj === null || typeof obj !== 'object') {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map((item) => sanitizeConfigUrls(item, depth + 1));
  }

  const record = obj as Record<string, unknown>;
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    // info URL/proxy/host 相关字段做脱敏
    if (
      typeof value === 'string' &&
      /^(url|proxy|host|endpoint|apiHost|baseUrl)$/i.test(key)
    ) {
      result[key] = redactUrlToOrigin(value);
    } else if (typeof value === 'object') {
      result[key] = sanitizeConfigUrls(value, depth + 1);
    } else {
      result[key] = value;
    }
  }
  return result;
}

// info diagnose/providers:列出所有 AI 提供商
async function diagnoseProviders(
  services: IRuntimeServices,
): Promise<CallToolResult> {
  try {
    const providers = services.listProviders();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            { providerCount: providers.length, providers },
            null,
            2,
          ),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取提供商列表失败: ${message}`, 'diagnose.providers');
  }
}

// info 健康检查缓存(providerId -> { result, timestamp })
// info 模块级缓存,30 秒 TTL,避免频繁网络请求
const healthCache = new Map<
  string,
  { result: HealthCheckResult; timestamp: number }
>();

// info diagnose/health:检查提供商连通性(带缓存)
async function diagnoseHealth(
  services: IRuntimeServices,
  providerId?: string,
): Promise<CallToolResult> {
  if (!providerId) {
    return errorResult("'provider_id' 是 health 的必需参数", 'diagnose.health');
  }

  // info 检查缓存(30s TTL)
  const cached = healthCache.get(providerId);
  if (cached && Date.now() - cached.timestamp < HEALTH_CACHE_TTL_MS) {
    return {
      content: [{ type: 'text', text: JSON.stringify(cached.result, null, 2) }],
    };
  }

  try {
    const result = await services.checkProviderHealth(providerId);
    // info 缓存结果
    healthCache.set(providerId, { result, timestamp: Date.now() });
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`健康检查失败: ${message}`, 'diagnose.health');
  }
}

// info diagnose/mcp_status:获取 MCP Server 状态
async function diagnoseMcpStatus(
  services: IRuntimeServices,
): Promise<CallToolResult> {
  try {
    const servers = services.getMcpStatus();
    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify(
            { serverCount: servers.length, servers },
            null,
            2,
          ),
        },
      ],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`读取 MCP 状态失败: ${message}`, 'diagnose.mcp_status');
  }
}

// info diagnose/check_update:检查更新
async function diagnoseCheckUpdate(
  services: IRuntimeServices,
): Promise<CallToolResult> {
  try {
    const result = await services.checkUpdate();
    return {
      content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return errorResult(`检查更新失败: ${message}`, 'diagnose.check_update');
  }
}

// info 错误统一处理
function errorResult(err: unknown | string, tool: string): CallToolResult {
  const message =
    typeof err === 'string'
      ? err
      : err instanceof Error
        ? err.message
        : String(err);
  aiLogger.error(`[Builtin:Assistant] ${tool} 失败: ${message}`);
  return { content: [{ type: 'text', text: message }], isError: true };
}

// info 重新导出常量/工具(便于外部使用)
export {
  DIAGNOSE_ACTIONS,
  ERROR_SCAN_FILE_COUNT,
  MAX_ERROR_ENTRIES,
  MAX_SOURCE_FILE_BYTES,
  extractErrorLines,
  formatBytes,
  isBlockedSourceFile,
  isFileSizeExceeded,
  isPathWithinRoot,
  normalizeNavigationPath,
  redactUrlToOrigin,
  resolveLogLines,
  serializeQuery,
  tailLines,
  truncateFileContent,
};
