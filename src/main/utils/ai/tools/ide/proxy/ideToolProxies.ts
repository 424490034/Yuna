// info IDE 代理工具工厂：把 IDE 上游文件套件（read/write/edit/grep/glob/ast_grep）包装为 yuan AnyAgentTool
// info 名称/描述/参数 schema 全部取自 IDE 上游目录（dump 产物），执行经 IdeToolWorkerClient RPC 透传
// info 审批面：write/edit 为 dangerous + forceApproval（审批拒绝时不会进入 worker）

import { getRequestContextValue } from '../../../../aiRuntime/core/requestContext';
import type { AnyAgentTool, ToolExecutionContext, ToolModelOutput } from '../../_shared/toolTypes';
import { IdeToolRpcError, type IdeToolCallInput } from '../clientTypes';
import { getIdeToolWorkerClient, type IdeToolWorkerClient } from '../IdeToolWorkerClient';
import { IDE_TOOL_NAMES, type IdeToolName } from '../protocol';
import { getIdeToolCatalogEntry } from './ideToolCatalog';
import { parseDebugDetails } from './debugDetailsView';
import { appendIdeToolDetailsSuffix } from './ideToolResultDetails';
import { normalizeToolRenderDetails } from '../../../../../../shared/ide/toolRenderDetails';
import {
  registerToolRenderDetails,
  resolveToolCallIdForDetails,
} from '../../../../../../shared/ide/toolRenderDetailsChannel';
import { pushToolRenderDetailsEvent } from './toolRenderDetailsPush';

/** 代理工具 RPC 超时（毫秒）：大于框架默认，慢盘大文件读取/grep 留余量 */
const IDE_TOOL_PROXY_RPC_TIMEOUT_MS = 120_000;

/** debug（DAP）只读 action 集合：仅观察程序状态不执行，与引擎 DEBUG_READONLY_ACTIONS 1:1 */
export const DEBUG_READONLY_ACTIONS: ReadonlySet<string> = new Set([
  'output',
  'threads',
  'stack_trace',
  'scopes',
  'variables',
  'disassemble',
  'read_memory',
  'loaded_sources',
  'modules',
  'sessions',
]);

/** 判定 debug action 是否只读（非字符串或未知 action 一律按执行类处理） */
export function isDebugReadonlyAction(action: unknown): boolean {
  return typeof action === 'string' && DEBUG_READONLY_ACTIONS.has(action);
}

/** IDE 工具结果 content 块最小面 */
interface IdeToolContentBlock {
  type: string;
  text?: string;
}

/** 解析 IDE 会话键：优先执行上下文，其次请求上下文 conversationId，最后共享键 */
function resolveSessionKey(context?: ToolExecutionContext): string {
  if (context?.sessionKey) return context.sessionKey;
  const conversationId = getRequestContextValue<string>('conversationId');
  return conversationId ?? 'IDE-shared';
}

/** 解析工作目录：优先执行上下文 workspaceDir，回落进程 cwd（与旧 openclaw 工具一致） */
function resolveCwd(context?: ToolExecutionContext): string {
  return context?.workspaceDir ?? process.cwd();
}

/** 解析活跃模型名（IDE classifyModel 分档挂点）：请求上下文 modelId，可能缺省 */
function resolveActiveModel(): string | undefined {
  const modelId = getRequestContextValue<string>('modelId');
  return typeof modelId === 'string' && modelId !== '' ? modelId : undefined;
}

/**
 * IDE 结果转模型可见内容：content 块 text 拼接 + details 截断/翻页提示。
 * 渲染细节（notice/checkoutNotice/access/changes）走旁路通道，不进入模型文本。
 * @param tool IDE 工具名
 * @param output worker 结果
 * @param toolCallId 工具调用 id（缺省不登记渲染细节）
 * @returns 模型可见内容
 */
function ideToolResultToModelOutput(
  tool: IdeToolName,
  output: unknown,
  toolCallId?: string,
): ToolModelOutput {
  const result = output as
    | {
        content?: IdeToolContentBlock[];
        details?: unknown;
      }
    | null;
  const text = (result?.content ?? [])
    .map((block) => block.text ?? '')
    .filter((part) => part !== '')
    .join('\n');
  // info 可渲染细节旁路登记：模型文本保持干净，UI 由独立事件/结构化字段消费
  const renderDetails = normalizeToolRenderDetails(result?.details);
  if (renderDetails && toolCallId) {
    const key = resolveToolCallIdForDetails(toolCallId, tool);
    registerToolRenderDetails(key, renderDetails);
    pushToolRenderDetailsEvent({ toolCallId: key, toolName: tool, details: renderDetails });
  }
  // info details 全量透传：read 截断/nextOffset、grep 触顶/nextSkip/binaryMatches/missingPaths、
  // info glob 文件数与截断、bash 超时/退出码；无元数据时原样返回文本
  return { type: 'text', value: appendIdeToolDetailsSuffix(text, tool, result?.details) };
}

