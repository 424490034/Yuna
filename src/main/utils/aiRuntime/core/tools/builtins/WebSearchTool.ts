import { tool as aiTool } from 'ai';
import { z } from 'zod';
import type { ToolEntry } from '../types';
import { aiLogger } from '../../../../logger';
import { webSearchService } from '../../../../ai/tools/openclaw/web/WebSearchService';

// 定义 web__search 工具的输入 Schema
const webSearchInputSchema = z.object({
  query: z
    .string()
    .trim()
    .min(2, 'Query must be at least 2 characters')
    .max(200, 'Query should be concise')
    .describe(
      'Self-contained web search query. MUST NOT use pronouns ("it", "their") or context-dependent ' +
        'references; expand the topic from earlier messages when the user asks a follow-up.',
    ),
});

// 定义 web__fetch 工具的输入 Schema
const webFetchInputSchema = z.object({
  urls: z
    .array(z.string().trim().url('URL must be valid'))
    .min(1)
    .max(20, 'Fetch at most 20 URLs per call')
    .describe(
      'Absolute web page URLs to fetch and summarize. Use web__search first when you do not know the URL.',
    ),
});

/**
 * 搜索结果项类型
 */
interface WebSearchResultItem {
  title: string;
  url: string;
  content: string;
}

/**
 * 搜索结果类型
 */
interface WebSearchSuccessOutput {
  results: WebSearchResultItem[];
}

/**
 * 搜索错误类型
 */
interface WebSearchErrorOutput {
  error: string;
}

// info 创建 web__fetch 内置工具的 ToolEntry
// info 命名空间 'web'，defer: 'auto'，适用于所有 Feature
export function createWebFetchToolEntry(): ToolEntry {
  return {
    name: 'web__fetch',
    namespace: 'web',
    description:
      'Fetch the readable content from one or more known web page URLs. ' +
      'Use this when you already have specific URLs from the user, prior context, or web__search. ' +
      "Don't use this when you only have a topic or question; call web__search first. " +
      'Cite sources by URL in your final answer.',
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        'Fetch the readable content from one or more known web page URLs. ' +
        'Use web__search first when you do not know the URL.',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: webFetchInputSchema as any,
      execute: async (input: { urls: string[] }): Promise<string> => {
        try {
          const response = await webSearchService.fetchUrls({ urls: input.urls });

          const results: WebSearchResultItem[] = response.results.map(
            (r: { title: string; url: string; content: string }) => ({
              title: r.title,
              url: r.url,
              content: r.content,
            }),
          );

          aiLogger.info(
            `[web__fetch] 抓取成功: urls=${input.urls.length}, results=${results.length}`,
          );

          const output: WebSearchSuccessOutput = { results };
          return JSON.stringify(output);
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(
            `[web__fetch] 抓取失败: urls=${input.urls.join(',')}, error=${errorMsg}`,
          );

          const output: WebSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}

// info 创建 web__search 内置工具的 ToolEntry
// info 命名空间 'web'，defer: 'auto'，适用于所有 Feature
export function createWebSearchToolEntry(): ToolEntry {
  return {
    name: 'web__search',
    namespace: 'web',
    description:
      'Search the web for current information, news, and real-time data. ' +
      'Use this when the user asks about recent events, current prices, or live data. ' +
      'You may call this multiple times with different queries to broaden coverage. ' +
      'Cite sources by URL in your final answer.',
    defer: 'auto',
    applies: () => true,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    tool: aiTool({
      description:
        'Search the web for current information. ' +
        'You may call this multiple times with different queries to broaden coverage.',
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      inputSchema: webSearchInputSchema as any,
      execute: async (input: { query: string }): Promise<string> => {
        try {
          const response = await webSearchService.searchKeywords({
            keywords: [input.query],
          });

          const results: WebSearchResultItem[] = response.results.map(
            (r: { title: string; url: string; content: string }) => ({
              title: r.title,
              url: r.url,
              content: r.content,
            }),
          );

          aiLogger.info(
            `[web__search] 搜索成功: query=${input.query}, results=${results.length}`,
          );

          const output: WebSearchSuccessOutput = { results };
          return JSON.stringify(output);
        } catch (error) {
          const errorMsg =
            error instanceof Error ? error.message : String(error);
          aiLogger.error(
            `[web__search] 搜索失败: query=${input.query}, error=${errorMsg}`,
          );

          const output: WebSearchErrorOutput = { error: errorMsg };
          return JSON.stringify(output);
        }
      },
    }),
  };
}