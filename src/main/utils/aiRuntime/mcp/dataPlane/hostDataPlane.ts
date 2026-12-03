// info host 数据面：经 McpLink 连接 host unit，完成 discover / list / call
// info 每个会话一个 link，modern unit 按上游身份跨会话共享；link 按 server 配置身份变化自动重开

import { isRecord, mcpIdentity, type McpServerSpec } from '../host/contract';
import { mcpSpecFromConfig } from '../host/bridge';
import { resolveMcpHostAccess } from '../host/daemon';
import { McpLink } from '../host/link';
import type {
  McpCallToolResponse,
  McpContentPart,
  McpServerConfig,
  McpTool,
  McpToolAnnotations,
} from '../types';
import { requestWithInputs, type McpMrtrRequester } from './mcpMrtrCore';
import type { McpDataPlaneCallOptions, McpMediaSink, McpSessionContext } from './types';

// info 未被租用的 modern unit 保留时长
const HOST_IDLE_MS = 60_000;

// info 一条缓存的会话 link
interface CachedLink {
  link: McpLink;
  spec: McpServerSpec;
  fingerprint: string;
}

// info 会话 link 缓存：key = sessionId + serverId
const linkCache = new Map<string, CachedLink>();

// info 生成缓存键
function cacheKey(sessionId: string, serverId: string): string {
  return `${sessionId}\u0000${serverId}`;
}

// info 关闭并移除一条缓存 link
function closeCached(key: string, cached: CachedLink): void {
  linkCache.delete(key);
  try {
    cached.link.close();
  } catch {
    // info 关闭失败忽略
  }
}

// info 打开或复用会话 link；server 配置身份变化时重开
export async function openHostLink(
  config: McpServerConfig,
  context: McpSessionContext,
  options?: McpDataPlaneCallOptions,
): Promise<McpLink> {
  const spec = mcpSpecFromConfig(config, { cwd: context.cwd });
  const key = cacheKey(context.sessionId, config.id);
  const fingerprint = mcpIdentity(spec);
  const cached = linkCache.get(key);
  if (cached && cached.fingerprint === fingerprint) return cached.link;
  if (cached) closeCached(key, cached);
  const host = resolveMcpHostAccess().access;
  const { era } = await host.resolve(spec, options?.signal);
  const link = await McpLink.open(
    {
      host,
      spec,
      era,
      name: config.name,
      instance: context.sessionId,
      idleMs: HOST_IDLE_MS,
      deadlineMs: config.timeout,
    },
    options?.signal,
  );
  linkCache.set(key, { link, spec, fingerprint });
  return link;
}

// info 关闭一个会话的全部 link
export function closeHostSession(sessionId: string): void {
  for (const [key, cached] of linkCache) {
    if (key.startsWith(`${sessionId}\u0000`)) closeCached(key, cached);
  }
}

// info 关闭全部 host link（测试/宿主退出）
export function closeAllHostLinks(): void {
  for (const [key, cached] of linkCache) closeCached(key, cached);
}

// info 发现 server
export function hostDiscover(
  config: McpServerConfig,
  context: McpSessionContext,
  options?: McpDataPlaneCallOptions,
): Promise<Record<string, unknown>> {
  return openHostLink(config, context, options).then((link) => link.discover({ signal: options?.signal }));
}

// info 原始工具描述
interface RawTool {
  name?: unknown;
  description?: unknown;
  inputSchema?: unknown;
  annotations?: unknown;
}

// info 映射工具注解
function annotationsOf(value: unknown): McpToolAnnotations | undefined {
  if (!isRecord(value)) return undefined;
  const out: McpToolAnnotations = {};
  if (typeof value.title === 'string') out.title = value.title;
  if (typeof value.readOnlyHint === 'boolean') out.readOnlyHint = value.readOnlyHint;
  if (typeof value.destructiveHint === 'boolean') out.destructiveHint = value.destructiveHint;
  if (typeof value.idempotentHint === 'boolean') out.idempotentHint = value.idempotentHint;
  if (typeof value.openWorldHint === 'boolean') out.openWorldHint = value.openWorldHint;
  return Object.keys(out).length > 0 ? out : undefined;
}

// info 映射单个工具
function mapTool(raw: RawTool, config: McpServerConfig): McpTool | undefined {
  if (typeof raw.name !== 'string' || raw.name.length === 0) return undefined;
  const annotations = annotationsOf(raw.annotations);
  return {
    name: raw.name,
    description: typeof raw.description === 'string' ? raw.description : undefined,
    inputSchema: isRecord(raw.inputSchema) ? raw.inputSchema : { type: 'object' },
    serverId: config.id,
    serverName: config.name,
    ...(annotations ? { annotations } : {}),
  };
}

// info 列出工具
export async function hostListTools(
  config: McpServerConfig,
  context: McpSessionContext,
  options?: McpDataPlaneCallOptions,
): Promise<McpTool[]> {
  const link = await openHostLink(config, context, options);
  const result = await link.listTools({}, { signal: options?.signal });
  const tools = Array.isArray(result.tools) ? (result.tools as RawTool[]) : [];
  return tools
    .map((tool) => mapTool(tool, config))
    .filter((tool): tool is McpTool => tool !== undefined);
}

