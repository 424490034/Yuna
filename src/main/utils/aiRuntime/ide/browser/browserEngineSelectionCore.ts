// info 浏览器引擎选择与回退核心：只在显式开启回退时切换，绝不静默换引擎

import type {
  BrowserEngineCapabilitySnapshot,
  BrowserEngineKind,
  BrowserEngineProbeFailure,
} from './browserEngineCapabilityCore';

/** 默认回退顺序：优先本地 Chromium，再 Edge、relay、WebKit */
export const DEFAULT_BROWSER_ENGINE_FALLBACK_ORDER: readonly BrowserEngineKind[] =
  ['chromium', 'edge', 'relay', 'webkit'];

/** 选择原因 */
export type BrowserEngineSelectionReason =
  | 'requested-available'
  | 'requested-unavailable'
  | 'fallback-selected'
  | 'no-engine-available';

/** 回退候选（含可用性与失败原因） */
export interface BrowserEngineFallbackCandidate {
  /** 候选引擎 */
  engine: BrowserEngineKind;
  /** 是否可用 */
  available: boolean;
  /** 不可用原因分类 */
  failure?: BrowserEngineProbeFailure;
  /** 可诊断细节 */
  detail?: string;
}

/** 引擎选择结果 */
export interface BrowserEngineSelection {
  /** 调用方请求的引擎 */
  requested: BrowserEngineKind;
  /** 最终选中的引擎（无法选择时为 null） */
  selected: BrowserEngineKind | null;
  /** 是否发生了引擎切换 */
  switched: boolean;
  /** 调用方是否允许回退 */
  allowFallback: boolean;
  /** 选择原因 */
  reason: BrowserEngineSelectionReason;
  /** 回退候选链（未开启回退时为空） */
  fallbackChain: BrowserEngineFallbackCandidate[];
  /** 用户可见说明 */
  explanation: string;
}

/** 选择输入 */
export interface BrowserEngineSelectionInput {
  /** 调用方请求的引擎 */
  requested: BrowserEngineKind;
  /** 能力探测快照 */
  capabilities: BrowserEngineCapabilitySnapshot;
  /** 是否允许显式回退（默认 false） */
  allowFallback?: boolean;
  /** 自定义回退顺序（默认使用内置顺序） */
  fallbackOrder?: readonly BrowserEngineKind[];
}

/** 构造回退候选链（过滤请求引擎并去重） */
function buildFallbackChain(
  requested: BrowserEngineKind,
  capabilities: BrowserEngineCapabilitySnapshot,
  order: readonly BrowserEngineKind[],
): BrowserEngineFallbackCandidate[] {
  const seen = new Set<BrowserEngineKind>();
  const chain: BrowserEngineFallbackCandidate[] = [];
  for (const engine of order) {
    if (engine === requested || seen.has(engine)) {
      continue;
    }
    seen.add(engine);
    const capability = capabilities.byEngine[engine];
    chain.push({
      engine,
      available: capability.available,
      ...(capability.failure ? { failure: capability.failure } : {}),
      ...(capability.detail ? { detail: capability.detail } : {}),
    });
  }
  return chain;
}

/** 把不可用原因拼成可诊断文本 */
function describeFailure(
  failure?: BrowserEngineProbeFailure,
  detail?: string,
): string {
  const base = failure ?? 'unavailable';
  return detail ? `${base}: ${detail}` : base;
}

/** 按请求与能力快照选择引擎，并给出用户可见说明 */
export function selectBrowserEngine(
  input: BrowserEngineSelectionInput,
): BrowserEngineSelection {
  const allowFallback = input.allowFallback === true;
  const requestedCapability = input.capabilities.byEngine[input.requested];

  if (requestedCapability.available) {
    return {
      requested: input.requested,
      selected: input.requested,
      switched: false,
      allowFallback,
      reason: 'requested-available',
      fallbackChain: [],
      explanation: `requested engine ${input.requested} is available.`,
    };
  }

  const requestedIssue = describeFailure(
    requestedCapability.failure,
    requestedCapability.detail,
  );
  if (!allowFallback) {
    return {
      requested: input.requested,
      selected: null,
      switched: false,
      allowFallback,
      reason: 'requested-unavailable',
      fallbackChain: [],
      explanation: `requested engine ${input.requested} is unavailable (${requestedIssue}); fallback is disabled, so no engine was selected.`,
    };
  }

  const fallbackChain = buildFallbackChain(
    input.requested,
    input.capabilities,
    input.fallbackOrder ?? DEFAULT_BROWSER_ENGINE_FALLBACK_ORDER,
  );
  const candidate = fallbackChain.find((item) => item.available);
  if (!candidate) {
    return {
      requested: input.requested,
      selected: null,
      switched: false,
      allowFallback,
      reason: 'no-engine-available',
      fallbackChain,
      explanation: `requested engine ${input.requested} is unavailable (${requestedIssue}); no fallback engine is available.`,
    };
  }

  return {
    requested: input.requested,
    selected: candidate.engine,
    switched: true,
    allowFallback,
    reason: 'fallback-selected',
    fallbackChain,
    explanation: `requested engine ${input.requested} is unavailable (${requestedIssue}); explicit fallback to ${candidate.engine}.`,
  };
}
