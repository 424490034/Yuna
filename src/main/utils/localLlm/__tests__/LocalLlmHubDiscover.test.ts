/**
 * Hugging Face GGUF 搜索解析测试。
 * @jest-environment node
 */
import { searchHuggingFaceGgufModels } from '../LocalLlmHubDiscover';

describe('searchHuggingFaceGgufModels', () => {
  it('按关键词请求并归一化仓库与 GGUF 文件列表', async () => {
    const fetchImpl = jest.fn(async (_input: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify([
          {
            id: 'owner/repo',
            downloads: 12,
            likes: 3,
            gated: 'auto',
            lastModified: '2026-12-01T00:00:00.000Z',
            siblings: [
              { rfilename: 'model-Q4_K_M.gguf' },
              { rfilename: 'README.md' },
              'mmproj.gguf',
            ],
          },
          { id: 'owner/other', siblings: [] },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    const models = await searchHuggingFaceGgufModels({
      query: ' smollm ',
      limit: 5,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(models).toEqual([
      {
        id: 'owner/repo',
        downloads: 12,
        likes: 3,
        gated: true,
        lastModified: '2026-12-01T00:00:00.000Z',
        ggufFiles: ['model-Q4_K_M.gguf', 'mmproj.gguf'],
      },
      {
        id: 'owner/other',
        downloads: 0,
        likes: 0,
        gated: false,
        lastModified: null,
        ggufFiles: [],
      },
    ]);
    const calledUrl = String(fetchImpl.mock.calls[0]?.[0]);
    expect(calledUrl).toContain('search=smollm');
    expect(calledUrl).toContain('filter=gguf');
    expect(calledUrl).toContain('limit=5');
  });

  it('空关键词不发请求，非 2xx 时抛出统一错误', async () => {
    const fetchImpl = jest.fn();
    await expect(
      searchHuggingFaceGgufModels({
        query: '   ',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).resolves.toEqual([]);
    expect(fetchImpl).not.toHaveBeenCalled();
    await expect(
      searchHuggingFaceGgufModels({
        query: 'qwen',
        fetchImpl: jest.fn(async () => new Response('', { status: 500 })) as unknown as typeof fetch,
      }),
    ).rejects.toThrow('huggingface_search_failed');
  });
});
