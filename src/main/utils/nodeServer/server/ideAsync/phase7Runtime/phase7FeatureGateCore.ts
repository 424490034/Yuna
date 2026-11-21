/**
 * 七期能力门禁核心 — 解析能力设置并判定域动作放行或拒绝。
 */

import type { Phase7CapabilitySettings } from '../../../../../../shared/ide/capabilityPhase7Settings';
import { normalizePhase7CapabilitySettings } from '../../../../../../shared/ide/capabilityPhase7Normalize';
import { readCapabilitySettings } from '../../../../aiRuntime/ide/settings/capabilitySettingsCore';
import { PHASE7_DOMAIN_HANDLERS } from './handlers';
import { PHASE7_RUNTIME_DOMAINS, type Phase7RuntimeDomain } from './types';

/** 门禁判定失败码 */
export type Phase7FeatureGateCode = 'disabled' | 'denied';

/** 门禁判定结果 */
export interface Phase7FeatureGateDecision {
  /** 是否放行 */
  allowed: boolean;
  /** 拒绝时的稳定失败码 */
  code?: Phase7FeatureGateCode;
  /** 拒绝时的可读说明 */
  error?: string;
}

/** 只读动作集合：始终可用 */
const PHASE7_READ_ONLY_ACTIONS: readonly string[] = ['status', 'health'];

/** 各域需要匹配能力开关的动作表 */
const PHASE7_GATED_ACTIONS: Record<Phase7RuntimeDomain, readonly string[]> = {
  eval: ['run'],
  webkit: ['install', 'update', 'rollback'],
  proTools: ['submit'],
  downloads: ['start'],
  launch: ['start'],
  ovnfs: ['prepare', 'write'],
  predict: ['start', 'complete', 'feedback', 'sync'],
  tiny: ['download'],
  spotlight: ['query'],
  // 反汇编可用性由 disassembler.backend 与安装探测决定，域内自行降级
  disasm: [],
};

/** 判断字符串是否为已注册的七期域 */
export function isPhase7GateDomain(value: string): value is Phase7RuntimeDomain {
  return (PHASE7_RUNTIME_DOMAINS as readonly string[]).includes(value);
}

/** 归一注入的能力设置：非法输入回落安全默认 */
export function resolvePhase7GateSettings(raw?: unknown): Phase7CapabilitySettings {
  return normalizePhase7CapabilitySettings(raw);
}

/** 从既有能力设置读取器加载七期设置：读取失败回落安全默认 */
export function readPhase7GateSettings(): Phase7CapabilitySettings {
  try {
    return resolvePhase7GateSettings(readCapabilitySettings().phase7);
  } catch {
    return resolvePhase7GateSettings(undefined);
  }
}

/** 解析单个域对应的功能开关状态 */
function isDomainFeatureEnabled(
  domain: Phase7RuntimeDomain,
  settings: Phase7CapabilitySettings,
): boolean {
  switch (domain) {
    case 'eval':
      return settings.eval.enabled;
    case 'webkit':
      return settings.webkit.installPolicy === 'on-demand';
    case 'proTools':
      return settings.proTools.enabled;
    case 'downloads':
      return true;
    case 'launch':
      return true;
    case 'ovnfs':
      return settings.ovnfs.enabled;
    case 'predict':
      return settings.predict.enabled;
    case 'tiny':
      return settings.tiny.networkEnabled;
    case 'spotlight':
      return settings.spotlight.enabled;
    case 'disasm':
      return true;
    default:
      return false;
  }
}

/** 判定域动作是否被七期能力设置放行 */
export function evaluatePhase7FeatureGate(input: {
  /** 待判定域标识 */
  domain: unknown;
  /** 待判定动作标识 */
  action: unknown;
  /** 显式注入的设置；缺省时读取既有能力设置 */
  settings?: unknown;
}): Phase7FeatureGateDecision {
  /** 规范化后的域标识 */
  const domain = typeof input.domain === 'string' ? input.domain.trim() : '';
  /** 规范化后的动作标识 */
  const action = typeof input.action === 'string' ? input.action.trim() : '';
  if (!domain || !action) {
    return { allowed: false, code: 'denied', error: 'domain and action are required' };
  }
  if (!isPhase7GateDomain(domain)) {
    return { allowed: false, code: 'denied', error: `unknown domain: ${domain}` };
  }
  /** 域动作定义 */
  const definition = PHASE7_DOMAIN_HANDLERS[domain];
  if (!definition.actions[action]) {
    return { allowed: false, code: 'denied', error: `unknown action: ${domain}.${action}` };
  }
  if (PHASE7_READ_ONLY_ACTIONS.includes(action)) {
    return { allowed: true };
  }
  if (!PHASE7_GATED_ACTIONS[domain].includes(action)) {
    return { allowed: true };
  }
  /** 生效的七期能力设置 */
  const settings =
    input.settings === undefined
      ? readPhase7GateSettings()
      : resolvePhase7GateSettings(input.settings);
  if (isDomainFeatureEnabled(domain, settings)) {
    return { allowed: true };
  }
  return {
    allowed: false,
    code: 'disabled',
    error: `${domain}.${action} is disabled by phase7 settings`,
  };
}
