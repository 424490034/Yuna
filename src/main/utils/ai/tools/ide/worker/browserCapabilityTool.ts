// info 统一浏览器能力处理器：外置 → 内置 → CUA 的有界降级路由
// info 仅能力不可用才降级；页面与登录等业务错误原样返回
// info 能力包仅随 worker 打包链路分发，主进程依赖树不含该包（故走懒加载 + 可注入工厂）

import type { IdeBrowserPrelude } from '@oh-my-pi/pi-coding-agent/tools/browser';
import type { BrowserInvocationPreferences } from '../../../../../../shared/ide/capabilitySettings';

import { BROWSER_CAPABILITY_DESCRIPTION, BROWSER_CAPABILITY_PARAMETERS } from '../capabilityToolCatalog';
import {
  toCapabilityToolResult,
  type CapabilityHostBridge,
  type CapabilityToolResult,
  type CapabilityToolHandler,
  type CapabilityToolSession,
} from './capabilityToolTypes';
import { ensureYunaBrowserRelay, probeYunaBrowserRelay } from './browserRelayHost';
import { probeRelayTargets } from './browserRelayTargetProbe';
import { reapOrphanBrowsers } from './orphanBrowserReaper';
import { settleWithin } from './settleWithin';
import { appendIdeCdpHint } from './ideCdpEndpoint';
import { normalizeCapabilityChainArgs } from './capabilityChainArgs';
import {
  routeBrowserCapability,
  type BrowserCapabilityAdapter,
  type BrowserCapabilityAdapterResult,
  type RouteBrowserCapabilityResult,
} from './browserCapabilityRouter';

export { BROWSER_CAPABILITY_DESCRIPTION, BROWSER_CAPABILITY_PARAMETERS };

/** 外置浏览器能力工厂（可注入替身便于单测；默认懒加载上游实现） */
export type BrowserPreludeFactory = (
  session: CapabilityToolSession,
) => Promise<IdeBrowserPrelude> | IdeBrowserPrelude;

/** 默认工厂：懒加载上游外置浏览器能力 */
const defaultBrowserPreludeFactory: BrowserPreludeFactory = async (session) => {
  const upstream = await import('@oh-my-pi/pi-coding-agent/tools/browser');
  return upstream.createBrowserPrelude(session);
};

/** 统一浏览器能力选项 */
export interface BrowserCapabilityToolOptions {
  /** 强制跳过外置与 CUA，直接走内置浏览器 */
  forceBuiltinBrowser?: boolean;
}

/** 标签回收超时（毫秒）：会话释放路径的有界收口，避免标签 worker 卡住时挂起 */
const TAB_RELEASE_TIMEOUT_MS = 5_000;

/** 外置浏览器不可用文案 */
const EXTERNAL_UNAVAILABLE_REASON = '外部浏览器不可用';

/** 内置浏览器不可用文案 */
const BUILTIN_UNAVAILABLE_REASON = '内置浏览器不可用';

/** CUA 不可用文案 */
const CUA_UNAVAILABLE_REASON = 'CUA 不可用';

/** 安全读取普通对象参数 */
function toRecord(value: unknown): Record<string, unknown> | undefined {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return undefined;
}

/** 需要按登录态策略分流的完整协议动作 */
const BROWSER_ROUTE_ACTIONS = new Set(['open', 'targets']);

/** 旧固定 relay 端点（动态端口不可用时的回退端口；与 capabilitySession 历史注入一致） */
const LEGACY_RELAY_ENDPOINT = 'http://127.0.0.1:9224';

/** 仅简化协议动作：由内置浏览器 / 电脑控制处理，外置完整协议不处理 */
const SIMPLIFIED_ONLY_BROWSER_ACTIONS = new Set(['status', 'snapshot', 'act', 'screenshot']);

/** 内置浏览器与电脑控制支持的简化动作 */
const HOST_BROWSER_ACTIONS = new Set(['status', 'open', 'snapshot', 'act', 'screenshot', 'close']);

