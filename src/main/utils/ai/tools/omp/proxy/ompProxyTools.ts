// info omp 代理工具工厂：把 omp 上游文件套件（read/write/edit/grep/glob/ast_grep）包装为 yuan AnyAgentTool
// info 名称/描述/参数 schema 全部取自 omp 上游目录（dump 产物），执行经 OmpWorkerClient RPC 透传
// info 审批面：write/edit 为 dangerous + forceApproval（审批拒绝时不会进入 worker）

import { getRequestContextValue } from '../../../../aiRuntime/core/requestContext';
import type { AnyAgentTool, ToolExecutionContext, ToolModelOutput } from '../../_shared/toolTypes';
import { OmpRpcError, type OmpCallInput } from '../clientTypes';
import { getOmpWorkerClient, type OmpWorkerClient } from '../OmpWorkerClient';
import { OMP_TOOL_NAMES, type OmpToolName } from '../protocol';
import { getOmpToolCatalogEntry } from './ompToolCatalog';

/** 代理工具 RPC 超时（毫秒）：大于框架默认，慢盘大文件读取/grep 留余量 */
const OMP_PROXY_RPC_TIMEOUT_MS = 120_000;

/** omp 工具结果 content 块最小面 */
interface OmpContentBlock {
  type: string;
  text?: string;
}

/** 解析 omp 会话键：优先执行上下文，其次请求上下文 conversationId，最后共享键 */
function resolveSessionKey(context?: ToolExecutionContext): string {
  if (context?.sessionKey) return context.sessionKey;
  const conversationId = getRequestContextValue<string>('conversationId');
  return conversationId ?? 'omp-shared';
}

/** 解析工作目录：优先执行上下文 workspaceDir，回落进程 cwd（与旧 openclaw 工具一致） */
function resolveCwd(context?: ToolExecutionContext): string {
  return context?.workspaceDir ?? process.cwd();
}

/** 解析活跃模型名（omp classifyModel 分档挂点）：请求上下文 modelId，可能缺省 */
function resolveActiveModel(): string | undefined {
  const modelId = getRequestContextValue<string>('modelId');
  return typeof modelId === 'string' && modelId !== '' ? modelId : undefined;
}

/** omp 结果转模型可见内容：content 块 text 拼接（isError 由 execute 层返回保持 omp 语义） */
function ompResultToModelOutput(output: unknown): ToolModelOutput {
  const result = output as { content?: OmpContentBlock[] } | null;
  const text = (result?.content ?? [])
    .map((block) => block.text ?? '')
    .filter((part) => part !== '')
    .join('\n');
  return { type: 'text', value: text };
}

/** 执行 omp 代理调用：TOOL_ERROR 转为 isError 结果（对模型即真实结果），其余 RPC 异常上抛 */
async function executeOmpProxy(
  client: OmpWorkerClient,
  tool: OmpToolName,
  params: unknown,
  context?: ToolExecutionContext,
): Promise<unknown> {
  const input: OmpCallInput = {
    sessionKey: resolveSessionKey(context),
    cwd: resolveCwd(context),
    tool,
    params,
    model: resolveActiveModel(),
    timeoutMs: OMP_PROXY_RPC_TIMEOUT_MS,
    signal: context?.signal,
  };
  try {
    return await client.call(input);
  } catch (error) {
    if (error instanceof OmpRpcError && error.code === 'TOOL_ERROR') {
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
    throw error;
  }
}

/** 构建单个 omp 代理工具（审批/只读标记按 omp 工具语义映射） */
function buildOmpProxyTool(client: OmpWorkerClient, tool: OmpToolName): AnyAgentTool {
  const entry = getOmpToolCatalogEntry(tool);
  // info 写类与命令执行类工具统一走危险 + 强审批（bash 可产生任意副作用，须用户审批兜底）
  const isMutating = tool === 'write' || tool === 'edit' || tool === 'bash';
  return {
    name: entry.name,
    description: entry.description,
    parameters: entry.parameters,
    category: 'filesystem',
    dangerous: isMutating,
    forceApproval: isMutating,
    readOnly: !isMutating,
    // info omp 工具自带 abort 透传与超时，框架级超时与 RPC 上限保持一致并留收口余量
    timeout: OMP_PROXY_RPC_TIMEOUT_MS + 10_000,
    toModelOutput: ({ output }) => ompResultToModelOutput(output),
    execute: (params) => executeOmpProxy(client, tool, params),
    executeWithContext: (params, context) => executeOmpProxy(client, tool, params, context),
  };
}

/** 创建 omp 代理工具集（Phase 1 五件套 + Phase 2 只读 ast_grep，顺序与协议白名单一致） */
export function createOmpProxyTools(options?: { client?: OmpWorkerClient }): AnyAgentTool[] {
  const client = options?.client ?? getOmpWorkerClient();
  return OMP_TOOL_NAMES.map((tool) => buildOmpProxyTool(client, tool));
}

/** 分档描述刷新结果明细（refreshed/failed 为工具名列表） */
export interface OmpDescribeRefreshResult {
  /** 刷新成功的工具名 */
  refreshed: string[];
  /** 刷新失败（fail-open 保留 catalog 值）的工具名 */
  failed: string[];
}

/** 分档描述刷新选项 */
export interface OmpDescribeRefreshOptions {
  /** 活跃模型名（worker classifyModel/editDescription 据此产出分档变体） */
  model?: string;
  /** worker 客户端（缺省进程单例） */
  client?: OmpWorkerClient;
  /** 参与刷新的工具（默认仅 edit：五件套中唯一按模型动态分档产出描述/参数 schema 的工具） */
  toolNames?: readonly OmpToolName[];
  /** 单工具 describe 超时（毫秒，默认 8s；超时 fail-open 不阻塞请求组装） */
  timeoutMs?: number;
}

/** describe 单工具默认超时：worker 已就绪时为毫秒级，未就绪时兜底不让请求组装久等 */
const DEFAULT_DESCRIBE_REFRESH_TIMEOUT_MS = 8_000;

/** 为 describe 附加超时收口（超时抛错走 fail-open 分支） */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, tool: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`omp describe 超时: ${tool}`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** 按活跃模型刷新代理工具分档描述与参数 schema（omp 原生 describe 帧，fail-open 保留 catalog 值） */
export async function refreshOmpProxyDescriptions(
  tools: AnyAgentTool[],
  options?: OmpDescribeRefreshOptions,
): Promise<OmpDescribeRefreshResult> {
  const client = options?.client ?? getOmpWorkerClient();
  const targets = (options?.toolNames ?? ['edit']).slice();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_DESCRIBE_REFRESH_TIMEOUT_MS;
  const refreshed: string[] = [];
  const failed: string[] = [];
  await Promise.all(
    targets.map(async (tool) => {
      const proxyTool = tools.find((candidate) => candidate.name === tool);
      if (!proxyTool) {
        failed.push(tool);
        return;
      }
      try {
        const described = await withTimeout(client.describe(tool, options?.model), timeoutMs, tool);
        proxyTool.description = described.description;
        proxyTool.parameters = described.parameters;
        refreshed.push(tool);
      } catch {
        failed.push(tool);
      }
    }),
  );
  return { refreshed, failed };
}
