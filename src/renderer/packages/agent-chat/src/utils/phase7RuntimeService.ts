/**
 * 七期运行时面板客户端：RPC 描述、可辨识结果映射与按域助手。
 */

import { NodeIPCServerUrl } from '../vendor/renderer/packages/ide/src/consts/request';
import { request } from '../vendor/renderer/packages/ide/src/utils/request';
import type {
  Phase7RuntimeDomain,
  Phase7RuntimeErrorCode,
  Phase7RuntimeFailure,
  Phase7RuntimeRequest,
  Phase7RuntimeResponse,
} from '../vendor/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';

export type {
  Phase7RuntimeDomain,
  Phase7RuntimeErrorCode,
  Phase7RuntimeRequest,
  Phase7RuntimeResponse,
} from '../vendor/main/utils/nodeServer/server/ideAsync/phase7Runtime/types';

/** 渲染端可观测失败码（含传输与响应形态异常） */
export type Phase7RuntimeClientErrorCode =
  | Phase7RuntimeErrorCode
  | 'transport-error'
  | 'invalid-response';

/** 渲染端请求入参 */
export interface Phase7RuntimeRequestInput {
  /** 域标识 */
  domain: Phase7RuntimeDomain;
  /** 动作标识 */
  action: string;
  /** 动作负载 */
  payload?: Record<string, unknown>;
}

/** 渲染端成功结果 */
export interface Phase7RuntimeSuccessResult<T> {
  /** 成功标记 */
  ok: true;
  /** 域动作数据 */
  data: T;
}

/** 渲染端失败结果 */
export interface Phase7RuntimeFailureResult {
  /** 失败标记 */
  ok: false;
  /** 稳定失败码 */
  code: Phase7RuntimeClientErrorCode;
  /** 可读失败说明 */
  error: string;
}

/** 渲染端统一结果（可辨识联合） */
export type Phase7RuntimeResult<T = unknown> =
  | Phase7RuntimeSuccessResult<T>
  | Phase7RuntimeFailureResult;

/** 渲染端请求描述 */
export interface Phase7RuntimeRequestDescriptor {
  /** 统一 RPC 路径 */
  url: NodeIPCServerUrl;
  /** 固定 POST 方法 */
  method: 'post';
  /** 请求体 */
  data: Phase7RuntimeRequest;
}

/** 服务端支持的全部失败码 */
const PHASE7_ERROR_CODES: readonly Phase7RuntimeErrorCode[] = [
  'invalid-request',
  'unknown-domain',
  'unknown-action',
  'invalid-payload',
  'unsafe-input',
  'disabled',
  'denied',
  'domain-error',
];

/** 判断是否为普通对象 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 判断是否为服务端稳定失败码 */
function isErrorCode(value: unknown): value is Phase7RuntimeErrorCode {
  return typeof value === 'string' && PHASE7_ERROR_CODES.includes(value as Phase7RuntimeErrorCode);
}

/** 判断是否为服务端结构化失败 */
function isPhase7RuntimeFailure(value: unknown): value is Phase7RuntimeFailure {
  return (
    isRecord(value) &&
    value.ok === false &&
    isErrorCode(value.code) &&
    typeof value.error === 'string'
  );
}

/** 构造渲染端失败结果 */
function failure(
  code: Phase7RuntimeClientErrorCode,
  error: string,
): Phase7RuntimeFailureResult {
  return { ok: false, code, error };
}

/** 构造请求体（domain/action/payload 原样透传） */
export function createPhase7RuntimeBody(
  input: Phase7RuntimeRequestInput,
): Phase7RuntimeRequest {
  return { domain: input.domain, action: input.action, payload: input.payload };
}

/** 构造统一 RPC 请求描述 */
export function createPhase7RuntimeRequest(
  input: Phase7RuntimeRequestInput,
): Phase7RuntimeRequestDescriptor {
  return {
    url: NodeIPCServerUrl.IdePhase7RuntimeRpc,
    method: 'post',
    data: createPhase7RuntimeBody(input),
  };
}

/** 将服务端响应映射为可辨识结果（畸形响应不抛出） */
export function mapPhase7RuntimeResponse<T = unknown>(
  response: Phase7RuntimeResponse,
): Phase7RuntimeResult<T> {
  if (isRecord(response) && response.ok === true) {
    return { ok: true, data: response.data as T };
  }
  if (isPhase7RuntimeFailure(response)) {
    return { ok: false, code: response.code, error: response.error };
  }
  return failure('invalid-response', 'phase7 runtime response is invalid');
}

