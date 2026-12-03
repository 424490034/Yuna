// info MCP 工具调用的会话运行时解析
// info 统一从请求上下文取会话/工作区，注入 roots、elicitation 表单队列与媒体落盘目录

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { getRequestContextValue } from '../core/requestContext';
import { saveMediaBlob } from './mcpMediaBlobCore';
import {
  createMcpElicitationBroker,
  type McpElicitationBroker,
} from './mcpElicitationBrokerCore';
import type {
  McpDataPlaneCallOptions,
  McpElicitHandler,
  McpMediaSink,
  McpRootEntry,
  McpSessionContext,
} from './dataPlane/types';
import type { McpServerConfig } from './types';

// info 会话运行时
export interface McpToolSessionRuntime {
  // info 会话标识
  readonly sessionId: string;
  // info stdio 工作目录
  readonly cwd?: string;
  // info 本地 roots
  readonly roots?: readonly McpRootEntry[];
  // info 媒体落盘目录（会话 .yuna/mcp-artifacts）
  readonly artifactsDir?: string;
  // info elicitation 表单处理器
  readonly elicit?: McpElicitHandler;
}

// info 会话运行时解析入参
export interface McpToolRuntimeInput {
  readonly serverId: string;
  readonly serverName: string;
}

// info 会话运行时提供者（宿主可覆盖默认工作区解析）
export type McpToolRuntimeProvider = (
  input: McpToolRuntimeInput,
) => McpToolSessionRuntime | undefined;

// info 进程级统一 elicitation 表单队列
export const mcpElicitationBroker: McpElicitationBroker = createMcpElicitationBroker();

// info 宿主注入的运行时提供者
let runtimeProvider: McpToolRuntimeProvider | null = null;

// info 注册运行时提供者（IDE/频道层可注入真实会话工作区与 UI 队列）
export function configureMcpToolRuntimeProvider(
  provider: McpToolRuntimeProvider | null,
): void {
  runtimeProvider = provider;
}

// info 复位运行时提供者（测试专用）
export function resetMcpToolRuntimeProviderForTest(): void {
  runtimeProvider = null;
}

// info 读取请求上下文中的字符串
function contextString(key: string): string | undefined {
  const value = getRequestContextValue<unknown>(key);
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

// info 归一目录名片段（防止会话 id 中的路径分隔符逃逸）
function safeSegment(value: string): string {
  return value.replace(/[^a-zA-Z0-9._-]/g, '_');
}

// info 延迟读取 IDE 工作区根（避免 aiRuntime 顶层加载 nodeServer 模块）
async function readWorkspaceRoot(): Promise<string | undefined> {
  try {
    const mod = await import('../../nodeServer/server/ideAsync/workspaceSnapshot');
    return mod.readIdeWorkspaceRoot() ?? undefined;
  } catch {
    return undefined;
  }
}

// info 构造默认会话运行时：有工作区时提供 roots 与媒体目录，否则仅提供表单队列
async function resolveDefaultRuntime(sessionId: string): Promise<McpToolSessionRuntime> {
  const workspaceRoot =
    contextString('workspaceRoot') ?? contextString('cwd') ?? (await readWorkspaceRoot());
  const elicit: McpElicitHandler = (request) =>
    mcpElicitationBroker.ask({ ...request, sessionId });
  if (!workspaceRoot) {
    return { sessionId, elicit };
  }
  const roots: McpRootEntry[] = [
    { uri: pathToFileURL(workspaceRoot).href, name: path.basename(workspaceRoot) },
  ];
  return {
    sessionId,
    cwd: workspaceRoot,
    roots,
    artifactsDir: path.join(workspaceRoot, '.yuna', 'mcp-artifacts', safeSegment(sessionId)),
    elicit,
  };
}

// info 构造 MCP 媒体落盘注入点
function buildMediaSink(artifactsDir: string): McpMediaSink {
  return {
    saveMedia: (media) => saveMediaBlob({ ...media, artifactsDir }),
  };
}

// info 解析一次工具调用的会话上下文与数据面选项
export async function resolveMcpToolSessionRuntime(
  server: McpServerConfig,
): Promise<{
  context: McpSessionContext;
  options: McpDataPlaneCallOptions;
}> {
  const sessionId = contextString('conversationId') ?? 'default';
  const input: McpToolRuntimeInput = { serverId: server.id, serverName: server.name };
  const runtime = runtimeProvider?.(input) ?? (await resolveDefaultRuntime(sessionId));

  // info resolver 只在存在 roots 或 elicitation 处理器时注入，避免能力虚报
  const resolveInput: NonNullable<McpDataPlaneCallOptions['resolveInput']> = {
    ...(runtime.roots ? { roots: () => [...runtime.roots ?? []] } : {}),
    ...(runtime.elicit ? { elicit: runtime.elicit } : {}),
  };
  const hasResolver = Boolean(resolveInput.roots || resolveInput.elicit);
  const options: McpDataPlaneCallOptions = {
    ...(hasResolver ? { resolveInput } : {}),
    ...(runtime.artifactsDir ? { mediaSink: buildMediaSink(runtime.artifactsDir) } : {}),
  };
  const context: McpSessionContext = {
    sessionId: runtime.sessionId,
    ...(runtime.cwd ? { cwd: runtime.cwd } : {}),
  };
  return { context, options };
}
