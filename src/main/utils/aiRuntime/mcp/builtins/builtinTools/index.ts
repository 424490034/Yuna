// info 内置工具 MCP Server
// info 暴露网页搜索/抓取、知识库检索/读取/列表/管理、图像生成等内置能力
// info 让 Claude Code 等外部 Agent 能通过 MCP 协议调用本平台已有的工具核心逻辑
// info 工具命名与审批白名单保持一致,便于策略统一管理

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { webSearchService } from '../../../../ai/tools/openclaw/web/WebSearchService';
import { AIKnowledgeStore } from '../../../../nodeServer/store/ai/knowledge';
import { KnowledgeSearchService } from '../../../../ai/tools/repository/KnowledgeSearchService';
import { EmbeddingService } from '../../../../ai/tools/repository/EmbeddingService';
import { reindexItem } from '../../../../ai/tools/repository/ReindexService';
import { KnowledgeLockManager } from '../../../core/KnowledgeLockManager';
import { AIControlModel } from '../../../../nodeServer/store/ai/control';
import { scrapeUrls } from '../../../../ai/tools/websearch/scrapers/registry';
import type { ScrapeResult, ScrapeFailure } from '../../../../ai/tools/websearch/scrapers/types';

export const WEB_SEARCH_TOOL_NAME = 'web_search';
export const WEB_FETCH_TOOL_NAME = 'web_fetch';
export const WEB_SCRAPE_TOOL_NAME = 'web_scrape';
export const KB_SEARCH_TOOL_NAME = 'kb_search';
export const KB_READ_TOOL_NAME = 'kb_read';
export const KB_LIST_TOOL_NAME = 'kb_list';
export const KB_MANAGE_TOOL_NAME = 'kb_manage';
import { GENERATE_IMAGE_TOOL_NAME } from '../../../../../../shared/ai/generateImageTool';
export { GENERATE_IMAGE_TOOL_NAME };
export const REPORT_ARTIFACTS_TOOL_NAME = 'report_artifacts';

// info 工具名集合(用于白名单匹配和测试)
export const YUNA_BUILTIN_TOOL_NAMES = [
  WEB_SEARCH_TOOL_NAME,
  WEB_FETCH_TOOL_NAME,
  WEB_SCRAPE_TOOL_NAME,
  KB_SEARCH_TOOL_NAME,
  KB_READ_TOOL_NAME,
  KB_LIST_TOOL_NAME,
  KB_MANAGE_TOOL_NAME,
  GENERATE_IMAGE_TOOL_NAME,
  REPORT_ARTIFACTS_TOOL_NAME,
] as const;

// info 网页搜索结果项类型
interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
}

// info 网页搜索/抓取响应类型
interface WebSearchResponse {
  results: WebSearchResultItem[];
}

// info 网页搜索错误输出类型
interface WebSearchErrorOutput {
  error: string;
}

// info kb__read 单页最大字符数(约 8000 字)
const KB_READ_CHARS_PER_PAGE = 8000;