/** 读取模型显式传入的 app（仅字符串形态有效，去掉首尾空白后返回） */
function readBrowserApp(params: Record<string, unknown>): string | undefined {
  const app = params.app;
  if (typeof app !== 'string') {
    return undefined;
  }
  const trimmed = app.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 判定 app 是否指向 relay（关键字、探活命中的端点或旧固定端点） */
function isRelayBrowserApp(app: string, relayEndpointUrl: string | undefined): boolean {
  const normalized = app.replace(/\/+$/, '');
  if (normalized === 'relay' || normalized === LEGACY_RELAY_ENDPOINT) {
    return true;
  }
  return !!relayEndpointUrl && normalized === relayEndpointUrl.replace(/\/+$/, '');
}

/** open 的 insecure 是否会命中 relay（relay 未转发 CDP Security 域，无法忽略证书） */
function openInsecureHitsRelay(
  params: Record<string, unknown>,
  explicit: string | undefined,
  mode: 'auto' | 'dedicated',
  relayConnected: boolean,
  relayEndpointUrl: string | undefined,
): boolean {
  if (params.insecure !== true) {
    return false;
  }
  if (mode === 'dedicated') {
    // info dedicated 连显式 relay 都会改写为 auto（走自有浏览器），insecure 可用
    return false;
  }
  if (explicit !== undefined) {
    return relayConnected && isRelayBrowserApp(explicit, relayEndpointUrl);
  }
  return relayConnected;
}

/**
 * 按登录态策略补全本次完整协议动作的 app（显式 app 优先；dedicated 不使用 relay；auto 连接 relay 时保留默认）
 */
function applyBrowserMode(
  params: unknown,
  mode: 'auto' | 'dedicated',
  relayConnected: boolean,
  relayEndpointUrl: string | undefined,
): unknown {
  const record = toRecord(params);
  if (!record) {
    return params;
  }
  const action = record.action;
  if (typeof action !== 'string' || !BROWSER_ROUTE_ACTIONS.has(action)) {
    return params;
  }
  const explicit = readBrowserApp(record);
  const withExplicit = explicit === record.app ? params : { ...record, app: explicit };
  if (mode === 'dedicated') {
    if (explicit !== undefined && !isRelayBrowserApp(explicit, relayEndpointUrl)) {
      return withExplicit;
    }
    return { ...record, app: 'auto' };
  }
  if (explicit !== undefined) {
    return withExplicit;
  }
  if (relayConnected) {
    return params;
  }
  return { ...record, app: 'auto' };
}

/** 一等捕获动作：console/errors 直接读页面的环形捕获缓冲 */
type BrowserCaptureAction = 'console' | 'errors';

/** 判定是否为一等捕获动作 */
function isCaptureAction(action: string): action is BrowserCaptureAction {
  return action === 'console' || action === 'errors';
}

/** 构建捕获选项：仅保留显式传入的字段，避免把 undefined 透传给上游 */
function buildCaptureOptions(params: Record<string, unknown>): Record<string, unknown> | null {
  const options: Record<string, unknown> = {};
  if (typeof params.level === 'string') {
    options.level = params.level;
  }
  if (typeof params.since === 'number') {
    options.since = params.since;
  }
  if (typeof params.limit === 'number') {
    options.limit = params.limit;
  }
  if (typeof params.clear === 'boolean') {
    options.clear = params.clear;
  }
  return Object.keys(options).length > 0 ? options : null;
}

/** 把 console/errors 一等动作翻译为上游 call 链（上游动作集合不直接暴露二者） */
function toCaptureCallParams(
  params: Record<string, unknown>,
  action: BrowserCaptureAction,
): Record<string, unknown> {
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (key === 'level' || key === 'since' || key === 'limit' || key === 'clear' || key === 'action') {
      continue;
    }
    rest[key] = value;
  }
  const options = buildCaptureOptions(params);
  return {
    ...rest,
    action: 'call',
    chain: [{ method: action, args: options ? [options] : [] }],
  };
}

/** 构造能力不可用结果 */
function unavailableForTarget(target: 'builtin' | 'cua'): BrowserCapabilityAdapterResult {
  return {
    kind: 'unavailable',
    reason: target === 'builtin' ? BUILTIN_UNAVAILABLE_REASON : CUA_UNAVAILABLE_REASON,
  };
}

