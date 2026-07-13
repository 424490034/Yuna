// info 内置 Python 执行 MCP Server (Pyodide 模式)
// info 通过 pyodide npm 包在 Node.js 中运行 Python，无需系统安装 Python
// info 首次调用时自动下载 WASM 文件并缓存

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { executePython, isPythonAvailable } from '../../../services/PythonService';

const logger = aiLogger;

const DEFAULT_TIMEOUT_MS = 60_000;
const MIN_TIMEOUT_MS = 1_000;
const MAX_TIMEOUT_MS = 10 * 60 * 1_000;

// info 创建 Python MCP Server 实例
export async function createPythonServer(): Promise<McpServer> {
  const server = new McpServer({
    name: 'python-server',
    version: '0.1.0',
  });

  server.tool(
    'python_execute',
    {
      code: z.string().min(1, 'code 不能为空').describe('要执行的 Python 3 代码'),
      timeout: z
        .number()
        .positive()
        .optional()
        .default(DEFAULT_TIMEOUT_MS)
        .describe('超时时间（毫秒，默认 60000，最长 10 分钟）'),
    },
    async ({ code, timeout }) => {
      const clampedTimeout = Math.min(
        Math.max(timeout ?? DEFAULT_TIMEOUT_MS, MIN_TIMEOUT_MS),
        MAX_TIMEOUT_MS,
      );

      try {
        const available = await isPythonAvailable();
        if (!available) {
          return {
            content: [{ type: 'text' as const, text: 'Python 运行时未就绪（首次使用需要下载约 10MB WASM 文件）' }],
            isError: true,
          };
        }

        const result = await executePython(code, clampedTimeout);
        return { content: [{ type: 'text' as const, text: result }] };
      } catch (error) {
        const errorMessage = error instanceof Error ? error.message : String(error);
        logger.error(`Python 执行错误: ${errorMessage}`);
        return {
          content: [{ type: 'text' as const, text: `Python 执行失败: ${errorMessage}` }],
          isError: true,
        };
      }
    },
  );

  return server;
}
