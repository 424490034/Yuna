/**
 * Exa 桥单测：搜索/内容/WebSets 响应解析与 MCP JSON-RPC 编解码。
 */
import {
  buildExaContentsBody,
  buildExaSearchBody,
  buildMcpToolCallRequest,
  buildWebsetCreateBody,
  extractMcpToolText,
  parseExaContentsResponse,
  parseExaSearchResponse,
  parseMcpContentText,
  parseMcpResponseText,
  parseMcpSearchText,
  parseWebsetItemsResponse,
} from '../exaBridgeCore';
import { exaContentsRest, exaSearchRest } from '../exaBridge';

describe('Exa 请求体构造', () => {
  it('搜索体包含过滤条件', () => {
    const body = buildExaSearchBody({
      query: 'agent',
      count: 3,
      includeDomains: ['example.com'],
      excludeDomains: ['bad.com'],
    });
    expect(body).toMatchObject({
      query: 'agent',
      numResults: 3,
      includeDomains: ['example.com'],
      excludeDomains: ['bad.com'],
    });
  });

  it('内容体与 WebSets 体', () => {
    expect(buildExaContentsBody({ urls: ['https://a.com'] })).toEqual({
      urls: ['https://a.com'],
      text: true,
    });
    expect(buildWebsetCreateBody({ query: 'ai', count: 2 })).toMatchObject({
      search: { query: 'ai', count: 2 },
    });
  });
});

describe('Exa 响应解析', () => {
  it('搜索响应过滤非法链接', () => {
    const results = parseExaSearchResponse(
      {
        results: [
          { title: 'A', url: 'https://a.com', text: '正文' },
          { title: 'B', url: 'ftp://bad' },
        ],
      },
      'query',
    );
    expect(results).toHaveLength(1);
    expect(results[0]).toMatchObject({ title: 'A', content: '正文', sourceInput: 'query' });
  });

  it('内容响应与 WebSets 条目解析', () => {
    expect(parseExaContentsResponse({ results: [{ url: 'https://b.com', text: '内容' }] })).toHaveLength(1);
    const webset = parseWebsetItemsResponse({
      data: [{ id: 'ws1', properties: { name: 'N', url: 'https://c.com', description: 'D' } }],
    });
    expect(webset[0]).toMatchObject({ title: 'N', content: 'D' });
    expect(webset[0].url.startsWith('https://c.com')).toBe(true);
  });
});

describe('MCP 编解码', () => {
  it('工具调用请求形状', () => {
    expect(buildMcpToolCallRequest({ id: 2, tool: 'web_search_exa', args: { query: 'x' } })).toEqual({
      jsonrpc: '2.0',
      id: 2,
      method: 'tools/call',
      params: { name: 'web_search_exa', arguments: { query: 'x' } },
    });
  });

  it('解析 SSE 与纯 JSON', () => {
    expect(parseMcpResponseText('data: {"result":{"content":[{"text":"hi"}]}}')).toMatchObject({
      result: { content: [{ text: 'hi' }] },
    });
    expect(parseMcpResponseText('{"ok":true}')).toMatchObject({ ok: true });
    expect(extractMcpToolText({ result: { content: [{ text: 'a' }, { text: 'b' }] } })).toBe('a\nb');
  });

  it('MCP 搜索文本与内容文本', () => {
    const searchText = JSON.stringify({ results: [{ title: 'T', url: 'https://d.com', text: 'X' }] });
    const mcpResult = parseMcpSearchText(searchText, 'q')[0];
    expect(mcpResult.content).toBe('X');
    expect(mcpResult.url.startsWith('https://d.com')).toBe(true);
    expect(parseMcpContentText('正文', 'https://d.com')[0].content).toBe('正文');
  });
});

describe('Exa REST 桥（fetch 替身）', () => {
  it('搜索与内容请求复用注入 apiKey 且不联网', async () => {
    const seen: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      seen.push({ url, init });
      const body = url.endsWith('/contents')
        ? { results: [{ url: 'https://a.com', text: 'body' }] }
        : { results: [{ title: 'A', url: 'https://a.com', text: 'body' }] };
      const fake = {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify(body),
      };
      return fake as unknown as Response;
    };
    const search = await exaSearchRest({
      apiKey: 'k-test',
      query: 'q',
      count: 1,
      fetchImpl,
    });
    expect(search).toHaveLength(1);
    const contents = await exaContentsRest({
      apiKey: 'k-test',
      urls: ['https://a.com'],
      fetchImpl,
    });
    expect(contents).toHaveLength(1);
    expect(seen).toHaveLength(2);
    expect((seen[0].init?.headers as Record<string, string>)['x-api-key']).toBe('k-test');
  });
});