/** 执行 IDE 代理调用：TOOL_ERROR 转为 isError 结果（对模型即真实结果），其余 RPC 异常上抛 */
async function executeIdeToolProxy(
  client: IdeToolWorkerClient,
  tool: IdeToolName,
  params: unknown,
  context?: ToolExecutionContext,
): Promise<unknown> {
  const input: IdeToolCallInput = {
    sessionKey: resolveSessionKey(context),
    cwd: resolveCwd(context),
    tool,
    params,
    model: resolveActiveModel(),
    timeoutMs: IDE_TOOL_PROXY_RPC_TIMEOUT_MS,
    signal: context?.signal,
  };
  try {
    const output = await client.call(input);
    // info debug（DAP）结构化结果推送：主进程解析 details 后经既有聊天事件通道投递渲染层（fire-and-forget）
    if (tool === 'debug') {
      pushDebugResultView(params, output);
    }
    return output;
  } catch (error) {
    if (error instanceof IdeToolRpcError && error.code === 'TOOL_ERROR') {
      return { isError: true, content: [{ type: 'text', text: error.message }] };
    }
    throw error;
  }
}

/** 请求上下文中调试推送可用的窗口 id（缺失表示非 IDE 聊天链路，静默跳过推送） */
function resolveDebugPushWinId(): string | undefined {
  const yunaWinId = getRequestContextValue<string>('yunaWinId');
  return typeof yunaWinId === 'string' && yunaWinId !== '' ? yunaWinId : undefined;
}

/** 组装 debug 结果推送载荷（threadId 尽力携带，缺省不带） */
function buildDebugPushPayload(params: unknown, output: unknown): Record<string, unknown> {
  const action = (params as { action?: unknown } | null)?.action;
  const threadId = getRequestContextValue<string>('threadId');
  return {
    type: 'ide_debug_result',
    ...(typeof threadId === 'string' && threadId !== '' ? { threadId } : {}),
    action: typeof action === 'string' ? action : 'unknown',
    view: parseDebugDetails(action, output),
  };
}

/** debug 结果推送（fire-and-forget：窗口缺失/通道异常静默，不影响工具结果返回） */
function pushDebugResultView(params: unknown, output: unknown): void {
  try {
    const yunaWinId = resolveDebugPushWinId();
    if (!yunaWinId) return;
    const payload = buildDebugPushPayload(params, output);
    // info 惰性动态 import 防止 ideChatService 大模块进入代理工具的静态依赖图（避免循环依赖与加载开销）
    void import('../../../../aiRuntime/ide/chat/ideChatService')
      .then(({ pushIdeChatEvent }) => pushIdeChatEvent(yunaWinId, payload))
      .catch(() => undefined);
  } catch {
    // info 推送失败不影响工具结果（fire-and-forget）
  }
}