// info 可直接内联给模型的图片 mime
const INLINE_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp']);

// info 把一条 Link 请求包装为 MRTR requester
export function toMrtrRequester(link: McpLink): McpMrtrRequester {
  return {
    request: (method, params, options) => link.request(method, params, options),
  };
}

// info 映射调用内容；媒体经注入的 sink 落盘，其余保持结构化
async function mapContent(value: unknown, sink?: McpMediaSink): Promise<McpContentPart[]> {
  if (!Array.isArray(value)) return [];
  const parts: McpContentPart[] = [];
  for (const item of value) {
    if (!isRecord(item) || typeof item.type !== 'string') continue;
    if (item.type === 'text' && typeof item.text === 'string') {
      parts.push({ type: 'text', text: item.text });
      continue;
    }
    if (item.type === 'image' && typeof item.data === 'string' && typeof item.mimeType === 'string') {
      if (INLINE_IMAGE_MIMES.has(item.mimeType) || !sink) {
        parts.push({ type: 'image', data: item.data, mimeType: item.mimeType });
      } else {
        const saved = await sink.saveMedia({ data: item.data, mimeType: item.mimeType });
        parts.push({
          type: 'text',
          text: saved.savedPath
            ? `[Image: ${item.mimeType}, ${saved.bytes} bytes saved to ${saved.savedPath}]`
            : `[Image: ${item.mimeType}, ${saved.bytes} bytes, delivered to user]`,
        });
      }
      continue;
    }
    if (item.type === 'audio' && typeof item.data === 'string' && typeof item.mimeType === 'string') {
      if (!sink) {
        parts.push({ type: 'audio', data: item.data, mimeType: item.mimeType });
        continue;
      }
      const saved = await sink.saveMedia({ data: item.data, mimeType: item.mimeType });
      parts.push({
        type: 'text',
        text: saved.savedPath
          ? `[Audio: ${item.mimeType}, ${saved.bytes} bytes saved to ${saved.savedPath}]`
          : `[Audio: ${item.mimeType}, ${saved.bytes} bytes, delivered to user]`,
      });
      continue;
    }
    if (item.type === 'resource_link' && typeof item.uri === 'string') {
      parts.push({
        type: 'resource_link',
        uri: item.uri,
        ...(typeof item.name === 'string' ? { name: item.name } : {}),
        ...(typeof item.title === 'string' ? { title: item.title } : {}),
        ...(typeof item.description === 'string' ? { description: item.description } : {}),
        ...(typeof item.mimeType === 'string' ? { mimeType: item.mimeType } : {}),
      });
      continue;
    }
    const resource = item.resource;
    if (item.type === 'resource' && isRecord(resource) && typeof resource.uri === 'string') {
      // info 二进制 blob 在有 sink 时落盘，文本资源保持内联
      if (typeof resource.blob === 'string' && typeof resource.text !== 'string' && sink) {
        const saved = await sink.saveMedia({
          data: resource.blob,
          ...(typeof resource.mimeType === 'string' ? { mimeType: resource.mimeType } : {}),
          uri: resource.uri,
        });
        parts.push({
          type: 'text',
          text: saved.savedPath
            ? `[Resource: ${resource.mimeType ?? 'application/octet-stream'}, uri=${resource.uri}, ${saved.bytes} bytes saved to ${saved.savedPath}]`
            : `[Resource: ${resource.mimeType ?? 'application/octet-stream'}, uri=${resource.uri}, ${saved.bytes} bytes, delivered to user]`,
        });
        continue;
      }
      parts.push({
        type: 'resource',
        resource: {
          uri: resource.uri,
          ...(typeof resource.mimeType === 'string' ? { mimeType: resource.mimeType } : {}),
          ...(typeof resource.text === 'string' ? { text: resource.text } : {}),
          ...(typeof resource.blob === 'string' ? { blob: resource.blob } : {}),
        },
      });
    }
  }
  return parts;
}

// info 调用工具：MRTR 输入请求由 resolveInput 闭环，媒体交给 mediaSink
export async function hostCallTool(
  config: McpServerConfig,
  context: McpSessionContext,
  toolName: string,
  args: Record<string, unknown>,
  options?: McpDataPlaneCallOptions,
): Promise<McpCallToolResponse> {
  const link = await openHostLink(config, context, options);
  const raw = await requestWithInputs({
    requester: toMrtrRequester(link),
    method: 'tools/call',
    baseParams: { name: toolName, arguments: args },
    options: {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
    },
    resolveInput: options?.resolveInput,
    serverName: config.name,
    serverId: config.id,
  });
  return {
    content: await mapContent(raw.content, options?.mediaSink),
    isError: raw.isError === true,
    ...(raw.structuredContent !== undefined ? { structuredContent: raw.structuredContent } : {}),
  };
}
