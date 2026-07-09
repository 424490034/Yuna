// info Sequential Thinking 内置 MCP Server
// info 提供动态反思式思维链工具,纯内存无副作用,全部自动批准

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { ThinkingHistory, type ThoughtData } from './history';

// info 思维工具输入 schema(zod raw shape,SDK 自动转 JSON Schema)
const sequentialThinkingSchema = {
  // info 当前思维步骤内容
  thought: z.string().describe('当前思维步骤内容'),
  // info 是否还需要下一步
  nextThoughtNeeded: z.boolean().describe('是否还需要下一步思维'),
  // info 当前步骤号
  thoughtNumber: z.number().int().min(1).describe('当前思维步骤序号'),
  // info 预估总步数(可动态调整)
  totalThoughts: z.number().int().min(1).describe('预估总思维步数'),
  // info 是否为修订
  isRevision: z.boolean().optional().describe('是否修订之前的思维'),
  // info 修订的目标步骤号
  revisesThought: z.number().int().min(1).optional().describe('被修订的思维步骤号'),
  // info 分支起点步骤号
  branchFromThought: z.number().int().min(1).optional().describe('分支起点的思维步骤号'),
  // info 分支标识
  branchId: z.string().optional().describe('分支标识'),
  // info 是否需要更多步骤
  needsMoreThoughts: z.boolean().optional().describe('是否需要更多思维步骤'),
};

// info 创建 Sequential Thinking server 实例
export function createSequentialThinkingServer(): McpServer {
  const history = new ThinkingHistory();

  const server = new McpServer(
    { name: 'sequentialthinking', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册思维工具
  server.registerTool(
    'sequentialthinking',
    {
      description: `动态反思式思维链工具。用于将复杂问题拆解为多步思维,可在过程中修订、分支、动态调整步数。
适用场景:复杂问题分步、需要纠错的分析、范围不明确的问题、需要跨步骤维持上下文的任务。
参数:thought(当前思维)、nextThoughtNeeded(是否继续)、thoughtNumber(步序)、totalThoughts(预估总步,可上调)、isRevision/revisesThought(修订)、branchFromThought/branchId(分支)、needsMoreThoughts(末尾发现还需更多)。`,
      inputSchema: sequentialThinkingSchema,
    },
    async (args) => {
      const data: ThoughtData = {
        thought: args.thought,
        thoughtNumber: args.thoughtNumber,
        totalThoughts: args.totalThoughts,
        nextThoughtNeeded: args.nextThoughtNeeded,
        isRevision: args.isRevision,
        revisesThought: args.revisesThought,
        branchFromThought: args.branchFromThought,
        branchId: args.branchId,
        needsMoreThoughts: args.needsMoreThoughts,
      };

      try {
        const result = history.processThought(data);
        aiLogger.info(
          `[Builtin:SequentialThinking] 思维 ${result.thoughtNumber}/${result.totalThoughts}(累计 ${result.thoughtHistoryLength})`,
        );
        return {
          content: [{ type: 'text', text: JSON.stringify(result, null, 2) }],
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        aiLogger.error(`[Builtin:SequentialThinking] 处理失败: ${message}`);
        return {
          content: [{ type: 'text', text: JSON.stringify({ error: message, status: 'failed' }) }],
          isError: true,
        };
      }
    },
  );

  return server;
}