// info 执行 web_search 工具
// info 复用 yuan-platform 的 webSearchService.searchKeywords 核心
export async function executeWebSearch(args: { query: string }): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  try {
    const response = await webSearchService.searchKeywords({
      keywords: [args.query],
    });

    const results: WebSearchResultItem[] = response.results.map((r) => ({
      title: r.title,
      url: r.url,
      content: r.content,
    }));

    aiLogger.info(
      `[cherryBuiltinTools:web_search] 搜索成功: query=${args.query}, results=${results.length}`,
    );

    const output: WebSearchResponse = { results };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(
      `[cherryBuiltinTools:web_search] 搜索失败: query=${args.query}, error=${errorMsg}`,
    );
    const output: WebSearchErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info 执行 web_fetch 工具
// info 复用 yuan-platform 的 webSearchService.fetchUrls 核心
export async function executeWebFetch(args: { urls: string[] }): Promise<{
  content: Array<{ type: 'text'; text: string }>;
}> {
  try {
    const response = await webSearchService.fetchUrls({ urls: args.urls });

    const results: WebSearchResultItem[] = response.results.map((r) => ({
      title: r.title,
      url: r.url,
      content: r.content,
    }));

    aiLogger.info(
      `[cherryBuiltinTools:web_fetch] 抓取成功: urls=${args.urls.length}, results=${results.length}`,
    );

    const output: WebSearchResponse = { results };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(
      `[cherryBuiltinTools:web_fetch] 抓取失败: urls=${args.urls.join(',')}, error=${errorMsg}`,
    );
    const output: WebSearchErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info web_scrape 单页最大字符数默认值
const WEB_SCRAPE_DEFAULT_MAX_CHARS = 20000;

// info web_scrape 成功输出类型
interface WebScrapeSuccessOutput {
  // info 抓取成功结果列表
  results: Array<{
    title: string;
    url: string;
    content: string;
    fetchedAt: string;
  }>;
  // info 抓取失败列表
  failures: Array<{ url: string; error: string }>;
}

// info web_scrape 错误输出类型
interface WebScrapeErrorOutput {
  error: string;
}

// info 执行 web_scrape 工具
// info 复用精选站点抓取器 registry.scrapeUrls 核心(17 站专用解析 + 通用 HTML 降级)
export async function executeWebScrape(args: {
  urls: string[];
  maxLength?: number;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    const { urls, maxLength = WEB_SCRAPE_DEFAULT_MAX_CHARS } = args;

    // info 调用批量抓取入口
    const batch = await scrapeUrls(urls);

    // info 按单页最大字符数截断正文
    const results: ScrapeResult[] = batch.results.map((item) => ({
      ...item,
      content:
        item.content.length > maxLength
          ? `${item.content.slice(0, maxLength)}…(已截断)`
          : item.content,
    }));
    const failures: ScrapeFailure[] = batch.failures;

    aiLogger.info(
      `[cherryBuiltinTools:web_scrape] 抓取成功: urls=${urls.length}, results=${results.length}, failures=${failures.length}`,
    );

    const output: WebScrapeSuccessOutput = { results, failures };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(
      `[cherryBuiltinTools:web_scrape] 抓取失败: urls=${args.urls.join(',')}, error=${errorMsg}`,
    );
    const output: WebScrapeErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info kb_search 搜索结果项类型
interface KbSearchResultItem {
  title: string;
  content: string;
  score: number;
  source: string;
  baseId: number;
  itemId: string;
}

// info kb_search 成功输出类型
interface KbSearchSuccessOutput {
  results: KbSearchResultItem[];
}

// info kb_search 错误输出类型
interface KbSearchErrorOutput {
  error: string;
}

// info 执行 kb_search 工具
// info 复用 yuan-platform 的 KnowledgeSearchService.search + EmbeddingService 核心逻辑
export async function executeKbSearch(args: {
  knowledgeBaseId: number;
  query: string;
  documentCount?: number;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    const { knowledgeBaseId, query, documentCount = 5 } = args;

    // info 在 per-base 锁保护下执行搜索,同一知识库的搜索请求串行执行
    return await KnowledgeLockManager.getInstance().runExclusive(
      knowledgeBaseId,
      async () => {
        // info 获取知识库详情
        const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
        if (!base) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({
                  error: `未找到ID为 ${knowledgeBaseId} 的知识库`,
                }),
              },
            ],
          };
        }

        // info 生成查询向量(向量/混合模式需要)
        let queryVector: number[] | undefined;
        const supportsVector =
          base.searchMode === 'hybrid' || base.searchMode === 'vector';

        if (supportsVector && base.embeddingModelId) {
          queryVector =
            (await EmbeddingService.generateEmbedding(
              base.embeddingModelId,
              query,
            )) ?? undefined;
        }

        // info 调用搜索服务
        const searchResults = await KnowledgeSearchService.search({
          query,
          knowledgeBaseId,
          queryVector,
          topK: documentCount,
        });

        // info 转换为输出格式
        const results: KbSearchResultItem[] = searchResults.map((r) => ({
          title: r.itemName,
          content: r.content,
          score: r.score,
          source: r.itemPath,
          baseId: r.baseId,
          itemId: r.itemId,
        }));

        aiLogger.info(
          `[cherryBuiltinTools:kb_search] 搜索成功: kbId=${knowledgeBaseId}, query="${query}", results=${results.length}`,
        );

        const output: KbSearchSuccessOutput = { results };
        return { content: [{ type: 'text', text: JSON.stringify(output) }] };
      },
    );
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[cherryBuiltinTools:kb_search] 搜索失败: ${errorMsg}`);
    const output: KbSearchErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info kb_read 分页读取结果类型
interface KbReadSuccessOutput {
  itemId: string;
  itemName: string;
  page: number;
  totalPages: number;
  content: string;
  hasNext: boolean;
}

// info 执行 kb_read 工具
// info 复用 yuan-platform 的 AIKnowledgeStore 分页读取核心逻辑
export async function executeKbRead(args: {
  knowledgeBaseId: number;
  itemId: string;
  page?: number;
  grep?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    const { knowledgeBaseId, itemId, page = 1, grep } = args;

    // info 获取知识项
    const item = await AIKnowledgeStore.getItemById(itemId);
    if (!item) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: `未找到知识项: ${itemId}` }),
          },
        ],
      };
    }

    // info 校验知识项归属
    if (item.baseId !== knowledgeBaseId) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({ error: '知识项不属于指定的知识库' }),
          },
        ],
      };
    }

    // info 获取所有分块
    const chunks = await AIKnowledgeStore.getChunksByItemId(itemId);
    if (chunks.length === 0) {
      return {
        content: [
          { type: 'text', text: JSON.stringify({ error: '该知识项没有内容' }) },
        ],
      };
    }

    // info 拼接完整文本
    let fullContent = chunks.map((c) => c.content).join('\n\n');

    // info 可选 grep 过滤
    if (grep) {
      const lines = fullContent.split('\n');
      const filtered = lines.filter((line) =>
        line.toLowerCase().includes(grep.toLowerCase()),
      );
      fullContent = filtered.join('\n');
    }

    // info 分页
    const totalPages = Math.max(
      1,
      Math.ceil(fullContent.length / KB_READ_CHARS_PER_PAGE),
    );
    const currentPage = Math.min(page, totalPages);
    const startIndex = (currentPage - 1) * KB_READ_CHARS_PER_PAGE;
    const pageContent = fullContent.slice(
      startIndex,
      startIndex + KB_READ_CHARS_PER_PAGE,
    );

    aiLogger.info(
      `[cherryBuiltinTools:kb_read] 读取成功: itemId=${itemId}, page=${currentPage}/${totalPages}`,
    );

    const output: KbReadSuccessOutput = {
      itemId,
      itemName: item.name,
      page: currentPage,
      totalPages,
      content: pageContent,
      hasNext: currentPage < totalPages,
    };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[cherryBuiltinTools:kb_read] 读取失败: ${errorMsg}`);
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: errorMsg }) }],
    };
  }
}

