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
import { reapOrphanBrowsers } from './orphanBrowserReaper';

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

/** 给 Promise 加超时收口（超时以空结果结算） */
async function settleWithin<T>(promise: Promise<T>, timeoutMs: number): Promise<T | undefined> {
  return Promise.race([
    promise,
    new Promise<undefined>((resolve) => {
      setTimeout(() => resolve(undefined), timeoutMs);
    }),
  ]);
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
    description: BROWSER_CAPABILITY_DESCRIPTION,
    parameters: BROWSER_CAPABILITY_PARAMETERS,
    invoke: async (params: unknown, signal?: AbortSignal) => {
      const prelude = await ensurePrelude();
      const result = await prelude.invoke(params, {
        session,
        toolCallId: 'browser',
        signal,
      });
      // info 记录本次打开的标签名（默认标签名为 main）
      const action = (params as { action?: unknown } | null)?.action;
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
