/**
 * Hugging Face GGUF 模型发现：只读搜索，不负责下载。
 */
import fs from 'node:fs';
import path from 'node:path';
import type {
  LocalLlmCapabilitiesResponse,
  LocalLlmDiscoverFile,
  LocalLlmDiscoverFit,
  LocalLlmDiscoverModel,
} from '../../../shared/localLlm/contracts';
import { HF_ORIGIN, fetchWithHfFallback } from './hfMirror';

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

// 仓库文件列表参数
export interface LocalLlmHubFilesOptions {
  // 仓库 ID（owner/repo）
  id: string;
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
    // 主域不可达或非 2xx 时自动回退镜像域
    response = await fetchWithHfFallback(fetchImpl, url.toString(), {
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

// 从 GGUF 文件名推断量化类型
function quantizationOf(name: string): string | null {
  const match = /(?:^|[-_.])((?:I?Q\d+(?:_[A-Z0-9]+)+)|BF16|F16|F32|Q8_0)\.gguf$/i.exec(name);
  return match ? match[1].toUpperCase() : null;
}

// 读取仓库内的 GGUF 文件详情（大小、量化类型、sha256）
export async function getHuggingFaceGgufModelFiles(
  options: LocalLlmHubFilesOptions,
): Promise<Array<Omit<LocalLlmDiscoverFile, 'fit' | 'downloaded'>>> {
  const id = options.id.trim();
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(id)) {
    throw new Error('huggingface_detail_invalid');
  }
  const fetchImpl = options.fetchImpl ?? defaultFetch;
  let response: Response;
  try {
    // 主域不可达或非 2xx 时自动回退镜像域
    response = await fetchWithHfFallback(fetchImpl, `${HF_ORIGIN}/api/models/${id}?blobs=true`, {
      method: 'GET',
      headers: { accept: 'application/json' },
      signal: options.signal,
    });
  } catch {
    throw new Error('huggingface_detail_failed');
  }
  if (!response.ok) {
    throw new Error('huggingface_detail_failed');
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new Error('huggingface_detail_failed');
  }
  if (typeof payload !== 'object' || payload === null) {
    return [];
  }
  const siblings = (payload as { siblings?: unknown }).siblings;
  if (!Array.isArray(siblings)) {
    return [];
  }
  const files: Array<Omit<LocalLlmDiscoverFile, 'fit' | 'downloaded'>> = [];
  for (const item of siblings) {
    if (typeof item !== 'object' || item === null) {
      continue;
    }
    const record = item as Record<string, unknown>;
    const name = record.rfilename;
    if (typeof name !== 'string' || !name.toLowerCase().endsWith('.gguf')) {
      continue;
    }
    const lfs =
      typeof record.lfs === 'object' && record.lfs !== null
        ? (record.lfs as Record<string, unknown>)
        : null;
    files.push({
      name,
      sizeBytes: typeof record.size === 'number' ? record.size : null,
      quantization: quantizationOf(name),
      sha256: typeof lfs?.sha256 === 'string' ? lfs.sha256 : null,
    });
  }
  return files.sort((left, right) => left.name.localeCompare(right.name));
}

// 按当前 GPU 显存/可用内存粗略判断一个 GGUF 文件能否放下
export function evaluateDiscoverFileFit(
  sizeBytes: number | null,
  capabilities: LocalLlmCapabilitiesResponse | null | undefined,
): LocalLlmDiscoverFit {
  if (sizeBytes === null || !capabilities) {
    return 'unknown';
  }
  const gpus = capabilities.hardware.gpus;
  const maxVram = gpus.reduce((max, gpu) => Math.max(max, gpu.memoryBytes), 0);
  const totalVram = gpus.reduce((sum, gpu) => sum + gpu.memoryBytes, 0);
  if (maxVram > 0 && sizeBytes <= maxVram) {
    return 'fits';
  }
  if (sizeBytes <= totalVram + capabilities.hardware.availableMemoryBytes) {
    return 'partial';
  }
  return 'too_large';
}

// 判断模型文件是否已存在于 `<modelsDir>/<repoId>/<fileName>`
export function isDiscoverFileDownloaded(
  modelsDir: string | null,
  repoId: string,
  fileName: string,
): boolean {
  if (modelsDir === null) {
    return false;
  }
  const segments = fileName.split('/');
  if (segments.some((segment) => !segment || segment === '.' || segment === '..' || segment.includes('\\'))) {
    return false;
  }
  const root = path.resolve(modelsDir);
  const target = path.resolve(root, ...repoId.split('/'), ...segments);
  if (!target.startsWith(`${root}${path.sep}`)) {
    return false;
  }
  return fs.existsSync(target);
}
