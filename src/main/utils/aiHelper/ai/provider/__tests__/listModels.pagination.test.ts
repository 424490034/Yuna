/**
 * @jest-environment node
 */
// info listModels 分页拉取单测（多页合并、去重、循环与上限保护）

jest.mock('../../../../logger', () => ({
  aiLogger: {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  },
}));

import {
  listModels,
  MAX_MODEL_LIST_PAGES,
  type ListModelsConfig,
} from '../listModels';

/** 构造成功 JSON 响应 */
function json(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

/** 按请求顺序返回预设响应的假 fetch */
function sequenceFetch(bodies: unknown[]): {
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  urls: string[];
} {
  const urls: string[] = [];
  let index = 0;
  return {
    urls,
    fetchImpl: async (input) => {
      urls.push(String(input));
      const body = bodies[index] ?? {};
      index += 1;
      return json(body);
    },
  };
}

/** Gemini 配置 */
function geminiConfig(
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): ListModelsConfig {
  return {
    apiProtocol: 'google-gemini',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    apiKey: 'AIza-test',
    fetchImpl,
  };
}

/** Anthropic 配置 */
function anthropicConfig(
  fetchImpl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>,
): ListModelsConfig {
  return {
    apiProtocol: 'anthropic-messages',
    baseUrl: 'https://api.anthropic.com/v1',
    apiKey: 'sk-ant-test',
    fetchImpl,
  };
}

describe('listModels 分页', () => {
  it('Gemini 按 nextPageToken 抓全并合并去重', async () => {
    const { fetchImpl, urls } = sequenceFetch([
      {
        models: [{ name: 'models/a' }, { name: 'models/b' }],
        nextPageToken: 'p2',
      },
      {
        models: [{ name: 'models/b' }, { name: 'models/c' }],
      },
    ]);

    const models = await listModels(geminiConfig(fetchImpl));

    expect(models.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('pageToken=p2');
  });

  it('Gemini 重复 pageToken 时停止翻页', async () => {
    const { fetchImpl, urls } = sequenceFetch([
      { models: [{ name: 'models/a' }], nextPageToken: 'same' },
      { models: [{ name: 'models/b' }], nextPageToken: 'same' },
    ]);

    const models = await listModels(geminiConfig(fetchImpl));

    expect(models.map((item) => item.id)).toEqual(['a', 'b']);
    expect(urls).toHaveLength(2);
  });

  it('Anthropic 按 has_more/last_id 抓全并合并去重', async () => {
    const { fetchImpl, urls } = sequenceFetch([
      {
        data: [{ id: 'claude-a' }, { id: 'claude-b' }],
        has_more: true,
        last_id: 'claude-b',
      },
      {
        data: [{ id: 'claude-b' }, { id: 'claude-c' }],
        has_more: false,
        last_id: 'claude-c',
      },
    ]);

    const models = await listModels(anthropicConfig(fetchImpl));

    expect(models.map((item) => item.id)).toEqual(['claude-a', 'claude-b', 'claude-c']);
    expect(urls).toHaveLength(2);
    expect(urls[1]).toContain('after_id=claude-b');
  });

  it('Anthropic has_more 为真但缺少 last_id 时停止翻页', async () => {
    const { fetchImpl, urls } = sequenceFetch([
      { data: [{ id: 'claude-a' }], has_more: true },
      { data: [{ id: 'claude-b' }], has_more: false },
    ]);

    const models = await listModels(anthropicConfig(fetchImpl));

    expect(models.map((item) => item.id)).toEqual(['claude-a']);
    expect(urls).toHaveLength(1);
  });

  it('页数达到上限后停止翻页', async () => {
    const bodies = Array.from({ length: MAX_MODEL_LIST_PAGES + 5 }, (_, index) => ({
      models: [{ name: `models/m${index}` }],
      nextPageToken: `p${index}`,
    }));
    const { fetchImpl, urls } = sequenceFetch(bodies);

    const models = await listModels(geminiConfig(fetchImpl));

    expect(models).toHaveLength(MAX_MODEL_LIST_PAGES);
    expect(urls).toHaveLength(MAX_MODEL_LIST_PAGES);
  });
});