/** 分类宿主桥返回值：outcome 字段为主进程可信分类信号 */
function classifyHostResult(value: unknown, target: 'builtin' | 'cua'): BrowserCapabilityAdapterResult {
  const record = toRecord(value);
  const outcome = record?.outcome;
  if (outcome === 'unavailable') {
    return unavailableForTarget(target);
  }
  // info 主进程未标注 outcome 时以 isError 兜底：错误即业务错误，不降级
  if (outcome === 'business-error' || record?.isError === true) {
    return { kind: 'business-error', error: value };
  }
  return { kind: 'success', value };
}

/** 主机桥执行一次浏览器动作并保留错误分类；桥缺失即目标能力未启用 */
async function invokeHostBridge(
  bridge: CapabilityHostBridge | undefined,
  target: 'builtin' | 'cua',
  request: unknown,
): Promise<BrowserCapabilityAdapterResult> {
  if (!bridge) {
    return unavailableForTarget(target);
  }
  try {
    const value = await bridge.requestHost(target, request);
    return classifyHostResult(value, target);
  } catch (error) {
    return { kind: 'business-error', error };
  }
}

/** 探活 relay 并判断外置能力是否可用；未连接时经恢复钩子二次尝试 */
async function resolveExternalAvailability(
  session: CapabilityToolSession,
  preferences: BrowserInvocationPreferences | undefined,
  options: BrowserCapabilityToolOptions | undefined,
  bridge: CapabilityHostBridge | undefined,
): Promise<string | undefined> {
  /** 校验端点存在可驱动 target：HTTP 200 不代表扩展已连接（无 target 时 snapshot 等动作挂起/返回空） */
  const verifyTargets = async (endpointUrl: string): Promise<string | undefined> => {
    const targets = await probeRelayTargets(endpointUrl);
    if (targets.drivable) {
      // info 上游 Playwright 引擎只认 page 类型 target（tab/iframe 会被其断言拒绝并挂起）：
      // 有 target 但无 page 时不能交给外置引擎，须整体判不可用走内置/CDP 降级
      if (!targets.hasPageTarget) {
        return '外部浏览器 target 均非 page 类型（上游引擎无法采纳），建议改用 CDP 端点接入';
      }
      return undefined;
    }
    return `外部浏览器已连接但无可用页面 target（${targets.reason ?? 'unknown'}）`;
  };
  try {
    await ensureYunaBrowserRelay();
    const snapshot = await probeYunaBrowserRelay();
    if (snapshot.connected) {
      if (snapshot.endpointUrl) {
        session.setRelayEndpointUrl?.(snapshot.endpointUrl);
        // info 探活 200 但无可用 target（扩展断开/无页面）视为不可用，走降级而非返回不稳定结果
        const targetFailure = await verifyTargets(snapshot.endpointUrl);
        if (targetFailure) {
          return targetFailure;
        }
      }
      return undefined;
    }
  } catch {
    // info 探活异常按不可用处理，进入恢复钩子
  }
  try {
    await bridge?.requestHost('restore', preferences ?? {
      relayBrowser: 'auto',
      useDedicatedProfile: false,
    });
  } catch {
    // info 恢复失败不阻断降级链
  }
  try {
    const snapshot = await probeYunaBrowserRelay();
    if (snapshot.connected && snapshot.endpointUrl) {
      session.setRelayEndpointUrl?.(snapshot.endpointUrl);
      const targetFailure = await verifyTargets(snapshot.endpointUrl);
      if (targetFailure) {
        return targetFailure;
      }
      return undefined;
    }
  } catch {
    // info 恢复后探活异常按不可用处理
  }
  return EXTERNAL_UNAVAILABLE_REASON;
}

