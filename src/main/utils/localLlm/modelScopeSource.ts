/**
 * ModelScope 模型源适配：GGUF 仓库搜索与文件列表读取（只读元数据）。
 */
import type { LocalLlmDiscoverModel } from '../../../shared/localLlm/contracts';

// ModelScope 站点根地址
export const MODELSCOPE_ORIGIN = 'https://modelscope.cn';

// 搜索参数
export interface ModelScopeSearchOptions {
  query: string;
  limit?: number;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

// 文件查询参数
export interface ModelScopeFilesOptions {
  id: string;
  fetchImpl?: (input: string, init?: RequestInit) => Promise<Response>;
}

// 从文件名解析量化标识
function quantizationOf(name: string): string | null {
  const match = /(?:^|[-_.])((?:I?Q\d+(?:_[A-Z0-9]+)+)|BF16|F16|F32|Q8_0)\.gguf$/i.exec(name);
  return match ? match[1].toUpperCase() : null;
}

// 判断仓库元数据是否属于 GGUF 模型
function isGgufRepo(item: Record<string, unknown>): boolean {
  const libs = Array.isArray(item.Libraries) ? item.Libraries : [];
  if (libs.some((v) => typeof v === 'string' && v.toLowerCase() === 'gguf')) {
    return true;
  }
  const tags = Array.isArray(item.Tags) ? item.Tags : [];
  return tags.some((v) => typeof v === 'string' && v.toLowerCase().includes('gguf'));
}

// 搜索 ModelScope 上的 GGUF 仓库，返回与发现接口一致的模型摘要
export async function searchModelScopeGgufModels(
  options: ModelScopeSearchOptions,
): Promise<LocalLlmDiscoverModel[]> {
  const query = options.query.trim();
  if (!query) {
    return [];
  }
  const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
  const fetchImpl = options.fetchImpl ?? fetch;
  const response = await fetchImpl(`${MODELSCOPE_ORIGIN}/api/v1/dolphin/models/`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ Name: query, PageNumber: 1, PageSize: limit }),
  });
  if (!response.ok) {
    throw new Error('modelscope_search_failed');
  }
  const payload = (await response.json()) as {
    Code?: number;
    Data?: { Model?: { Models?: unknown[] }; Models?: unknown[] } | null;
  };
  if (payload.Code !== undefined && payload.Code !== 200) {
    throw new Error('modelscope_search_failed');
  }
  const list = payload.Data?.Model?.Models ?? payload.Data?.Models ?? [];
  if (!Array.isArray(list)) {
    return [];
  }
  const out: LocalLlmDiscoverModel[] = [];
  for (const raw of list) {
    if (!raw || typeof raw !== 'object') {
      continue;
    }
    const item = raw as Record<string, unknown>;
    const ns = typeof item.Path === 'string' ? item.Path.trim() : '';
    const name = typeof item.Name === 'string' ? item.Name.trim() : '';
    if (!ns || !name || !isGgufRepo(item)) {
      continue;
    }
    const updatedSec = typeof item.LastUpdatedTime === 'number' ? item.LastUpdatedTime : null;
    out.push({
      id: `${ns}/${name}`,
      downloads: typeof item.Downloads === 'number' ? item.Downloads : 0,
      likes: typeof item.Stars === 'number' ? item.Stars : 0,
      gated: item.ProtectedMode === 1,
      lastModified: updatedSec ? new Date(updatedSec * 1000).toISOString() : null,
      ggufFiles: [],
    });
    if (out.length >= limit) {
      break;
    }
  }
  return out;
}

// 读取仓库内 GGUF 文件详情
export async function getModelScopeGgufFiles(
  options: ModelScopeFilesOptions,
): Promise<Array<{ name: string; sizeBytes: number | null; quantization: string | null; sha256: string | null }>> {
  const id = options.id.trim();
  const segments = id.split('/');
  if (
    segments.length !== 2 ||
    segments.some((seg) => !/^[A-Za-z0-9_.-]+$/.test(seg) || seg === '.' || seg === '..')
  ) {
    throw new Error('modelscope_files_invalid');
  }
  const fetchImpl = options.fetchImpl ?? fetch;
  interface FilesResponse {
    Code?: number;
    Data?: { Files?: unknown[] } | null;
  }
  let data: FilesResponse | undefined;
  for (const revision of ['master', 'main']) {
    const response = await fetchImpl(
      `${MODELSCOPE_ORIGIN}/api/v1/models/${id}/repo/files?Revision=${revision}`,
      { method: 'GET', headers: { accept: 'application/json' } },
    );
    if (!response.ok) {
      continue;
    }
    const body = (await response.json()) as FilesResponse;
    if (body && (body.Code === 200 || body.Code === undefined) && Array.isArray(body.Data?.Files)) {
      data = body;
      break;
    }
  }
  if (!data?.Data?.Files) {
    throw new Error('modelscope_files_failed');
  }
  const out: Array<{ name: string; sizeBytes: number | null; quantization: string | null; sha256: string | null }> = [];
  for (const raw of data.Data.Files) {
    if (!raw || typeof raw !== 'object') continue;
    const f = raw as Record<string, unknown>;
    const filePath = typeof f.Path === 'string' ? f.Path : typeof f.Name === 'string' ? f.Name : '';
    if (!filePath || !/\.gguf$/i.test(filePath)) continue;
    const sha = typeof f.Sha256 === 'string' && /^[0-9a-f]{64}$/i.test(f.Sha256) ? f.Sha256.toLowerCase() : null;
    out.push({
      name: filePath,
      sizeBytes: typeof f.Size === 'number' && Number.isFinite(f.Size) ? f.Size : null,
      quantization: quantizationOf(filePath),
      sha256: sha,
    });
  }
  return out;
}

// 生成 ModelScope 文件下载地址
export function modelScopeDownloadUrl(repoId: string, fileName: string): string {
  const encoded = fileName
    .split('/')
    .map((part) => encodeURIComponent(part))
    .join('/');
  return `${MODELSCOPE_ORIGIN}/models/${repoId}/resolve/master/${encoded}`;
}
