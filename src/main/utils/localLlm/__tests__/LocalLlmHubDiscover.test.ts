/**
 * Hugging Face GGUF 搜索解析测试。
 * @jest-environment node
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  evaluateDiscoverFileFit,
  getHuggingFaceGgufModelFiles,
  isDiscoverFileDownloaded,
  searchHuggingFaceGgufModels,
} from '../LocalLlmHubDiscover';
import type { LocalLlmCapabilitiesResponse } from '../../../../shared/localLlm/contracts';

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

  it('读取仓库文件详情、量化类型与 LFS sha256', async () => {
    const fetchImpl = jest.fn(async (_input: string, _init?: RequestInit) =>
      new Response(
        JSON.stringify({
          siblings: [
            { rfilename: 'README.md', size: 10 },
            {
              rfilename: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
              size: 491400032,
              lfs: { sha256: 'abc123' },
            },
            { rfilename: 'model-f16.gguf', size: null, lfs: null },
          ],
        }),
        { status: 200 },
      ),
    );
    const files = await getHuggingFaceGgufModelFiles({
      id: 'Qwen/Qwen2.5-0.5B-Instruct-GGUF',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(files).toEqual([
      {
        name: 'model-f16.gguf',
        sizeBytes: null,
        quantization: 'F16',
        sha256: null,
      },
      {
        name: 'qwen2.5-0.5b-instruct-q4_k_m.gguf',
        sizeBytes: 491400032,
        quantization: 'Q4_K_M',
        sha256: 'abc123',
      },
    ]);
    expect(String(fetchImpl.mock.calls[0]?.[0])).toContain(
      '/api/models/Qwen/Qwen2.5-0.5B-Instruct-GGUF?blobs=true',
    );
    await expect(
      getHuggingFaceGgufModelFiles({
        id: 'bad id',
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).rejects.toThrow('huggingface_detail_invalid');
  });

  it('按 GPU 显存与可用内存粗判文件适配结果', () => {
    const caps = {
      hardware: {
        gpus: [{ memoryBytes: 1000 }, { memoryBytes: 500 }],
        availableMemoryBytes: 2000,
      },
    } as unknown as LocalLlmCapabilitiesResponse;
    expect(evaluateDiscoverFileFit(800, caps)).toBe('fits');
    expect(evaluateDiscoverFileFit(1200, caps)).toBe('partial');
    expect(evaluateDiscoverFileFit(4000, caps)).toBe('too_large');
    expect(evaluateDiscoverFileFit(null, caps)).toBe('unknown');
    expect(evaluateDiscoverFileFit(800, null)).toBe('unknown');
  });

  it('判断模型文件是否已经下载到目标目录', async () => {
    const root = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'local-llm-discover-'));
    try {
      const target = path.join(root, 'owner', 'repo', 'model.gguf');
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.writeFile(target, 'x');
      expect(isDiscoverFileDownloaded(root, 'owner/repo', 'model.gguf')).toBe(true);
      expect(isDiscoverFileDownloaded(root, 'owner/repo', 'other.gguf')).toBe(false);
      expect(isDiscoverFileDownloaded(root, 'owner/repo', '../evil.gguf')).toBe(false);
      expect(isDiscoverFileDownloaded(null, 'owner/repo', 'model.gguf')).toBe(false);
    } finally {
      await fs.promises.rm(root, { recursive: true, force: true });
    }
  });
});
