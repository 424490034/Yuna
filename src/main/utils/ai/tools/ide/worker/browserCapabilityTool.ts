// info 外置浏览器能力处理器：驱动独立浏览器实例（可见窗口）
// info 上游浏览器为宿主动作桥（open/close/run/call/tabs），此处只做参数适配与结果转译
// info 能力包仅随 worker 打包链路分发，主进程依赖树不含该包（故走懒加载 + 可注入工厂）

import type { IdeBrowserPrelude } from '@oh-my-pi/pi-coding-agent/tools/browser';

import {
  BROWSER_CAPABILITY_DESCRIPTION,
  BROWSER_CAPABILITY_PARAMETERS,
} from '../capabilityToolCatalog';
import {
  toCapabilityToolResult,
  type CapabilityToolHandler,
  type CapabilityToolSession,
} from './capabilityToolTypes';
import {
  ensureYunaBrowserRelay,
  probeYunaBrowserRelay,
} from './browserRelayHost';
import { reapOrphanBrowsers } from './orphanBrowserReaper';
import { appendIdeCdpHint } from './ideCdpEndpoint';
import { normalizeCapabilityChainArgs } from './capabilityChainArgs';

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

/** 标签回收超时（毫秒）：会话释放路径的有界收口，避免标签 worker 卡住时挂起 */
const TAB_RELEASE_TIMEOUT_MS = 5_000;

/** 一等捕获动作：console/errors 直接读页面的环形捕获缓冲 */
type BrowserCaptureAction = 'console' | 'errors';

/** 判定是否为一等捕获动作 */
function isCaptureAction(action: unknown): action is BrowserCaptureAction {
  return action === 'console' || action === 'errors';
}

/**
 * 构建捕获选项：仅保留显式传入的字段，避免把 undefined 透传给上游。
 * level 只对 console 有效，errors 调用方不会携带该字段。
 */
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

/**
 * 把 console/errors 一等动作翻译为上游 call 链（上游动作集合不直接暴露二者）。
 * 捕获选项作为 method 的唯一参数；其余顶层参数（name/timeout）原样保留。
 */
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

/** 给 Promise 加超时收口（超时以空结果结算） */
async function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), timeoutMs);
    }),
  ]);
}

/** 需要按登录态策略分流的动作（其余动作沿用当前浏览器实例） */
const BROWSER_ROUTE_ACTIONS = new Set(['open', 'targets']);

