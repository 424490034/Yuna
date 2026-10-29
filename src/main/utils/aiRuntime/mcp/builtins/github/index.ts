// info GitHub CLI 内置 MCP Server
// info 通过本机 gh CLI 暴露只读 GitHub 工具（PR 查看/diff/checks、Actions 运行查看、搜索、仓库查看）
// info gh 未安装时工厂抛错，registry 既有兜底会记录日志并跳过该 server

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';
import { detectGhCli, runGh } from './cli';
import {
  buildPrCheckArgs,
  buildPrDiffArgs,
  buildPrViewArgs,
  buildRepoViewArgs,
  buildRunWatchArgs,
  buildSearchArgs,
  formatSearchOutput,
  ghMissingMessage,
  toToolPayload,
  truncateByLines,
  type GhToolInput,
} from './handlers';

// info 日志前缀
const LOG_TAG = '[BuiltinGithub]';

// info repo 参数描述（owner/repo 或完整 URL 均可）
const repoSchema = z.string().min(1).optional().describe('仓库标识（owner/repo），缺省时 gh 依当前目录解析');

// info 创建 GitHub CLI MCP Server 实例（gh 不可用时抛出引导错误）
export async function createGithubServer(): Promise<McpServer> {
  // info 先探测 gh 可用性，未安装直接抛错（registry 捕获后该 server 不就绪）
  const probe = await detectGhCli();
  if (!probe.available) {
    throw new Error(ghMissingMessage(''));
  }

  const server = new McpServer({
    name: 'github-cli-server',
    version: '0.1.0',
  });

  // info 统一执行：参数映射 → runGh → 结果包装
  async function invoke(args: string[], input: GhToolInput): Promise<{ content: { type: 'text'; text: string }[]; isError?: boolean }> {
    const result = await runGh(args);
    const payload = toToolPayload(result);
    // info diff 类工具按行数截断（maxLines 仅对 diff 生效）
    const text = input.maxLines && args[0] === 'pr' && args[1] === 'diff' ? truncateByLines(payload.text, input.maxLines) : payload.text;
    return { content: [{ type: 'text' as const, text }], ...(payload.isError ? { isError: true } : {}) };
  }

  // info 查看 PR 详情
  server.tool(
    'gh_pr_view',
    {
      repo: repoSchema,
      pr: z.number().int().positive().describe('PR 编号'),
    },
    async (input) => invoke(buildPrViewArgs(input), input),
  );

  // info 查看 PR diff
  server.tool(
    'gh_pr_diff',
    {
      repo: repoSchema,
      pr: z.number().int().positive().describe('PR 编号'),
      maxLines: z.number().int().positive().optional().describe('diff 最大行数，超出截断'),
    },
    async (input) => invoke(buildPrDiffArgs(input), input),
  );

  // info 查看 PR CI 检查状态
  server.tool(
    'gh_pr_check',
    {
      repo: repoSchema,
      pr: z.number().int().positive().describe('PR 编号'),
    },
    async (input) => invoke(buildPrCheckArgs(input), input),
  );

  // info 查看 Actions 运行详情
  server.tool(
    'gh_run_watch',
    {
      repo: repoSchema,
      runId: z.number().int().positive().describe('Actions 运行 id'),
    },
    async (input) => invoke(buildRunWatchArgs(input), input),
  );

  // info GitHub 全局搜索（PR/Issue/仓库）
  server.tool(
    'gh_search',
    {
      query: z.string().min(1).describe('搜索关键词'),
      type: z.enum(['pr', 'issue', 'repo']).optional().default('pr').describe('搜索类型（默认 pr）'),
    },
    async (input) => {
      const result = await runGh(buildSearchArgs(input));
      if (result.code !== 0) {
        const detail = result.stderr.trim() || `gh 退出码 ${result.code}`;
        return { content: [{ type: 'text' as const, text: `gh 命令执行失败：${detail}` }], isError: true };
      }
      return { content: [{ type: 'text' as const, text: formatSearchOutput(result.stdout) }] };
    },
  );

  // info 查看仓库概览
  server.tool(
    'gh_repo_view',
    {
      repo: z.string().min(1).describe('仓库标识（owner/repo）'),
    },
    async (input) => invoke(buildRepoViewArgs(input), input),
  );

  aiLogger.info(`${LOG_TAG} GitHub CLI 内置 server 已创建`);
  return server;
}
