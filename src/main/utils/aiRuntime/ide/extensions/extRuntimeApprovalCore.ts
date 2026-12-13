/**
 * extRuntimeApprovalCore —— 扩展运行时新 API 的声明面与审批门禁。
 *
 * 职责
 *   1. 从扩展清单读取 `extensionRuntime.capabilities` 声明；
 *   2. 复用既有 proposed API 语义（策略 + 授予列表）判定某项能力是否放行；
 *   3. 纯函数实现，供主进程 RPC 与调度侧共同引用，避免各处自建判定。
 */

/** 扩展运行时能力名 */
export type ExtRuntimeCapability = 'startAsyncJob' | 'startAgent' | 'contextBreakdown';

/** 全部能力名（声明面按此白名单清洗） */
export const EXT_RUNTIME_CAPABILITIES: readonly ExtRuntimeCapability[] = [
  'startAsyncJob',
  'startAgent',
  'contextBreakdown',
];

/** 清单中的能力声明 */
export interface ExtRuntimeDeclaration {
  /** 已声明的能力（仅白名单内） */
  capabilities: ExtRuntimeCapability[];
}

/** 审批拒绝原因 */
export type ExtRuntimeDenyReason =
  | 'policy-off'
  | 'not-declared'
  | 'not-granted'
  | 'unknown-capability'
  | 'scope-required';

/** 审批结论 */
export interface ExtRuntimeGrant {
  /** 是否放行 */
  granted: boolean;
  /** 拒绝原因（放行时不返回） */
  reason?: ExtRuntimeDenyReason;
  /** 对应的 proposed API 名 */
  proposal?: string;
}

/** proposed API 策略：off=全部拒绝；all=按声明与授予放行 */
export type ExtRuntimeApprovalPolicy = 'off' | 'all';

/** 判断字符串是否为受支持能力 */
export function isExtRuntimeCapability(value: unknown): value is ExtRuntimeCapability {
  return (
    typeof value === 'string' &&
    (EXT_RUNTIME_CAPABILITIES as readonly string[]).includes(value)
  );
}

/** 通用对象判定（排除 null 与数组） */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 能力名映射的 proposed API 名，复用既有授予列表 */
export function extRuntimeCapabilityProposal(capability: ExtRuntimeCapability): string {
  return `yuna.extensionRuntime.${capability}`;
}

/**
 * 从原始扩展清单读取运行时能力声明。
 * 缺失或格式不合法时返回空声明，绝不抛错（坏清单不阻断其余能力）。
 */
export function readExtensionRuntimeDeclaration(raw: unknown): ExtRuntimeDeclaration {
  if (!isRecord(raw)) {
    return { capabilities: [] };
  }
  const runtime = raw.extensionRuntime;
  if (!isRecord(runtime) || !Array.isArray(runtime.capabilities)) {
    return { capabilities: [] };
  }
  const capabilities: ExtRuntimeCapability[] = [];
  for (const item of runtime.capabilities) {
    if (isExtRuntimeCapability(item) && !capabilities.includes(item)) {
      capabilities.push(item);
    }
  }
  return { capabilities };
}

/**
 * 判定扩展某项运行时能力是否放行。
 *
 * 三重约束（与既有 proposed API 一致）：策略为 all、清单已声明、授予列表包含对应提案。
 */
export function resolveExtensionRuntimeGrant(input: {
  /** 扩展 id（publisher.name） */
  extensionId: string;
  /** 待判定的能力 */
  capability: ExtRuntimeCapability;
  /** 清单声明 */
  declaration: ExtRuntimeDeclaration;
  /** 既有 proposed API 授予列表（扩展 id -> 提案名列表） */
  grants: Readonly<Record<string, string[]>>;
  /** 审批策略 */
  policy: ExtRuntimeApprovalPolicy;
}): ExtRuntimeGrant {
  if (!isExtRuntimeCapability(input.capability)) {
    return { granted: false, reason: 'unknown-capability' };
  }
  const proposal = extRuntimeCapabilityProposal(input.capability);
  if (input.policy !== 'all') {
    return { granted: false, reason: 'policy-off', proposal };
  }
  if (!input.declaration.capabilities.includes(input.capability)) {
    return { granted: false, reason: 'not-declared', proposal };
  }
  const granted = input.grants[input.extensionId] ?? [];
  if (!granted.includes(proposal)) {
    return { granted: false, reason: 'not-granted', proposal };
  }
  return { granted: true, proposal };
}
