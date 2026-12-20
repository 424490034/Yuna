/**
 * Hugging Face GGUF 模型发现：只读搜索，不负责下载。
 */
import type { LocalLlmDiscoverModel } from '../../../shared/localLlm/contracts';

// 搜索参数
export interface LocalLlmHubSearchOptions {
  // 搜索关键词
  query: string;
  // 返回条数上限
  limit?: number;
  // 取消信号
  signal?: AbortSignal;
  // 测试可注入的 fetch 实现
  fetchImpl?: typeof fetch;
}

// 默认最多返回的仓库数
const DEFAULT_LIMIT = 20;

// 调用 Electron 网络栈作为 Node fetch 失败时的兜底
async function defaultFetch(input: string, init?: RequestInit): Promise<Response> {
  try {
    return await globalThis.fetch(input, init);
  } catch (error) {
    const electron = await import('electron');
    if (electron?.net?.fetch) {
      return electron.net.fetch(input, init);
    }
    throw error;
  }
}

// 把 Hugging Face 返回的文件项归一为字符串路径
function fileNameOf(item: unknown): string | null {
  if (typeof item === 'string') {
    return item;
  }
  if (typeof item === 'object' && item !== null && 'rfilename' in item) {
    const name = (item as { rfilename?: unknown }).rfilename;
    return typeof name === 'string' ? name : null;
  }
  return null;
}

// 搜索 Hugging Face 上的 GGUF 仓库
export async function searchHuggingFaceGgufModels(
  options: LocalLlmHubSearchOptions,
): Promise<LocalLlmDiscoverModel[]> {
  const query = options.query.trim();
  if (!query) {
    return [];
  }
  const limit = Math.max(1, Math.min(options.limit ?? DEFAULT_LIMIT, 50));
  const url = new URL('https://huggingface.co/api/models');
  url.searchParams.set('search', query);
  url.searchParams.set('filter', 'gguf');
  url.searchParams.set('sort', 'downloads');
  url.searchParams.set('direction', '-1');
  url.searchParams.set('limit', String(limit));
  url.searchParams.set('full', 'true');
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  let response: Response;
  try {
    response = await fetchImpl(url.toString(), {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: options.signal,
    });
  } catch {
    throw new Error('huggingface_search_failed');
  }
  if (!response.ok) {
    throw new Error('huggingface_search_failed');
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('huggingface_search_failed');
  }
  if (!Array.isArray(payload)) {
    return [];
  }
  const results: LocalLlmDiscoverModel[] = [];
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    if (typeof record.id !== 'string' || record.id.length === 0) {
      continue;
    }
    const ggufFiles = Array.isArray(record.siblings)
      ? record.siblings
          .map(fileNameOf)
          .filter((name): name is string => name !== null && name.toLowerCase().endsWith('.gguf'))
      : [];
    results.push({
      id: record.id,
      downloads: typeof record.downloads === 'number' ? record.downloads : 0,
      likes: typeof record.likes === 'number' ? record.likes : 0,
      gated: record.gated === true || typeof record.gated === 'string',
      lastModified: typeof record.lastModified === 'string' ? record.lastModified : null,
      ggufFiles,
    });
  }
  return results;
}