/** 构建单个 IDE 代理工具（审批/只读标记按 IDE 工具语义映射） */
function buildIdeToolProxy(client: IdeToolWorkerClient, tool: IdeToolName): AnyAgentTool {
  const entry = getIdeToolCatalogEntry(tool);
  // info 写类与命令执行类工具统一走危险 + 强审批（bash 可产生任意副作用，须用户审批兜底）
  const isMutating =
    tool === 'write' || tool === 'edit' || tool === 'ast_edit' || tool === 'bash';
  // info eval（统一执行内核）可执行任意代码：按危险工具处理并强制审批
  if (tool === 'eval') {
    return {
      name: entry.name,
      description: entry.description,
      parameters: entry.parameters,
      category: 'runtime',
      dangerous: true,
      forceApproval: true,
      readOnly: false,
      // info 超时由工具自身 timeout 参数控制，RPC 层保持与其余工具一致
      timeout: IDE_TOOL_PROXY_RPC_TIMEOUT_MS + 10_000,
      toModelOutput: ({ toolCallId, output }) => ideToolResultToModelOutput(tool, output, toolCallId),
      execute: (params) => executeIdeToolProxy(client, tool, params),
      executeWithContext: (params, context) => executeIdeToolProxy(client, tool, params, context),
    };
  }
  // info debug（DAP）按 action 分级审批：只读观察免审批、执行类强审批（其余工具保持 tool 级逻辑不变）
  if (tool === 'debug') {
    return {
      name: entry.name,
      description: entry.description,
      parameters: entry.parameters,
      category: 'runtime',
      dangerous: false,
      readOnly: false,
      needsApprovalInput: (params) =>
        !isDebugReadonlyAction((params as { action?: unknown }).action),
      timeout: IDE_TOOL_PROXY_RPC_TIMEOUT_MS + 10_000,
      toModelOutput: ({ toolCallId, output }) => ideToolResultToModelOutput(tool, output, toolCallId),
      execute: (params) => executeIdeToolProxy(client, tool, params),
      executeWithContext: (params, context) => executeIdeToolProxy(client, tool, params, context),
    };
  }
  return {
    name: entry.name,
    description: entry.description,
    parameters: entry.parameters,
    category: 'filesystem',
    dangerous: isMutating,
    forceApproval: isMutating,
    readOnly: !isMutating,
    // info IDE 工具自带 abort 透传与超时，框架级超时与 RPC 上限保持一致并留收口余量
    timeout: IDE_TOOL_PROXY_RPC_TIMEOUT_MS + 10_000,
    toModelOutput: ({ toolCallId, output }) => ideToolResultToModelOutput(tool, output, toolCallId),
    execute: (params) => executeIdeToolProxy(client, tool, params),
    executeWithContext: (params, context) => executeIdeToolProxy(client, tool, params, context),
  };
}

/**
 * 代理层排除集：仅内核 LSP 工具不在代理层产出（经 ideChatService 注册面提供审批分级与
 * worker 转发；协议白名单保留 lsp 供 call 帧校验）。
 */
const PROXY_EXCLUDED_TOOLS: readonly string[] = ['lsp'];

/** 创建 IDE 代理工具集（文件套件 + 扩展 ast_grep/bash/think + DAP debug，顺序与协议白名单一致） */
export function createIdeToolProxies(options?: { client?: IdeToolWorkerClient }): AnyAgentTool[] {
  const client = options?.client ?? getIdeToolWorkerClient();
  return IDE_TOOL_NAMES.filter((tool) => !PROXY_EXCLUDED_TOOLS.includes(tool)).map((tool) =>
    buildIdeToolProxy(client, tool),
  );
}

/** 分档描述刷新结果明细（refreshed/failed 为工具名列表） */
export interface IdeToolDescribeRefreshResult {
  /** 刷新成功的工具名 */
  refreshed: string[];
  /** 刷新失败（fail-open 保留 catalog 值）的工具名 */
  failed: string[];
}

/** 分档描述刷新选项 */
export interface IdeToolDescribeRefreshOptions {
  /** 活跃模型名（worker classifyModel/editDescription 据此产出分档变体） */
  model?: string;
  /** worker 客户端（缺省进程单例） */
  client?: IdeToolWorkerClient;
  /** 参与刷新的工具（默认仅 edit：五件套中唯一按模型动态分档产出描述/参数 schema 的工具） */
  toolNames?: readonly IdeToolName[];
  /** 单工具 describe 超时（毫秒，默认 8s；超时 fail-open 不阻塞请求组装） */
  timeoutMs?: number;
}

/** describe 单工具默认超时：worker 已就绪时为毫秒级，未就绪时兜底不让请求组装久等 */
const DEFAULT_DESCRIBE_REFRESH_TIMEOUT_MS = 8_000;

/** 为 describe 附加超时收口（超时抛错走 fail-open 分支） */
function withTimeout<T>(promise: Promise<T>, timeoutMs: number, tool: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`IDE describe 超时: ${tool}`)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** 按活跃模型刷新代理工具分档描述与参数 schema（IDE 原生 describe 帧，fail-open 保留 catalog 值） */
export async function refreshIdeToolProxyDescriptions(
  tools: AnyAgentTool[],
  options?: IdeToolDescribeRefreshOptions,
): Promise<IdeToolDescribeRefreshResult> {
  const client = options?.client ?? getIdeToolWorkerClient();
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
        // info worker describe 帧仍可能引用不存在的 `search` 工具；统一改回 `grep`
        if (tool === 'edit') {
          proxyTool.description = proxyTool.description.split('`read`/`search`').join('`read`/`grep`');
        }
        refreshed.push(tool);
      } catch {
        failed.push(tool);
      }
    }),
  );
  return { refreshed, failed };
}
