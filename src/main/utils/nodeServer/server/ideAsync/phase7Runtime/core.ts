/**
 * 七期运行时 RPC 调度核心 — 域/动作校验、结构化响应与异常收敛。
 */

import { PHASE7_DOMAIN_HANDLERS } from './handlers';
import { isRecord } from './support';
import {
  PHASE7_RUNTIME_DOMAINS,
  Phase7RuntimeDomainError,
  type Phase7RuntimeDomain,
  type Phase7RuntimeFailure,
  type Phase7RuntimeRequest,
  type Phase7RuntimeResponse,
} from './types';

/** 判断字符串是否已注册域 */
function isPhase7RuntimeDomain(value: string): value is Phase7RuntimeDomain {
  return (PHASE7_RUNTIME_DOMAINS as readonly string[]).includes(value);
}

/** 构造失败响应 */
function failure(code: Phase7RuntimeFailure['code'], error: string): Phase7RuntimeFailure {
  return { ok: false, code, error };
}

/** 把异常映射为结构化失败（域内可预期错误保留失败码） */
export function mapPhase7RuntimeFailure(error: unknown): Phase7RuntimeFailure {
  if (error instanceof Phase7RuntimeDomainError) {
    return failure(error.code, error.message);
  }
  return failure('domain-error', error instanceof Error ? error.message : String(error));
}

/** 调度七期运行时请求 */
export async function dispatchPhase7Runtime(
  input: Phase7RuntimeRequest,
): Promise<Phase7RuntimeResponse> {
  /** 规范化后的域标识 */
  const domain = typeof input?.domain === 'string' ? input.domain.trim() : '';
  /** 规范化后的动作标识 */
  const action = typeof input?.action === 'string' ? input.action.trim() : '';
  if (!domain || !action) {
    return failure('invalid-request', 'domain and action are required');
  }
  if (!isPhase7RuntimeDomain(domain)) {
    return failure('unknown-domain', `unknown domain: ${domain}`);
  }
  /** 原始负载 */
  const rawPayload = input.payload;
  if (rawPayload !== undefined && rawPayload !== null && !isRecord(rawPayload)) {
    return failure('invalid-request', 'payload must be an object');
  }
  /** 校验后的负载 */
  const payload = isRecord(rawPayload) ? rawPayload : {};
  /** 动作处理函数 */
  const handler = PHASE7_DOMAIN_HANDLERS[domain].actions[action];
  if (!handler) {
    return failure('unknown-action', `unknown action: ${domain}.${action}`);
  }
  try {
    /** 域动作结果 */
    const data = await handler({ payload });
    return { ok: true, data };
  } catch (error) {
    return mapPhase7RuntimeFailure(error);
  }
}
