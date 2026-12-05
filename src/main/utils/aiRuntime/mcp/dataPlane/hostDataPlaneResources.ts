// info host 数据面的资源与提示模板操作：复用 hostDataPlane 的会话 link 缓存

import { isRecord } from '../host/contract';
import type {
  McpPrompt,
  McpPromptContent,
  McpResource,
  McpResourceContent,
  McpServerConfig,
} from '../types';
import { openHostLink, toMrtrRequester } from './hostDataPlane';
import { requestWithInputs } from './mcpMrtrCore';
import type { McpDataPlaneCallOptions, McpSessionContext } from './types';

// info 列出资源
export async function hostListResources(
  config: McpServerConfig,
  context: McpSessionContext,
  options?: McpDataPlaneCallOptions,
): Promise<McpResource[]> {
  const link = await openHostLink(config, context, options);
  const result = await link.listResources({ signal: options?.signal });
  const resources = Array.isArray(result.resources) ? result.resources : [];
  return resources
    .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.uri === 'string')
    .map((item) => ({
      uri: item.uri as string,
      ...(typeof item.name === 'string' ? { name: item.name } : {}),
      ...(typeof item.description === 'string' ? { description: item.description } : {}),
      ...(typeof item.mimeType === 'string' ? { mimeType: item.mimeType } : {}),
    }));
}

// info 读取资源
export async function hostReadResource(
  config: McpServerConfig,
  context: McpSessionContext,
  uri: string,
  options?: McpDataPlaneCallOptions,
): Promise<McpResourceContent> {
  const link = await openHostLink(config, context, options);
  const result = await requestWithInputs({
    requester: toMrtrRequester(link),
    method: 'resources/read',
    baseParams: { uri },
    options: {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
    },
    resolveInput: options?.resolveInput,
    serverName: config.name,
    serverId: config.id,
  });
  const contents = Array.isArray(result.contents)
    ? result.contents.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
  const first = contents[0];
  const mapped = contents.map((item) => ({
    uri: typeof item.uri === 'string' ? item.uri : uri,
    ...(typeof item.mimeType === 'string' ? { mimeType: item.mimeType } : {}),
    ...(typeof item.text === 'string' ? { text: item.text } : {}),
    ...(typeof item.blob === 'string' ? { blob: item.blob } : {}),
  }));
  return {
    uri,
    ...(first && typeof first.mimeType === 'string' ? { mimeType: first.mimeType } : {}),
    ...(first && typeof first.text === 'string' ? { text: first.text } : {}),
    ...(first && typeof first.blob === 'string' ? { blob: first.blob } : {}),
    ...(mapped.length > 0 ? { contents: mapped } : {}),
  };
}

// info 列出提示模板
export async function hostListPrompts(
  config: McpServerConfig,
  context: McpSessionContext,
  options?: McpDataPlaneCallOptions,
): Promise<McpPrompt[]> {
  const link = await openHostLink(config, context, options);
  const result = await link.listPrompts({ signal: options?.signal });
  const prompts = Array.isArray(result.prompts) ? result.prompts : [];
  return prompts
    .filter((item): item is Record<string, unknown> => isRecord(item) && typeof item.name === 'string')
    .map((item) => ({
      name: item.name as string,
      ...(typeof item.description === 'string' ? { description: item.description } : {}),
      ...(Array.isArray(item.arguments) ? { arguments: item.arguments as McpPrompt['arguments'] } : {}),
    }));
}

// info 获取提示模板内容
export async function hostGetPrompt(
  config: McpServerConfig,
  context: McpSessionContext,
  name: string,
  args: Record<string, string>,
  options?: McpDataPlaneCallOptions,
): Promise<McpPromptContent> {
  const link = await openHostLink(config, context, options);
  const result = await requestWithInputs({
    requester: toMrtrRequester(link),
    method: 'prompts/get',
    baseParams: { name, arguments: args },
    options: {
      ...(options?.signal ? { signal: options.signal } : {}),
      ...(options?.onProgress ? { onProgress: options.onProgress } : {}),
    },
    resolveInput: options?.resolveInput,
    serverName: config.name,
    serverId: config.id,
  });
  const messages = Array.isArray(result.messages)
    ? (result.messages as McpPromptContent['messages'])
    : [];
  return { messages };
}
