/**
 * ModelScope 搜索/文件解析测试。
 */
import {
  modelScopeDownloadUrl,
  getModelScopeGgufFiles,
  searchModelScopeGgufModels,
} from '../modelScopeSource';

// 构造 JSON 响应桩
function jsonResponse(body: unknown): Response {
  return { ok: true, status: 200, json: async () => body, body: null } as unknown as Response;
}

describe('searchModelScopeGgufModels', () => {
  it('只保留 GGUF 仓库并映射字段', async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchImpl = async (url: string, init?: RequestInit): Promise<Response> => {
      calls.push({ url, init });
      return jsonResponse({
        Code: 200,
        Data: {
          Model: {
            Models: [
              { Path: 'ns', Name: 'RepoGGUF', Downloads: 120, Stars: 3, Libraries: ['gguf'], LastUpdatedTime: 1700000000 },
              { Path: 'ns', Name: 'SafeTensorOnly', Downloads: 999, Libraries: ['safetensors'] },
            ],
          },
        },
      });
    };
    const models = await searchModelScopeGgufModels({ query: 'smollm2', limit: 10, fetchImpl });
    expect(models.length).toBe(1);
    expect(models[0]).toMatchObject({ id: 'ns/RepoGGUF', downloads: 120, likes: 3, gated: false });
    expect(calls[0].url).toContain('modelscope.cn/api/v1/dolphin/models/');
    expect(JSON.parse(String(calls[0].init?.body))).toMatchObject({ Name: 'smollm2' });
  });
});

describe('getModelScopeGgufFiles 与下载地址', () => {
  it('过滤 gguf 文件并提取 sha256 与量化类型', async () => {
    const fetchImpl = async (): Promise<Response> =>
      jsonResponse({
        Code: 200,
        Data: {
          Files: [
            { Path: 'model-Q4_K_M.gguf', Size: 12345, Sha256: 'A'.repeat(64) },
            { Path: 'README.md', Size: 10, Sha256: '' },
          ],
        },
      });
    const files = await getModelScopeGgufFiles({ id: 'ns/repo', fetchImpl });
    expect(files).toEqual([
      { name: 'model-Q4_K_M.gguf', sizeBytes: 12345, quantization: 'Q4_K_M', sha256: 'a'.repeat(64) },
    ]);
    expect(modelScopeDownloadUrl('ns/repo', 'dir/a b.gguf')).toBe(
      'https://modelscope.cn/models/ns/repo/resolve/master/dir/a%20b.gguf',
    );
  });

  it('拒绝非法仓库 ID', async () => {
    await expect(getModelScopeGgufFiles({ id: '../bad', fetchImpl: async () => jsonResponse({}) })).rejects.toThrow(
      'modelscope_files_invalid',
    );
  });
});