/** 路由结果转最终能力结果 */
function toCapabilityResult(routeResult: RouteBrowserCapabilityResult): CapabilityToolResult {
  if (routeResult.kind === 'success') {
    const translated = toCapabilityToolResult(routeResult.value);
    const sourceDetails = toRecord(translated.details);
    return {
      ...translated,
      outcome: 'success',
      details: { source: routeResult.source, ...sourceDetails },
    };
  }
  if (routeResult.kind === 'business-error') {
    const translated = toCapabilityToolResult(routeResult.error);
    return {
      ...translated,
      isError: true,
      outcome: 'business-error',
      details: { source: routeResult.source },
    };
  }
  const reasonLines = Object.entries(routeResult.reasons)
    .map(([source, reason]) => `${source}: ${reason}`)
    .join('; ');
  return {
    content: [{ type: 'text', text: `浏览器能力不可用。${reasonLines}` }],
    isError: true,
    outcome: 'unavailable',
    details: { source: 'route', reasons: routeResult.reasons },
  };
}

/** 创建统一浏览器能力处理器 */
export function createBrowserCapabilityTool(
  session: CapabilityToolSession,
  factory: BrowserPreludeFactory = defaultBrowserPreludeFactory,
  options?: BrowserCapabilityToolOptions,
): CapabilityToolHandler {
  // info 本会话打开的标签名（会话释放时逐个回收；不用 all 以免影响其他会话的标签）
  const openedTabs = new Set<string>();
  // info 上游能力句柄懒加载并缓存（能力包按需载入，避免无谓的依赖加载）
  let preludePromise: Promise<IdeBrowserPrelude> | null = null;
  // info 孤儿回收标记（首次调用浏览器能力时回收 owner 已死的受管 Chromium）
  let orphanReaped = false;
  // info 当前调用的浏览器偏好与中止信号（路由前赋值，适配器闭包读取）
  let lastPreferences: BrowserInvocationPreferences | undefined;
  // info 当前调用的中止信号（外置上游透传；内置与 CUA 由主进程帧层处理）
  let lastSignal: AbortSignal | undefined;
  // info 当前调用的主机桥（缺省即内置与 CUA 未启用）
  let lastBridge: CapabilityHostBridge | undefined;

  /** 取上游能力句柄（首次调用时创建） */
  const ensurePrelude = async (): Promise<IdeBrowserPrelude> => {
    if (!orphanReaped) {
      orphanReaped = true;
      // info 孤儿回收不阻塞首次浏览器动作（进程枚举有系统开销，后台执行即可）
      void reapOrphanBrowsers().catch(() => 0);
    }
    preludePromise ??= Promise.resolve(factory(session));
    return preludePromise;
  };

  /** 创建外置适配器：上游 isError 即业务错误，探活未连接即能力不可用 */
  const createExternalAdapter = (): BrowserCapabilityAdapter => {
    return async (request) => {
      const record = toRecord(request);
      const action = typeof record?.action === 'string' ? record.action : '';
      const simplifiedOnly = SIMPLIFIED_ONLY_BROWSER_ACTIONS.has(action);
      const explicitApp = record ? readBrowserApp(record) : undefined;
      // info 简化动作沿用当前探活/恢复链，之后交给内置或 CUA；
      // 完整 open/targets 仅在未显式指定 app 时探活 relay 作为恢复/策略提示，探活失败仍交由上游自动选择浏览器
      const shouldProbeRelay = simplifiedOnly || (BROWSER_ROUTE_ACTIONS.has(action) && explicitApp === undefined);
      if (shouldProbeRelay) {
        const unavailableReason = await resolveExternalAvailability(
          session,
          lastPreferences,
          options,
          lastBridge,
        );
        if (simplifiedOnly && unavailableReason) {
          return { kind: 'unavailable', reason: unavailableReason };
        }
      }
      if (simplifiedOnly) {
        return {
          kind: 'unavailable',
          reason: '外部浏览器仅支持完整协议动作，简化动作交由内置浏览器或电脑控制',
        };
      }
      const mode = session.getExternalBrowserMode?.() ?? 'auto';
      let relayConnected = false;
      let relayEndpointUrl: string | undefined;
      if (mode === 'auto' && BROWSER_ROUTE_ACTIONS.has(action)) {
        try {
          await ensureYunaBrowserRelay();
          const snapshot = await probeYunaBrowserRelay();
          relayConnected = snapshot.connected;
          relayEndpointUrl = snapshot.endpointUrl;
          if (relayEndpointUrl) {
            session.setRelayEndpointUrl?.(relayEndpointUrl);
          }
        } catch {
          relayConnected = false;
          relayEndpointUrl = undefined;
        }
      }
      if (
        record &&
        action === 'open' &&
        openInsecureHitsRelay(record, readBrowserApp(record), mode, relayConnected, relayEndpointUrl)
      ) {
        return {
          kind: 'business-error',
          error: {
            content: [
              {
                type: 'text',
                text: 'insecure is not supported through the relay: the relay does not forward the CDP Security domain (Security.setIgnoreCertificateErrors). Use app: "chromium" when certificates must be ignored.',
              },
            ],
            isError: true,
          },
        };
      }
      const normalizedParams = normalizeCapabilityChainArgs(
        applyBrowserMode(request, mode, relayConnected, relayEndpointUrl),
      );
      const normalizedRecord = toRecord(normalizedParams);
      const upstreamParams =
        normalizedRecord && isCaptureAction(action)
          ? toCaptureCallParams(normalizedRecord, action)
          : normalizedParams;
      try {
        const prelude = await ensurePrelude();
        const raw = await prelude.invoke(upstreamParams, { session, toolCallId: 'browser', signal: lastSignal });
        const translated = toCapabilityToolResult(raw);
        if (translated.isError) {
          return { kind: 'business-error', error: raw };
        }
        return { kind: 'success', value: raw };
      } catch (error) {
        return { kind: 'business-error', error };
      }
    };
  };

  /** 创建主机桥适配器：内置与 CUA 均由主进程执行 */
  const createHostAdapter = (target: 'builtin' | 'cua'): BrowserCapabilityAdapter => {
    return async (request) => {
      const action = toRecord(request)?.action;
      if (typeof action !== 'string' || !HOST_BROWSER_ACTIONS.has(action)) {
        const label = typeof action === 'string' && action ? action : '(missing)';
        return {
          kind: 'unavailable',
          reason:
            target === 'builtin'
              ? `内置浏览器不支持动作 ${label}`
              : `CUA 不支持动作 ${label}`,
        };
      }
      return invokeHostBridge(lastBridge, target, request);
    };
  };

  return {
    name: 'browser',
    description: appendIdeCdpHint(BROWSER_CAPABILITY_DESCRIPTION),
    parameters: BROWSER_CAPABILITY_PARAMETERS,
    invoke: async (params, signal, preferences, bridge): Promise<CapabilityToolResult> => {
      lastPreferences = preferences;
      lastSignal = signal;
      lastBridge = bridge;
      const forceBuiltin = options?.forceBuiltinBrowser === true;
      const externalAdapter: BrowserCapabilityAdapter = forceBuiltin
        ? async () => ({ kind: 'unavailable', reason: EXTERNAL_UNAVAILABLE_REASON })
        : createExternalAdapter();
      const cuaAdapter: BrowserCapabilityAdapter = forceBuiltin
        ? async () => ({ kind: 'unavailable', reason: CUA_UNAVAILABLE_REASON })
        : createHostAdapter('cua');
      const routeResult = await routeBrowserCapability({
        request: params,
        external: externalAdapter,
        builtin: createHostAdapter('builtin'),
        cua: cuaAdapter,
      });
      if (routeResult.kind === 'success' && routeResult.source === 'external') {
        const action = toRecord(params)?.action;
        if (action === 'open') {
          const name = toRecord(params)?.name;
          openedTabs.add(typeof name === 'string' && name.length > 0 ? name : 'main');
        }
      }
      return toCapabilityResult(routeResult);
    },
    close: async () => {
      if (!preludePromise) {
        openedTabs.clear();
        return;
      }
      let prelude: IdeBrowserPrelude;
      try {
        prelude = await preludePromise;
      } catch {
        openedTabs.clear();
        return;
      }
      for (const name of openedTabs) {
        await settleWithin(
          prelude.invoke({ action: 'close', name }, { session, toolCallId: 'browser' }),
          TAB_RELEASE_TIMEOUT_MS,
        ).catch(() => undefined);
      }
      openedTabs.clear();
    },
  };
}