/** 旧固定 relay 端点（动态端口不可用时的回退端口；与 capabilitySession 历史注入一致） */
const LEGACY_RELAY_ENDPOINT = 'http://127.0.0.1:9224';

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
  if ((params as { insecure?: unknown }).insecure !== true) {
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
 * 按登录态策略补全本次浏览器动作的 app（上游自 18.19 起 app 只接受字符串）：
 * - 其余情况模型显式指定的 app 优先（与上游「显式 app 覆盖一切」的语义一致）；
 * - dedicated：绝不走 relay（显式 relay 关键字/端点同样改写为 "auto"）；
 * - auto：未显式指定时，relay 已连接则交给上游 browser.relay 设置（端点 URL 已由
 *   探活注入 settings，下游无需再猜端口），未连接则用 "auto" 兜底，避免上游
 *   等待或报错导致动作不可用。
 */
function applyBrowserMode(
  params: unknown,
  mode: 'auto' | 'dedicated',
  relayConnected: boolean,
  relayEndpointUrl: string | undefined,
): unknown {
  if (!params || typeof params !== 'object' || Array.isArray(params)) {
    return params;
  }
  const record = params as Record<string, unknown>;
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

/** 创建外置浏览器能力处理器 */
export function createBrowserCapabilityTool(
  session: CapabilityToolSession,
  factory: BrowserPreludeFactory = defaultBrowserPreludeFactory,
): CapabilityToolHandler {
  // info 本会话打开的标签名（会话释放时逐个回收；不用 all 以免影响其他会话的标签）
  const openedTabs = new Set<string>();
  // info 上游能力句柄懒加载并缓存（能力包按需载入，避免无谓的依赖加载）
  let preludePromise: Promise<IdeBrowserPrelude> | null = null;
  // info 孤儿回收标记（首次调用浏览器能力时回收 owner 已死的受管 Chromium）
  let orphanReaped = false;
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
  return {
    name: 'browser',
    description: appendIdeCdpHint(BROWSER_CAPABILITY_DESCRIPTION),
    parameters: BROWSER_CAPABILITY_PARAMETERS,
    invoke: async (params: unknown, signal?: AbortSignal) => {
      const action = (params as { action?: unknown } | null)?.action;
      const mode = session.getExternalBrowserMode?.() ?? 'auto';
      let relayConnected = false;
      let relayEndpointUrl: string | undefined;
      if (
        mode === 'auto' &&
        typeof action === 'string' &&
        BROWSER_ROUTE_ACTIONS.has(action)
      ) {
        try {
          await ensureYunaBrowserRelay();
          // info 探活取完整快照：connected 之外还回传命中端点，动态端口由此接入引擎
          const snapshot = await probeYunaBrowserRelay();
          relayConnected = snapshot.connected;
          relayEndpointUrl = snapshot.endpointUrl;
          // info 命中端点即写入会话设置（browser.relayUrl 运行时层），上游选择浏览器时直接使用
          if (relayEndpointUrl) {
            session.setRelayEndpointUrl?.(relayEndpointUrl);
          }
        } catch {
          // info relay 不可用按未连接处理，落到专用 profile，不阻断浏览器能力
          relayConnected = false;
          relayEndpointUrl = undefined;
        }
      }
      const routeRecord =
        params && typeof params === 'object' && !Array.isArray(params)
          ? (params as Record<string, unknown>)
          : undefined;
      // info open + insecure 命中 relay 时给明确错误：relay 未转发 CDP Security 域，原始报错没有指向性
      if (
        routeRecord &&
        action === 'open' &&
        openInsecureHitsRelay(
          routeRecord,
          readBrowserApp(routeRecord),
          mode,
          relayConnected,
          relayEndpointUrl,
        )
      ) {
        return {
          content: [
            {
              type: 'text',
              text: 'insecure is not supported through the relay: the relay does not forward the CDP Security domain (Security.setIgnoreCertificateErrors). Use app: "chromium" when certificates must be ignored.',
            },
          ],
          isError: true,
        };
      }
      const normalizedParams = normalizeCapabilityChainArgs(
        applyBrowserMode(params, mode, relayConnected, relayEndpointUrl),
      );
      const prelude = await ensurePrelude();
      // info console/errors 是扩展动作：上游能力只暴露 call，需要先翻译为方法链再执行
      const upstreamParams =
        normalizedParams && typeof normalizedParams === 'object' && !Array.isArray(normalizedParams) && isCaptureAction(action)
          ? toCaptureCallParams(normalizedParams as Record<string, unknown>, action)
          : normalizedParams;
      const result = await prelude.invoke(upstreamParams, {
        session,
        toolCallId: 'browser',
        signal,
      });
      // info 记录本次打开的标签名（默认标签名为 main）
      if (action === 'open') {
        const name = (params as { name?: unknown } | null)?.name;
        openedTabs.add(typeof name === 'string' && name.length > 0 ? name : 'main');
      }
      return toCapabilityToolResult(result);
    },
    // info 会话释放时回收本会话打开的标签（上游按 owner 释放标签的等价物）
    close: async () => {
      if (!preludePromise) {
        return;
      }
      let prelude: IdeBrowserPrelude;
      try {
        prelude = await preludePromise;
      } catch {
        // info 能力工厂失败即视为无资源可释放（上游未创建浏览器实例，无需回收标签）
        openedTabs.clear();
        return;
      }
      for (const name of openedTabs) {
        // info 释放有界收口：标签 worker 无响应时不挂起会话释放路径
        await settleWithin(
          prelude.invoke({ action: 'close', name }, { session, toolCallId: 'browser' }),
          TAB_RELEASE_TIMEOUT_MS,
        ).catch(() => undefined);
      }
      openedTabs.clear();
    },
  };
}
