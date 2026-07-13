// info Dify 知识库 MCP Server (同步自 Cherry Studio)
// info 提供知识库列表查询和知识库搜索功能，需要 DIFY_KEY 环境变量和 API 地址

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';

const logger = aiLogger;

// info 创建 Dify Knowledge MCP Server 实例
export async function createDifyKnowledgeServer(envs?: Record<string, unknown>): Promise<McpServer> {
  const difyKey = (envs?.DIFY_KEY as string) || '';
  const apiHost = (envs?.DIFY_API_HOST as string) || '';

  if (!difyKey) {
    throw new Error('DIFY_KEY is required for Dify Knowledge MCP server');
  }
  if (!apiHost) {
    throw new Error('DIFY_API_HOST is required for Dify Knowledge MCP server');
  }

  const server = new McpServer({
    name: 'dify-knowledge-server',
    version: '0.1.0',
  });

  async function performListKnowledges(): Promise<Record<string, unknown>[]> {
    const url = `${apiHost.replace(/\/$/, '')}/datasets`;
    const response = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${difyKey}` },
    });
    if (!response.ok) {
      throw new Error(`Dify API 请求失败, 状态码 ${response.status}: ${await response.text()}`);
    }
    const apiResponse = (await response.json()) as { data?: Array<{ id: string; name: string; description?: string }> };
    return (apiResponse?.data || []).map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description || '',
    }));
  }

  async function performSearchKnowledge(id: string, query: string, topK = 6): Promise<string> {
    const url = `${apiHost.replace(/\/$/, '')}/datasets/${id}/retrieve`;
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${difyKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        query,
        retrieval_model: {
          top_k: topK,
          search_method: 'semantic_search',
          reranking_enable: false,
          score_threshold_enabled: false,
        },
      }),
    });

    if (!response.ok) {
      throw new Error(`Dify API 请求失败, 状态码 ${response.status}: ${await response.text()}`);
    }

    const searchResponse = (await response.json()) as {
      query?: { content: string };
      records?: Array<{
        segment: { id: string; content: string; keywords?: string[]; document?: { id: string; name: string } };
        score: number;
      }>;
    };

    if (!searchResponse || !Array.isArray(searchResponse.records)) {
      return '未返回有效结果';
    }

    const header = `### 查询: ${query}\n\n`;
    if (searchResponse.records.length === 0) {
      return header + '未找到相关结果。';
    }

    const body = searchResponse.records
      .map((record, index) => {
        const docName = record.segment.document?.name || '未知文档';
        const content = record.segment.content.trim();
        const score = (record.score * 100).toFixed(1);
        const keywords = record.segment.keywords || [];
        let entry = `#### ${index + 1}. ${docName} (相关度: ${score}%)\n${content}`;
        if (keywords.length > 0) {
          entry += `\n*关键词: ${keywords.join(', ')}*`;
        }
        return entry;
      })
      .join('\n\n');

    return header + `找到 ${searchResponse.records.length} 个结果:\n\n${body}`;
  }

  server.tool(
    'list_knowledges',
    {},
    async () => {
      if (!difyKey || !apiHost) {
        return {
          content: [{ type: 'text' as const, text: 'Dify 配置不完整，请设置 DIFY_KEY 和 DIFY_API_HOST 环境变量' }],
          isError: true,
        };
      }
      try {
        const knowledges = await performListKnowledges();
        const listText =
          knowledges.length > 0
            ? knowledges.map((k) => `- **${k.name}** (ID: ${k.id})\n  ${k.description || '暂无简介'}`).join('\n')
            : '- 未找到知识库。';
        return { content: [{ type: 'text' as const, text: `### 可用知识库:\n\n${listText}` }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DifyKnowledge] list_knowledges 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `获取知识库列表失败: ${msg}` }], isError: true };
      }
    },
  );

  server.tool(
    'search_knowledge',
    {
      id: z.string().describe('知识库 ID'),
      query: z.string().describe('搜索查询字符串'),
      topK: z.number().optional().default(6).describe('返回结果数量（默认 6）'),
    },
    async ({ id, query, topK }) => {
      if (!difyKey || !apiHost) {
        return {
          content: [{ type: 'text' as const, text: 'Dify 配置不完整，请设置 DIFY_KEY 和 DIFY_API_HOST 环境变量' }],
          isError: true,
        };
      }
      try {
        const results = await performSearchKnowledge(id, query, topK);
        return { content: [{ type: 'text' as const, text: results }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[DifyKnowledge] search_knowledge 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `搜索知识库失败: ${msg}` }], isError: true };
      }
    },
  );

  return server;
}
