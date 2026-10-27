/**
 * Web 搜索引擎选择路径单测（DeepSeek 引擎接入）
 *
 * 口径：
 * - DeepSeek 经 registry + 预设目录并列登记，未破坏既有默认引擎；
 * - 未配置 Key 不参与多源候选；显式指定 providerId 走真实单源路径。
 *
 * @jest-environment node
 */
import {
  webSearchService,
  setProviderOverrides,
} from '../../../../../../utils/ai/tools/openclaw/web/WebSearchService';
import { resolveProviders } from '../../../../../../utils/ai/tools/openclaw/web/utils/config';
import { selectMultiSourceCandidates } from '../../../../../../utils/ai/tools/openclaw/web/multiSourceSearchCore';
import { WEB_SEARCH_PROVIDER_IDS } from '../../../../../../utils/ai/tools/_shared/webSearchTypes';

describe('DeepSeek 搜索引擎接入', () => {
  let originalFetch: typeof globalThis.fetch;
  const fetchMock = jest.fn();

  beforeEach(() => {
    originalFetch = globalThis.fetch;
    globalThis.fetch = fetchMock as unknown as typeof globalThis.fetch;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    fetchMock.mockReset();
    setProviderOverrides({});
  });

  it('引擎清单登记 DeepSeek 且默认引擎不变', () => {
    expect(WEB_SEARCH_PROVIDER_IDS).toContain('deepseek');
    const providers = resolveProviders({});
    const deepseek = providers.find((p) => p.id === 'deepseek');
    // info 预设目录含 DeepSeek：搜索 + 抓取双能力，默认无 Key
    expect(deepseek).toBeDefined();
    expect(deepseek?.capabilities.map((c) => c.feature)).toEqual([
      'searchKeywords',
      'fetchUrls',
    ]);
    expect(deepseek?.apiKeys).toEqual([]);
    // info 多源候选顺序保持 registry 顺序，默认源 zhipu 仍列首位（默认引擎不受影响）
    expect(providers[0]?.id).toBe('zhipu');
  });

  it('未配置 Key 的 DeepSeek 不参与多源候选，配置后参与', () => {
    // info 无 Key：DeepSeek 不可被选中（多源候选过滤）
    const withoutKey = selectMultiSourceCandidates(resolveProviders({})).map((p) => p.id);
    expect(withoutKey).not.toContain('deepseek');

    // info 配置 Key 后进入多源候选
    const withKey = selectMultiSourceCandidates(
      resolveProviders({ deepseek: { apiKeys: ['sk-test'] } }),
    ).map((p) => p.id);
    expect(withKey).toContain('deepseek');
  });

  it('显式指定 DeepSeek 走真实搜索路径并映射结果', async () => {
    setProviderOverrides({ deepseek: { apiKeys: ['sk-test'] } });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          results: [
            {
              title: 'DeepSeek V4 发布',
              url: 'https://example.com/v4',
              snippet: '短摘要',
              summary: '长摘要',
              content: '页面正文',
            },
          ],
        }),
        { status: 200 },
      ),
    );
    const response = await webSearchService.searchKeywords({
      keywords: ['DeepSeek V4 release'],
      providerId: 'deepseek',
    });
    // info 请求命中 DeepSeek Search API：Bearer Key + query/count/need_content
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/tools/search');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer sk-test');
    expect(JSON.parse(String(init.body))).toEqual({
      query: 'DeepSeek V4 release',
      count: 5,
      need_content: true,
    });
    // info 结果映射：正文优先 content > summary > snippet
    expect(response.providerId).toBe('deepseek');
    expect(response.results).toEqual([
      {
        title: 'DeepSeek V4 发布',
        url: 'https://example.com/v4',
        content: '页面正文',
        sourceInput: 'DeepSeek V4 release',
      },
    ]);
  });

  it('显式指定 DeepSeek 走真实抓取路径并返回 Markdown 正文', async () => {
    setProviderOverrides({ deepseek: { apiKeys: ['sk-test'] } });
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ title: '示例文章', content: '# 示例\n\n正文。' }),
        { status: 200 },
      ),
    );
    const response = await webSearchService.fetchUrls({
      urls: ['https://example.com/article'],
      providerId: 'deepseek',
    });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.com/v1/tools/fetch');
    expect(JSON.parse(String(init.body))).toEqual({ url: 'https://example.com/article' });
    expect(response.providerId).toBe('deepseek');
    expect(response.results[0]).toEqual({
      title: '示例文章',
      url: 'https://example.com/article',
      content: '# 示例\n\n正文。',
      sourceInput: 'https://example.com/article',
    });
  });

  it('DeepSeek 搜索请求失败时按错误语义上抛', async () => {
    setProviderOverrides({ deepseek: { apiKeys: ['sk-test'] } });
    fetchMock.mockResolvedValue(new Response('rate limited', { status: 429 }));
    await expect(
      webSearchService.searchKeywords({
        keywords: ['test'],
        providerId: 'deepseek',
      }),
    ).rejects.toThrow('429');
  });
});
