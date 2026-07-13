// info Brave Search MCP Server (同步自 Cherry Studio)
// info 提供网页搜索和本地搜索两种工具，需要 BRAVE_API_KEY 环境变量

import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { aiLogger } from '../../../../logger';

const logger = aiLogger;

const RATE_LIMIT = {
  perSecond: 1,
  perMonth: 15000,
};

const BRAVE_WEB_SEARCH = 'brave_web_search';
const BRAVE_LOCAL_SEARCH = 'brave_local_search';

interface BraveWebResult {
  title: string;
  description: string;
  url: string;
}

interface BraveLocationResult {
  id: string;
  title?: string;
}

interface BravePoiLocation {
  id: string;
  name: string;
  address: {
    streetAddress?: string;
    addressLocality?: string;
    addressRegion?: string;
    postalCode?: string;
  };
  phone?: string;
  rating?: {
    ratingValue?: number;
    ratingCount?: number;
  };
  openingHours?: string[];
  priceRange?: string;
}

// info 创建 Brave Search MCP Server 实例
export async function createBraveSearchServer(envs?: Record<string, unknown>): Promise<McpServer> {
  const apiKey = (envs?.BRAVE_API_KEY as string) || '';
  if (!apiKey) {
    throw new Error('BRAVE_API_KEY is required for Brave Search MCP server');
  }

  const server = new McpServer({
    name: 'brave-search-server',
    version: '0.1.0',
  });

  // info 速率限制检查
  const requestCount = { second: 0, month: 0, lastReset: Date.now() };

  function checkRateLimit(): void {
    const now = Date.now();
    if (now - requestCount.lastReset > 1000) {
      requestCount.second = 0;
      requestCount.lastReset = now;
    }
    if (requestCount.second >= RATE_LIMIT.perSecond || requestCount.month >= RATE_LIMIT.perMonth) {
      throw new Error('Brave Search API 速率限制已超出');
    }
    requestCount.second++;
    requestCount.month++;
  }

  async function performWebSearch(query: string, count = 10, offset = 0): Promise<string> {
    checkRateLimit();
    const url = new URL('https://api.search.brave.com/res/v1/web/search');
    url.searchParams.set('q', query);
    url.searchParams.set('count', Math.min(count, 20).toString());
    url.searchParams.set('offset', offset.toString());

    const response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey,
      },
    });

    if (!response.ok) {
      throw new Error(`Brave API 错误: ${response.status} ${response.statusText}\n${await response.text()}`);
    }

    const data = (await response.json()) as { web?: { results?: BraveWebResult[] } };
    const results = (data.web?.results || []).map((r) => ({
      title: r.title || '',
      description: r.description || '',
      url: r.url || '',
    }));

    return results.map((r) => `标题: ${r.title}\n描述: ${r.description}\nURL: ${r.url}`).join('\n\n');
  }

  async function performLocalSearch(query: string, count = 5): Promise<string> {
    checkRateLimit();
    const webUrl = new URL('https://api.search.brave.com/res/v1/web/search');
    webUrl.searchParams.set('q', query);
    webUrl.searchParams.set('search_lang', 'en');
    webUrl.searchParams.set('result_filter', 'locations');
    webUrl.searchParams.set('count', Math.min(count, 20).toString());

    const webResponse = await fetch(webUrl.toString(), {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey,
      },
    });

    if (!webResponse.ok) {
      throw new Error(`Brave API 错误: ${webResponse.status} ${webResponse.statusText}\n${await webResponse.text()}`);
    }

    const webData = (await webResponse.json()) as { locations?: { results?: BraveLocationResult[] } };
    const locationIds =
      webData.locations?.results?.filter((r): r is { id: string; title?: string } => r.id != null).map((r) => r.id) || [];

    if (locationIds.length === 0) {
      return performWebSearch(query, count);
    }

    const [poisData, descriptionsData] = await Promise.all([
      fetchPoisData(locationIds),
      fetchDescriptionsData(locationIds),
    ]);

    return formatLocalResults(poisData, descriptionsData);
  }

  async function fetchPoisData(ids: string[]): Promise<{ results: BravePoiLocation[] }> {
    checkRateLimit();
    const url = new URL('https://api.search.brave.com/res/v1/local/pois');
    ids.filter(Boolean).forEach((id) => url.searchParams.append('ids', id));
    const response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey,
      },
    });
    if (!response.ok) {
      throw new Error(`Brave API 错误: ${response.status} ${response.statusText}\n${await response.text()}`);
    }
    return response.json() as Promise<{ results: BravePoiLocation[] }>;
  }

  async function fetchDescriptionsData(ids: string[]): Promise<{ descriptions: Record<string, string> }> {
    checkRateLimit();
    const url = new URL('https://api.search.brave.com/res/v1/local/descriptions');
    ids.filter(Boolean).forEach((id) => url.searchParams.append('ids', id));
    const response = await fetch(url.toString(), {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip',
        'X-Subscription-Token': apiKey,
      },
    });
    if (!response.ok) {
      throw new Error(`Brave API 错误: ${response.status} ${response.statusText}\n${await response.text()}`);
    }
    return response.json() as Promise<{ descriptions: Record<string, string> }>;
  }

  function formatLocalResults(poisData: { results: BravePoiLocation[] }, descData: { descriptions: Record<string, string> }): string {
    return (
      (poisData.results || [])
        .map((poi) => {
          const address =
            [poi.address?.streetAddress ?? '', poi.address?.addressLocality ?? '', poi.address?.addressRegion ?? '', poi.address?.postalCode ?? '']
              .filter((part) => part !== '')
              .join(', ') || 'N/A';
          return `名称: ${poi.name}
地址: ${address}
电话: ${poi.phone || 'N/A'}
评分: ${poi.rating?.ratingValue ?? 'N/A'} (${poi.rating?.ratingCount ?? 0} 条评价)
价格区间: ${poi.priceRange || 'N/A'}
营业时间: ${(poi.openingHours || []).join(', ') || 'N/A'}
简介: ${descData.descriptions[poi.id] || '暂无简介'}
`;
        })
        .join('\n---\n') || '未找到本地搜索结果'
    );
  }

  // info 网页搜索工具
  server.tool(
    BRAVE_WEB_SEARCH,
    {
      query: z.string().min(1).max(400).describe('搜索查询（最多 400 字符）'),
      count: z.number().min(1).max(20).optional().default(10).describe('结果数量（1-20，默认 10）'),
      offset: z.number().min(0).max(9).optional().default(0).describe('分页偏移（最大 9，默认 0）'),
    },
    async ({ query, count, offset }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'Brave Search API Key 未配置，请在环境变量中设置 BRAVE_API_KEY' }], isError: true };
      }
      try {
        const results = await performWebSearch(query, count, offset);
        return { content: [{ type: 'text' as const, text: results }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[BraveSearch] web_search 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `搜索失败: ${msg}` }], isError: true };
      }
    },
  );

  // info 本地搜索工具
  server.tool(
    BRAVE_LOCAL_SEARCH,
    {
      query: z.string().min(1).describe('本地搜索查询（如"望京的披萨店"）'),
      count: z.number().min(1).max(20).optional().default(5).describe('结果数量（1-20，默认 5）'),
    },
    async ({ query, count }) => {
      if (!apiKey) {
        return { content: [{ type: 'text' as const, text: 'Brave Search API Key 未配置，请在环境变量中设置 BRAVE_API_KEY' }], isError: true };
      }
      try {
        const results = await performLocalSearch(query, count);
        return { content: [{ type: 'text' as const, text: results }] };
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        logger.error(`[BraveSearch] local_search 错误: ${msg}`);
        return { content: [{ type: 'text' as const, text: `本地搜索失败: ${msg}` }], isError: true };
      }
    },
  );

  return server;
}