// info 执行 kb_list 工具
// info 复用 yuan-platform 的 AIKnowledgeStore 列表/详情核心逻辑
export async function executeKbList(args: {
  repositoryId?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    const { repositoryId } = args;

    if (repositoryId) {
      // info 获取指定知识库的详情及其文件列表
      const id = Number(repositoryId);
      if (isNaN(id)) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: `无效的知识库ID: ${repositoryId}`,
              }),
            },
          ],
        };
      }

      const base = await AIKnowledgeStore.getKnowledgeDetail(id);
      if (!base) {
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: `未找到ID为 ${repositoryId} 的知识库`,
              }),
            },
          ],
        };
      }

      const items = await AIKnowledgeStore.getItemsByBaseId(id);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              knowledgeBase: {
                id: base.id,
                name: base.name,
                description: base.description,
                status: base.status,
                documentCount: base.documentCount,
              },
              items: items.map((item) => ({
                id: item.id,
                name: item.name,
                path: item.path,
                status: item.status,
                chunkCount: item.chunkCount,
              })),
            }),
          },
        ],
      };
    }

    // info 返回所有知识库列表
    const { list } = await AIKnowledgeStore.getKnowledgeList(1, 1000);
    aiLogger.info('[cherryBuiltinTools:kb_list] 查询成功: 返回所有知识库列表');

    return {
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            knowledgeBases: list.map((base) => ({
              id: base.id,
              name: base.name,
              description: base.description,
              status: base.status,
              documentCount: base.documentCount,
            })),
          }),
        },
      ],
    };
  } catch (error) {
    aiLogger.error(
      `[cherryBuiltinTools:kb_list] 查询失败: error=${String(error)}`,
    );
    return {
      content: [
        { type: 'text', text: JSON.stringify({ error: String(error) }) },
      ],
    };
  }
}

// info kb_manage 管理操作成功输出类型
interface KbManageSuccessOutput {
  action: string;
  success: boolean;
  message: string;
}

