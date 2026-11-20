/**
 * 七期运行时门禁调度 — 在统一调度前按能力设置拦截受控动作。
 */

import { dispatchPhase7Runtime } from './core';
import { PHASE7_DOMAIN_HANDLERS } from './handlers';
import { evaluatePhase7FeatureGate, isPhase7GateDomain } from './phase7FeatureGateCore';
import type { Phase7RuntimeRequest, Phase7RuntimeResponse } from './types';

/** 门禁调度可选项 */
export interface Phase7GatedDispatchOptions {
  /** 显式注入的能力设置；缺省时读取既有能力设置 */
  settings?: unknown;
}

/** 经门禁调度七期运行时请求：受控动作在未启用时返回 disabled */
export async function dispatchPhase7RuntimeWithGate(
  input: Phase7RuntimeRequest,
  options?: Phase7GatedDispatchOptions,
): Promise<Phase7RuntimeResponse> {
  /** 规范化后的域标识 */
  const domain = typeof input?.domain === 'string' ? input.domain.trim() : '';
  /** 规范化后的动作标识 */
  const action = typeof input?.action === 'string' ? input.action.trim() : '';
  if (!domain || !action || !isPhase7GateDomain(domain)) {
    return dispatchPhase7Runtime(input);
  }
  if (!PHASE7_DOMAIN_HANDLERS[domain].actions[action]) {
    return dispatchPhase7Runtime(input);
  }
  /** 门禁判定结果 */
  const decision = evaluatePhase7FeatureGate({
    domain,
    action,
    settings: options?.settings,
  });
  if (!decision.allowed) {
    return {
      ok: false,
      code: decision.code ?? 'denied',
      error: decision.error ?? `phase7 action denied: ${domain}.${action}`,
    };
  }
  return dispatchPhase7Runtime(input);
}
