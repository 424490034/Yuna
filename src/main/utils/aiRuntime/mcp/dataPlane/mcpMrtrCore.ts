// info MRTR（multi-round-trip）输入请求闭环：解析 input_required、自动补答并重试
// info roots/list 直接以本地 roots 回答；elicitation/create 交给注入的 UI handler

import { isRecord } from '../host/contract';
import {
  isInputRequiredResult,
  MCP_ELICITING_CLIENT_CAPABILITIES,
  requestStateOf,
  withRequestMeta,
} from '../host/protocol';
import type { McpElicitRequest, McpInputResolver } from './types';

// info MRTR 最大往返轮次，超过视为服务端未收敛
export const MCP_MAX_INPUT_ROUNDS = 8;

// info 一条待补输入请求
export interface McpInputRequestEntry {
  key: string;
  method: string;
  params: unknown;
}

// info 服务端要求了本端不支持的输入类型
export class McpUnsupportedInputError extends Error {
  readonly key: string;
  readonly method: string;

  constructor(key: string, method: string) {
    super(`Unsupported MCP input request: ${method}`);
    this.name = 'McpUnsupportedInputError';
    this.key = key;
    this.method = method;
  }
}

// info input_required 结构非法（既无请求也无状态）
export class McpMalformedInputRequiredError extends Error {
  constructor(message = 'MCP input_required result carried no input requests or request state') {
    super(message);
    this.name = 'McpMalformedInputRequiredError';
  }
}

// info 往返轮次超限
export class McpInputRoundLimitError extends Error {
  constructor(limit: number) {
    super(`MCP input required exceeded ${limit} round trips`);
    this.name = 'McpInputRoundLimitError';
  }
}

// info 解析输入请求：兼容 key→{method,params} 对象与带 key 的数组两种形式
export function parseInputRequests(raw: unknown): McpInputRequestEntry[] {
  if (Array.isArray(raw)) {
    const entries: McpInputRequestEntry[] = [];
    for (const item of raw) {
      if (!isRecord(item) || typeof item.key !== 'string' || typeof item.method !== 'string') continue;
      entries.push({ key: item.key, method: item.method, params: item.params });
    }
    return entries;
  }
  if (!isRecord(raw)) return [];
  const entries: McpInputRequestEntry[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (!isRecord(value) || typeof value.method !== 'string') continue;
    entries.push({ key, method: value.method, params: value.params });
  }
  return entries;
}

// info 从 ask 参数读取 elicitation 表单请求；兼容直接参数与嵌套 request
function parseElicitRequest(params: unknown): McpElicitRequest | undefined {
  if (!isRecord(params)) return undefined;
  const candidate = isRecord(params.request) ? params.request : params;
  if (typeof candidate.message !== 'string') return undefined;
  const schema = candidate.requestedSchema;
  if (!isRecord(schema) || !isRecord(schema.properties)) return undefined;
  return {
    mode: 'form',
    message: candidate.message,
    requestedSchema: {
      type: 'object',
      properties: schema.properties as McpElicitRequest['requestedSchema']['properties'],
      ...(Array.isArray(schema.required)
        ? { required: schema.required.filter((value): value is string => typeof value === 'string') }
        : {}),
    },
  };
}

// info 回答一条输入请求
async function answerInputRequest(input: {
  entry: McpInputRequestEntry;
  resolver: McpInputResolver | undefined;
  serverName: string;
  serverId: string;
  signal?: AbortSignal;
}): Promise<unknown> {
  const { entry, resolver } = input;
  if (entry.method === 'roots/list') {
    // info 没有 roots 解析器时显式拒绝，避免静默返回空 roots 让 server 误以为无工作区
    if (!resolver?.roots) throw new McpUnsupportedInputError(entry.key, entry.method);
    return { roots: resolver.roots() };
  }
  if (entry.method === 'elicitation/create') {
    if (!resolver?.elicit) throw new McpUnsupportedInputError(entry.key, entry.method);
    const request = parseElicitRequest(entry.params);
    if (!request) throw new McpMalformedInputRequiredError('MCP elicitation request was malformed');
    return resolver.elicit({
      serverName: input.serverName,
      serverId: input.serverId,
      request,
      ...(input.signal ? { signal: input.signal } : {}),
    });
  }
  throw new McpUnsupportedInputError(entry.key, entry.method);
}

// info 构造重试参数：保留原始参数并附加 inputResponses 与 requestState
export function buildInputRetryParams(
  baseParams: Record<string, unknown>,
  requestState: string | undefined,
  responses: Record<string, unknown>,
): Record<string, unknown> {
  return {
    ...baseParams,
    inputResponses: responses,
    ...(requestState !== undefined ? { requestState } : {}),
  };
}

// info 可发起请求的最小接口（便于纯核心测试与不同栈复用）
export interface McpMrtrRequester {
  request(
    method: string,
    params: Record<string, unknown>,
    options?: { signal?: AbortSignal; onProgress?: (progress: Record<string, unknown>) => void },
  ): Promise<Record<string, unknown>>;
}

// info requestWithInputs 入参
export interface RequestWithInputsInput {
  requester: McpMrtrRequester;
  method: string;
  baseParams: Record<string, unknown>;
  options?: { signal?: AbortSignal; onProgress?: (progress: Record<string, unknown>) => void };
  resolveInput?: McpInputResolver;
  serverName: string;
  serverId: string;
}

// info 发起请求并在 input_required 时逐条补答重试
export async function requestWithInputs(input: RequestWithInputsInput): Promise<Record<string, unknown>> {
  // info 只有存在 elicit handler 时才声明 elicitation 能力
  const advertise = Boolean(input.resolveInput?.elicit);
  let requestState: string | undefined;
  let responses: Record<string, unknown> = {};
  for (let round = 0; ; round += 1) {
    if (round >= MCP_MAX_INPUT_ROUNDS) throw new McpInputRoundLimitError(MCP_MAX_INPUT_ROUNDS);
    const attemptParams =
      round === 0
        ? input.baseParams
        : buildInputRetryParams(input.baseParams, requestState, responses);
    const params = advertise
      ? withRequestMeta(attemptParams, MCP_ELICITING_CLIENT_CAPABILITIES)
      : attemptParams;
    const result = await input.requester.request(input.method, params, input.options);
    if (!isInputRequiredResult(result)) return result;
    requestState = requestStateOf(result);
    const entries = parseInputRequests(result.inputRequests);
    if (entries.length === 0) {
      if (requestState === undefined) throw new McpMalformedInputRequiredError();
      responses = {};
      continue;
    }
    const next: Record<string, unknown> = {};
    for (const entry of entries) {
      next[entry.key] = await answerInputRequest({
        entry,
        resolver: input.resolveInput,
        serverName: input.serverName,
        serverId: input.serverId,
        ...(input.options?.signal ? { signal: input.options.signal } : {}),
      });
    }
    responses = next;
  }
}