// info 执行 kb_manage 工具
// info 复用 yuan-platform 的 AIKnowledgeStore + reindexItem 核心逻辑
export async function executeKbManage(args: {
  action: 'add' | 'delete' | 'refresh';
  knowledgeBaseId: number;
  itemId?: string;
  filePath?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    const { action, knowledgeBaseId, itemId, filePath } = args;

    // info 获取知识库详情
    const base = await AIKnowledgeStore.getKnowledgeDetail(knowledgeBaseId);
    if (!base) {
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              error: `未找到ID为 ${knowledgeBaseId} 的知识库`,
            }),
          },
        ],
      };
    }

    switch (action) {
      case 'add': {
        // info 添加文件到知识库
        if (!filePath) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: 'add 操作需要 filePath 参数' }),
              },
            ],
          };
        }

        const fullPath = `${base.rootPath}/${filePath}`;
        const fileName = filePath.split('/').pop() || filePath;

        // info 创建知识项记录
        const now = Date.now();
        const item = await AIKnowledgeStore.createItem({
          baseId: knowledgeBaseId,
          type: 'file',
          path: fullPath,
          name: fileName,
          status: 'idle',
          chunkCount: 0,
          createdAt: now,
          updatedAt: now,
        });

        // info 触发重新索引
        await reindexItem(base, item.id, fullPath);

        aiLogger.info(
          `[cherryBuiltinTools:kb_manage] 添加成功: ${fileName} -> itemId=${item.id}`,
        );

        const output: KbManageSuccessOutput = {
          action: 'add',
          success: true,
          message: `文件 ${fileName} 已添加并索引，itemId=${item.id}`,
        };
        return { content: [{ type: 'text', text: JSON.stringify(output) }] };
      }

      case 'delete': {
        // info 删除知识项
        if (!itemId) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: 'delete 操作需要 itemId 参数' }),
              },
            ],
          };
        }

        const item = await AIKnowledgeStore.getItemById(itemId);
        if (!item || item.baseId !== knowledgeBaseId) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: '知识项不存在或不属于该知识库' }),
              },
            ],
          };
        }

        await AIKnowledgeStore.deleteItem(itemId);

        aiLogger.info(
          `[cherryBuiltinTools:kb_manage] 删除成功: itemId=${itemId}`,
        );

        const output: KbManageSuccessOutput = {
          action: 'delete',
          success: true,
          message: `知识项 ${item.name} 已删除`,
        };
        return { content: [{ type: 'text', text: JSON.stringify(output) }] };
      }

      case 'refresh': {
        // info 刷新索引
        if (!itemId) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: 'refresh 操作需要 itemId 参数' }),
              },
            ],
          };
        }

        const item = await AIKnowledgeStore.getItemById(itemId);
        if (!item || item.baseId !== knowledgeBaseId) {
          return {
            content: [
              {
                type: 'text',
                text: JSON.stringify({ error: '知识项不存在或不属于该知识库' }),
              },
            ],
          };
        }

        await reindexItem(base, item.id, item.path);

        aiLogger.info(
          `[cherryBuiltinTools:kb_manage] 刷新成功: itemId=${itemId}`,
        );

        const output: KbManageSuccessOutput = {
          action: 'refresh',
          success: true,
          message: `知识项 ${item.name} 已重新索引`,
        };
        return { content: [{ type: 'text', text: JSON.stringify(output) }] };
      }

      default:
        return {
          content: [
            {
              type: 'text',
              text: JSON.stringify({
                error: `未知操作: ${action},应为 add/delete/refresh`,
              }),
            },
          ],
        };
    }
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[cherryBuiltinTools:kb_manage] 管理失败: ${errorMsg}`);
    return {
      content: [{ type: 'text', text: JSON.stringify({ error: errorMsg }) }],
    };
  }
}

// info 图像生成成功输出类型
interface GenerateImageSuccessOutput {
  success: boolean;
  images: string[];
  message: string;
}

// info 图像生成错误输出类型
interface GenerateImageErrorOutput {
  error: string;
}

// info 执行 generate_image 工具
// info 复用 yuan-platform 的 SeedreamImageAgent 核心逻辑
// info 当 AIControl.imageModelId 未配置时返回明确错误
export async function executeGenerateImage(args: {
  prompt: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  try {
    // info 读取全局 AI 配置,检查图像生成模型是否配置
    const config = AIControlModel.query();
    if (!config.imageModelId) {
      const output: GenerateImageErrorOutput = {
        error: '未配置图像生成模型,请在设置中配置 imageModelId',
      };
      return { content: [{ type: 'text', text: JSON.stringify(output) }] };
    }

    // info 惰性加载 SeedreamImageAgent：避免 registry 动态 chunk 与主 chunk 静态共享该模块，
    // info 规避 rolldown 跨 chunk 初始化缺陷（未加前缀的 init_seedreamImage 调用导致 ReferenceError）
    const { SeedreamImageAgent } = await import('../../../../ai/aiImage/seedreamImage');

    // info 调用 SeedreamImageAgent 生成图像
    const agent = SeedreamImageAgent.getInstance();
    const result = await agent.generateImage({
      prompt: args.prompt,
      model: config.imageModelId,
    });

    aiLogger.info(
      `[cherryBuiltinTools:generate_image] 生成成功: prompt="${args.prompt}"`,
    );

    // info 从响应中提取图像 URL 列表
    const images = extractImageUrls(result);

    const output: GenerateImageSuccessOutput = {
      success: true,
      images,
      message: `已生成 ${images.length} 张图像`,
    };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(`[cherryBuiltinTools:generate_image] 生成失败: ${errorMsg}`);
    const output: GenerateImageErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info 从图像生成响应中提取图像 URL 列表
// info 兼容 SeedreamImageAgent 的 chat/completions 响应格式
function extractImageUrls(response: unknown): string[] {
  // info 响应为对象类型
  if (typeof response !== 'object' || response === null) {
    return [];
  }

  const obj = response as Record<string, unknown>;
  const choices = obj.choices as Array<Record<string, unknown>> | undefined;

  // info 优先从 choices 中提取
  if (Array.isArray(choices)) {
    const urls: string[] = [];
    for (const choice of choices) {
      const message = choice.message as Record<string, unknown> | undefined;
      const content = message?.content;
      // info content 为字符串时直接收集
      if (typeof content === 'string') {
        urls.push(content);
        continue;
      }
      // info content 为数组时提取 image_url
      if (Array.isArray(content)) {
        for (const part of content) {
          const imageUrl = (part as Record<string, unknown>)?.image_url as
            Record<string, unknown> | undefined;
          const url = imageUrl?.url;
          if (typeof url === 'string') {
            urls.push(url);
          }
        }
      }
    }
    return urls;
  }

  // info 回退:直接查找 data 字段
  const data = obj.data as Array<Record<string, unknown>> | undefined;
  if (Array.isArray(data)) {
    const urls: string[] = [];
    for (const item of data) {
      const url = item.url as string | undefined;
      if (typeof url === 'string') {
        urls.push(url);
      }
    }
    return urls;
  }

  return [];
}

// info 执行 report_artifacts 工具
// info 声明最终交付物文件
// info 纯声明式工具,确认记录即可
export async function executeReportArtifacts(args: {
  artifacts: Array<{ path: string; description?: string }>;
  summary?: string;
}): Promise<{ content: Array<{ type: 'text'; text: string }> }> {
  const { artifacts, summary } = args;
  aiLogger.info(
    `[cherryBuiltinTools:report_artifacts] 记录 ${artifacts.length} 个交付物`,
  );

  const message = summary
    ? `已记录 ${artifacts.length} 个交付物: ${summary}`
    : `已记录 ${artifacts.length} 个交付物`;

  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify({
          message,
          artifacts: artifacts.map((a) => ({
            path: a.path,
            description: a.description,
          })),
        }),
      },
    ],
  };
}

// info 创建内置工具 MCP Server
// info 每个会话独立构造,工具核心逻辑复用 yuan-platform 已有实现
export async function createYunaBuiltinToolsServer(): Promise<McpServer> {
  const server = new McpServer(
    { name: 'yuna-tools', version: '1.0.0' },
    { capabilities: { tools: {} } },
  );

  // info 注册 web_search 工具
  server.registerTool(
    WEB_SEARCH_TOOL_NAME,
    {
      description:
        '搜索网络获取当前信息、新闻和实时数据。可多次调用以扩大覆盖范围。' +
        '在最终回答中通过 URL 引用来源。',
      inputSchema: {
        query: z
          .string()
          .trim()
          .min(2, '查询至少 2 个字符')
          .max(200, '查询应简洁,长问题请拆分为多次搜索')
          .describe('自包含的搜索查询,不得使用代词或上下文依赖引用'),
      },
    },
    async (args) => executeWebSearch(args as { query: string }),
  );

  // info 注册 web_fetch 工具
  server.registerTool(
    WEB_FETCH_TOOL_NAME,
    {
      description:
        '从一个或多个已知 URL 抓取可读内容。当已有具体 URL 时使用,否则先调用 web_search。',
      inputSchema: {
        urls: z
          .array(z.string().trim().url('URL 必须有效'))
          .min(1)
          .max(20, '单次最多抓取 20 个 URL')
          .describe('要抓取的网页 URL 列表'),
      },
    },
    async (args) => executeWebFetch(args as { urls: string[] }),
  );

  // info 注册 web_scrape 工具
  server.registerTool(
    WEB_SCRAPE_TOOL_NAME,
    {
      description:
        '从精选站点(arXiv/npm/PyPI/GitHub/MDN/Stack Overflow/Wikipedia/HN/crates.io/NuGet/PubMed/Semantic Scholar/bioRxiv/Crossref/Open Library/Reddit/YouTube)' +
        '抓取结构化正文,其他站点自动降级为通用网页抓取。当已有具体 URL 且需要高质量正文时使用。',
      inputSchema: {
        urls: z
          .array(z.string().trim().url('URL 必须有效'))
          .min(1, '至少提供一个 URL')
          .max(10, '单次最多抓取 10 个 URL')
          .describe('要抓取的网页 URL 列表(1-10 个)'),
        maxLength: z
          .number()
          .int()
          .min(500)
          .max(100000)
          .optional()
          .describe('单页正文最大字符数,默认 20000'),
      },
    },
    async (args) =>
      executeWebScrape(
        args as {
          urls: string[];
          maxLength?: number;
        },
      ),
  );

  // info 注册 kb_search 工具
  server.registerTool(
    KB_SEARCH_TOOL_NAME,
    {
      description:
        '在知识库中执行语义搜索,支持混合/向量/关键词三种模式。' +
        '返回包含 title/content/score/source/baseId/itemId 的结果列表。',
      inputSchema: {
        knowledgeBaseId: z.number().int().describe('知识库 ID'),
        query: z.string().min(2).max(500).describe('搜索查询语句,自然语言描述'),
        documentCount: z
          .number()
          .int()
          .min(1)
          .max(50)
          .optional()
          .describe('返回结果数,默认 5'),
      },
    },
    async (args) =>
      executeKbSearch(
        args as {
          knowledgeBaseId: number;
          query: string;
          documentCount?: number;
        },
      ),
  );

  // info 注册 kb_read 工具
  server.registerTool(
    KB_READ_TOOL_NAME,
    {
      description:
        '分页读取知识库文档内容(每页约 8000 字),支持关键词过滤。' +
        '通过 itemId(来自 kb_search 或 kb_list)定位具体知识项。',
      inputSchema: {
        knowledgeBaseId: z.number().int().describe('知识库 ID'),
        itemId: z.string().describe('知识项 ID(来自 kb_search 或 kb_list)'),
        page: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('页码,从 1 开始,默认 1'),
        grep: z
          .string()
          .optional()
          .describe('可选的关键词过滤,仅返回包含此关键词的内容'),
      },
    },
    async (args) =>
      executeKbRead(
        args as {
          knowledgeBaseId: number;
          itemId: string;
          page?: number;
          grep?: string;
        },
      ),
  );

  // info 注册 kb_list 工具
  server.registerTool(
    KB_LIST_TOOL_NAME,
    {
      description:
        '获取知识库列表或特定知识库的目录索引。' +
        '不提供 repositoryId 时返回所有知识库列表,提供时返回该知识库的知识项列表。',
      inputSchema: {
        repositoryId: z
          .string()
          .optional()
          .describe('知识库 ID,不提供则返回所有知识库列表'),
      },
    },
    async (args) => executeKbList(args as { repositoryId?: string }),
  );

  // info 注册 kb_manage 工具
  server.registerTool(
    KB_MANAGE_TOOL_NAME,
    {
      description:
        '管理知识库内容(添加文件/删除文档/刷新索引),需要用户审批。' +
        '操作类型: add=添加文件(需 filePath), delete=删除知识项(需 itemId), refresh=刷新索引(需 itemId)。',
      inputSchema: {
        action: z
          .enum(['add', 'delete', 'refresh'])
          .describe(
            '操作类型: add=添加文件, delete=删除文档, refresh=刷新索引',
          ),
        knowledgeBaseId: z.number().int().describe('知识库 ID'),
        itemId: z
          .string()
          .optional()
          .describe('知识项 ID(delete/refresh 时需要)'),
        filePath: z
          .string()
          .optional()
          .describe('文件路径(add 时需要,相对知识库根目录)'),
      },
    },
    async (args) =>
      executeKbManage(
        args as {
          action: 'add' | 'delete' | 'refresh';
          knowledgeBaseId: number;
          itemId?: string;
          filePath?: string;
        },
      ),
  );

  // info 注册 generate_image 工具
  server.registerTool(
    GENERATE_IMAGE_TOOL_NAME,
    {
      description:
        '根据文本提示生成图像。需要预先在设置中配置 imageModelId。' +
        '返回生成图像的 URL 列表。',
      inputSchema: {
        prompt: z
          .string()
          .min(1)
          .max(4000)
          .describe('图像生成提示词,描述要生成的图像内容'),
      },
    },
    async (args) => executeGenerateImage(args as { prompt: string }),
  );

  // info 注册 report_artifacts 工具
  // info 声明最终交付物文件
  server.registerTool(
    REPORT_ARTIFACTS_TOOL_NAME,
    {
      description:
        '声明任务的最终交付物文件。在任务完成、所有文件产出后调用一次。' +
        '传入最终文件路径和可选的一行摘要。仅列出最终交付物,省略中间文件、临时文件。',
      inputSchema: {
        artifacts: z
          .array(
            z.object({
              path: z
                .string()
                .trim()
                .min(1)
                .describe('最终交付物文件的绝对路径或相对于工作区的路径'),
              description: z
                .string()
                .trim()
                .min(1)
                .optional()
                .describe('文件的一行描述'),
            }),
          )
          .min(1)
          .describe('最终交付物文件列表'),
        summary: z.string().trim().min(1).optional().describe('产出的单行摘要'),
      },
    },
    async (args) =>
      executeReportArtifacts(
        args as {
          artifacts: Array<{ path: string; description?: string }>;
          summary?: string;
        },
      ),
  );

  return server;
}

// info 构建内置工具使用指导段落
// info 由 PromptBuilder 在 availableTools 包含内置工具时注入
export function buildYunaBuiltinToolsGuidance(): string {
  return `## 内置工具使用指导

