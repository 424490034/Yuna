// info web_scrape 内置工具实现
// info 复用精选站点抓取器 registry.scrapeUrls 核心,提供结构化正文批量抓取能力

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { aiLogger } from '../../../../logger';
import { catalogToolDesc } from '../../../core/tools/builtins/catalogToolDesc';
import { scrapeUrls } from '../../../../ai/tools/websearch/scrapers/registry';
import type {
  ScrapeResult,
  ScrapeFailure,
} from '../../../../ai/tools/websearch/scrapers/types';

// info 工具名常量
export const WEB_SCRAPE_TOOL_NAME = 'web_scrape';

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
      `[yunaBuiltinTools:web_scrape] 抓取成功: urls=${urls.length}, results=${results.length}, failures=${failures.length}`,
    );

    const output: WebScrapeSuccessOutput = { results, failures };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    aiLogger.error(
      `[yunaBuiltinTools:web_scrape] 抓取失败: urls=${args.urls.join(',')}, error=${errorMsg}`,
    );
    const output: WebScrapeErrorOutput = { error: errorMsg };
    return { content: [{ type: 'text', text: JSON.stringify(output) }] };
  }
}

// info 注册 web_scrape 工具到 MCP Server
export function registerWebScrapeTool(server: McpServer): void {
  server.registerTool(
    WEB_SCRAPE_TOOL_NAME,
    {
      description: catalogToolDesc(
        'tool.webScrape',
        '从精选站点(arXiv/npm/PyPI/GitHub/MDN/Stack Overflow/Wikipedia/HN/crates.io/NuGet/PubMed/Semantic Scholar/bioRxiv/Crossref/Open Library/Reddit/YouTube)' +
          '抓取结构化正文,其他站点自动降级为通用网页抓取。当已有具体 URL 且需要高质量正文时使用。',
      ),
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
}
