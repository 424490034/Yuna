// info 引用规范化 - 将各 provider 返回的原始引用数据转换为统一 citation part
// info 解决：provider 返回的引用格式各异（Anthropic citations / Gemini grounding / OpenAI annotations），
// info 缺少统一规范化入口，无法直接生成持久化的 citation part
// info
// info 设计要点：
// info   - 每个 provider 独立规范化函数，接收原始数据返回 CitationPart[]
// info   - 统一入口 normalizeCitations 按 provider 类型分发
// info   - 类型安全：全部使用 unknown 入参 + 类型守卫，禁止 any
// info   - 去重：按 url 去重，避免重复引用
// info   - 健壮性：无效输入返回空数组，不抛异常

import type { PersistentMessagePart } from '../../../core/session/types';

// info 统一引用 part 类型 - 从 PersistentMessagePart 联合类型中提取
type CitationPart = Extract<PersistentMessagePart, { type: 'citation' }>;

// info provider 标识 - 用于分发规范化逻辑
export type CitationProvider = 'anthropic' | 'gemini' | 'openai';

// info 判断值是否为普通对象（非数组、非 null）
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// info 安全读取字符串字段
function readString(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

// info 从 URL 提取 hostname 作为回退标题
function hostFromUrl(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

// info 构建单个 citation part
function buildCitation(input: {
  title?: string;
  url?: string;
  content?: string;
}): CitationPart | undefined {
  const url = readString(input.url);
  const title = readString(input.title) ?? (url ? hostFromUrl(url) : undefined);

  // info 无标题且无 url 时丢弃
  if (!title && !url) return undefined;

  const part: CitationPart = { type: 'citation', title: title ?? '' };
  if (url) part.url = url;
  if (input.content) part.content = readString(input.content);
  return part;
}

// info 按 url 去重（无 url 的项保留）
function dedupeByUrl(items: CitationPart[]): CitationPart[] {
  const seen = new Set<string>();
  const result: CitationPart[] = [];

  for (const item of items) {
    if (!item.url) {
      result.push(item);
      continue;
    }
    if (seen.has(item.url)) continue;
    seen.add(item.url);
    result.push(item);
  }

  return result;
}

// info 规范化 Anthropic 原始引用
// info Anthropic citations 格式：{ title, url, content, start, end, cited_text, ... }
export function normalizeAnthropicCitations(citations: unknown): CitationPart[] {
  if (!Array.isArray(citations)) return [];

  const result: CitationPart[] = [];

  for (const raw of citations) {
    if (!isRecord(raw)) continue;

    // info Anthropic cited_text 字段映射为 content
    const part = buildCitation({
      title: readString(raw.title),
      url: readString(raw.url),
      content: readString(raw.cited_text ?? raw.content),
    });

    if (part) result.push(part);
  }

  return dedupeByUrl(result);
}

// info 规范化 Gemini grounding metadata
// info Gemini 格式：{ webSearchQueries, groundingChunks: [{ web: { uri, title } }], ... }
export function normalizeGeminiCitations(
  groundingMetadata: unknown,
): CitationPart[] {
  if (!isRecord(groundingMetadata)) return [];

  const chunks = groundingMetadata.groundingChunks;
  if (!Array.isArray(chunks)) return [];

  const result: CitationPart[] = [];

  for (const chunk of chunks) {
    if (!isRecord(chunk)) continue;

    // info Gemini 引用信息在 web 字段下
    const web = isRecord(chunk.web) ? chunk.web : undefined;
    if (!web) continue;

    const part = buildCitation({
      title: readString(web.title),
      url: readString(web.uri ?? web.url),
    });

    if (part) result.push(part);
  }

  return dedupeByUrl(result);
}

// info 规范化 OpenAI web search 引用
// info OpenAI annotations 格式：{ type: 'url_citation', url_citation: { url, title, ... } }
export function normalizeOpenAICitations(annotations: unknown): CitationPart[] {
  if (!Array.isArray(annotations)) return [];

  const result: CitationPart[] = [];

  for (const raw of annotations) {
    if (!isRecord(raw)) continue;

    // info OpenAI url_citation 类型校验
    if (raw.type !== 'url_citation') continue;

    const citation = isRecord(raw.url_citation) ? raw.url_citation : undefined;
    if (!citation) continue;

    const part = buildCitation({
      title: readString(citation.title),
      url: readString(citation.url),
    });

    if (part) result.push(part);
  }

  return dedupeByUrl(result);
}

// info 判断 provider 字符串归属
function resolveProvider(provider: string): CitationProvider | undefined {
  const lower = provider.toLowerCase();
  if (lower === 'anthropic') return 'anthropic';
  if (lower === 'gemini' || lower === 'google') return 'gemini';
  if (lower === 'openai') return 'openai';
  return undefined;
}

// info 统一入口 - 根据 provider 类型分发到对应规范化函数
// info 未知 provider 或无效输入返回空数组
export function normalizeCitations(
  rawCitations: unknown,
  provider: string,
): CitationPart[] {
  const resolved = resolveProvider(provider);
  if (!resolved) return [];

  switch (resolved) {
    case 'anthropic':
      return normalizeAnthropicCitations(rawCitations);
    case 'gemini':
      return normalizeGeminiCitations(rawCitations);
    case 'openai':
      return normalizeOpenAICitations(rawCitations);
    default:
      return [];
  }
}