你可以使用以下内置工具获取信息和管理工作:

- \`web_search\`: 网络搜索。当用户询问最新信息、新闻或实时数据时使用,可多次调用以扩大覆盖范围。
- \`web_fetch\`: 网页抓取。当已有具体 URL 时使用,获取网页可读内容。先调用 web_search 获取 URL。
- \`web_scrape\`: 精选站点结构化抓取。针对 arXiv/npm/PyPI/GitHub/MDN/Stack Overflow/Wikipedia/HN/crates.io/NuGet/PubMed/Semantic Scholar/bioRxiv/Crossref/Open Library/Reddit/YouTube 等 17 个站点返回高质量正文,其他站点自动降级为通用抓取;单次最多 10 个 URL,可用 maxLength 控制单页字符上限。
- \`kb_search\`: 知识库语义搜索。在指定知识库中搜索相关内容,返回标题、内容、分数、来源等信息。
- \`kb_read\`: 知识库分页读取。通过 itemId 读取知识项的具体内容,每页约 8000 字,支持关键词过滤。
- \`kb_list\`: 知识库列表。查看所有知识库或指定知识库的知识项列表。
- \`kb_manage\`: 知识库管理(需审批)。添加文件、删除文档或刷新索引。
- \`generate_image\`: 图像生成(需审批)。根据文本提示生成图像,需预先配置 imageModelId。
- \`report_artifacts\`: 声明交付物。在任务完成时调用,列出最终产出的文件路径和可选摘要。

使用原则:
- 优先使用 kb_search 和 kb_read 查询知识库,避免重复抓取
- 网络信息获取使用 web_search,已有 URL 时使用 web_fetch
- kb_manage 和 generate_image 涉及副作用,需用户审批
- 长文档使用 kb_read 分页读取,通过 page 参数翻页
- 任务完成后调用 report_artifacts 声明最终交付物`;
}