/** 将任意异常归一化为可辨识失败结果 */
export function toPhase7RuntimeFailure(error: unknown): Phase7RuntimeFailureResult {
  /** 异常中携带的服务端响应体 */
  const responseData =
    isRecord(error) && isRecord(error.response) ? error.response.data : undefined;
  if (isPhase7RuntimeFailure(responseData)) {
    return failure(responseData.code, responseData.error);
  }
  if (error instanceof Error) {
    return failure('transport-error', error.message || 'phase7 runtime request failed');
  }
  if (typeof error === 'string' && error) {
    return failure('transport-error', error);
  }
  return failure('transport-error', 'phase7 runtime request failed');
}

/** 执行统一 RPC 请求并返回可辨识结果（不抛出传输异常） */
export async function phase7RuntimeRequest<T = unknown>(
  input: Phase7RuntimeRequestInput,
): Promise<Phase7RuntimeResult<T>> {
  try {
    /** 统一路径与 POST 请求 */
    const response = await request<Phase7RuntimeResponse>(
      createPhase7RuntimeRequest(input),
    );
    return mapPhase7RuntimeResponse<T>(response.data);
  } catch (error) {
    return toPhase7RuntimeFailure(error);
  }
}

/** 各域可用动作白名单（与主进程处理器保持一致） */
export const PHASE7_RUNTIME_ACTIONS = {
  eval: ['status', 'health', 'run', 'reset', 'approvals', 'approve', 'deny'],
  webkit: ['status', 'health', 'install', 'update', 'rollback'],
  proTools: ['status', 'health', 'submit', 'cancel'],
  downloads: ['status', 'health', 'start', 'cancel'],
  launch: ['status', 'health', 'list', 'start', 'stop'],
  ovnfs: ['status', 'health', 'prepare', 'release', 'cleanupAll', 'list', 'read', 'write'],
  predict: ['status', 'health', 'start', 'stop', 'complete', 'feedback', 'sync'],
  tiny: ['status', 'health', 'list', 'plan', 'download', 'delete'],
  spotlight: ['status', 'health', 'query'],
  disasm: [
    'status',
    'health',
    'prelude',
    'reset',
    'open',
    'list',
    'get',
    'view',
    'exec',
    'rename',
    'comment',
    'setType',
    'makeFunction',
    'save',
    'close',
    'handle',
    'read',
  ],
} as const satisfies Record<Phase7RuntimeDomain, readonly string[]>;

/** 指定域的合法动作联合类型 */
export type Phase7RuntimeActionFor<D extends Phase7RuntimeDomain> =
  (typeof PHASE7_RUNTIME_ACTIONS)[D][number];

/** 按域请求助手 */
export interface Phase7DomainClient<D extends Phase7RuntimeDomain> {
  /** 域标识 */
  readonly domain: D;
  /** 状态查询 */
  status<T = unknown>(payload?: Record<string, unknown>): Promise<Phase7RuntimeResult<T>>;
  /** 健康检查 */
  health<T = unknown>(payload?: Record<string, unknown>): Promise<Phase7RuntimeResult<T>>;
  /** 指定动作执行 */
  action<A extends Phase7RuntimeActionFor<D>, T = unknown>(
    action: A,
    payload?: Record<string, unknown>,
  ): Promise<Phase7RuntimeResult<T>>;
}

/** 创建按域请求助手 */
export function createPhase7DomainClient<D extends Phase7RuntimeDomain>(
  domain: D,
): Phase7DomainClient<D> {
  return {
    domain,
    status: <T = unknown>(payload?: Record<string, unknown>) =>
      phase7RuntimeRequest<T>({ domain, action: 'status', payload }),
    health: <T = unknown>(payload?: Record<string, unknown>) =>
      phase7RuntimeRequest<T>({ domain, action: 'health', payload }),
    action: <A extends Phase7RuntimeActionFor<D>, T = unknown>(
      action: A,
      payload?: Record<string, unknown>,
    ) => phase7RuntimeRequest<T>({ domain, action, payload }),
  };
}

/** 全部域的预置助手 */
export const phase7RuntimeClients = {
  eval: createPhase7DomainClient('eval'),
  webkit: createPhase7DomainClient('webkit'),
  proTools: createPhase7DomainClient('proTools'),
  downloads: createPhase7DomainClient('downloads'),
  launch: createPhase7DomainClient('launch'),
  ovnfs: createPhase7DomainClient('ovnfs'),
  predict: createPhase7DomainClient('predict'),
  tiny: createPhase7DomainClient('tiny'),
  spotlight: createPhase7DomainClient('spotlight'),
  disasm: createPhase7DomainClient('disasm'),
} satisfies { [D in Phase7RuntimeDomain]: Phase7DomainClient<D> };
