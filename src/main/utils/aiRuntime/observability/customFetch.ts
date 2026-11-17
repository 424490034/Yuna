// info AI provider HTTP 调用的底层 fetch 包装
// info 将 Electron net.fetch 包装为 AI SDK FetchFunction
// info 让 AI 流量走 Chromium 网络 stack
// info
// info 代理语义：仅使用显式配置的模型代理（由调用方切换为代理 fetch）；
// info 未配置模型代理时必须强制直连，禁止隐式继承系统/全局代理，
// info 避免用户未配置模型代理却被系统代理（如 127.0.0.1:10808）拦截导致中转调用中断
// info
// info 作为 AI SDK FetchFunction 的最内层：高层包装器（HTTP trace、provider 请求签名）
// info 接收 inner FetchFunction 并委托实际网络调用给此函数
// info
// info 适配差异：
// info   - 使用动态 import 避免非 Electron 环境（测试）报错
// info   - 非 Electron 环境回退到 globalThis.fetch

// info 缓存 Electron net.fetch 引用，避免每次调用都动态 import
let cachedNetFetch: typeof globalThis.fetch | null | undefined = undefined;

// info AI 专用直连 fetch 缓存（独立 session，强制 direct）
let cachedDirectSessionFetch: Promise<typeof globalThis.fetch | null> | null = null;

// info 直连 session 创建失败时间戳（冷却窗口内不重复重试，窗口外允许自愈）
let directSessionFailureAt = 0;

// info AI 专用 session 分区名（内存态，避免落盘与系统代理解析）
const AI_DIRECT_PARTITION = 'yuna-ai-direct';

// info 直连 session 创建失败后的重试冷却（毫秒）
const DIRECT_SESSION_RETRY_COOLDOWN_MS = 30_000;

// info 运行时注入：worker 线程无法访问 Electron net 模块，强制回退 Node 全局 fetch
let forcedFetchRuntime: 'auto' | 'node' | 'electron' = 'auto';

/**
 * 注入 fetch 运行时形态。
 * worker 入口在启动时设为 node，避免 worker 线程内反复尝试不可用的 Electron net.fetch。
 */
export function setCustomFetchRuntime(runtime: 'auto' | 'node' | 'electron'): void {
  forcedFetchRuntime = runtime;
  cachedNetFetch = undefined;
  cachedDirectSessionFetch = null;
  directSessionFailureAt = 0;
}

/**
 * 解析 AI 专用直连 session fetch：
 * 使用独立分区并显式 setProxy({ mode: 'direct' })，与默认会话的系统代理隔离。
 * 解析失败返回 null，由调用方回退默认 fetch 链；失败结果不永久缓存，
 * 冷却窗口后允许重试，避免「一次失败 → 进程内持续继承系统代理」。
 */
async function resolveDirectSessionFetch(): Promise<typeof globalThis.fetch | null> {
  if (cachedDirectSessionFetch) {
    return cachedDirectSessionFetch;
  }
  // info 冷却窗口内直接回退，避免创建失败风暴
  if (
    directSessionFailureAt > 0 &&
    Date.now() - directSessionFailureAt < DIRECT_SESSION_RETRY_COOLDOWN_MS
  ) {
    return null;
  }
  cachedDirectSessionFetch = (async (): Promise<typeof globalThis.fetch | null> => {
    // info 仅 Electron 主进程可用（worker 线程由 setCustomFetchRuntime('node') 走 Node fetch）
    if (!process.versions.electron) {
      return null;
    }
    try {
      const { session } = await import('electron');
      if (!session?.fromPartition) {
        return null;
      }
      const aiSession = session.fromPartition(AI_DIRECT_PARTITION, { cache: false });
      // info 未配置模型代理 → 强制直连，不继承系统/全局代理
      await aiSession.setProxy({ mode: 'direct' });
      if (typeof aiSession.fetch !== 'function') {
        return null;
      }
      const direct = async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> => {
        // info session.fetch 接受 string | Request，URL 需转为 href
        const target = input instanceof URL ? input.href : input;
        return aiSession.fetch(target, init);
      };
      return Object.assign(direct, {
        preconnect: async (): Promise<void> => {},
      }) as typeof globalThis.fetch;
    } catch (err) {
      // info 创建失败回退默认链（不阻断 AI 请求），留痕便于排障；
      // info 日志按需动态加载，避免把主进程日志依赖带入 worker 运行时
      try {
        const { aiLogger } = await import('../../logger');
        aiLogger.warn(
          `[customFetch] AI 直连 session 创建失败，暂回退默认会话: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      } catch {
        // info 日志通道不可用时静默，不阻断请求
      }
      return null;
    }
  })();
  const resolved = await cachedDirectSessionFetch;
  if (resolved) {
    directSessionFailureAt = 0;
    return resolved;
  }
  // info 失败不永久缓存，冷却窗口后允许自愈
  cachedDirectSessionFetch = null;
  directSessionFailureAt = Date.now();
  return null;
}

// info 解析 Electron net.fetch
// info 非 Electron 环境返回 null
async function resolveNetFetch(): Promise<typeof globalThis.fetch | null> {
  if (cachedNetFetch !== undefined) return cachedNetFetch;
  // info worker 线程显式要求 Node fetch 时直接回退
  if (forcedFetchRuntime === 'node') {
    cachedNetFetch = null;
    return null;
  }
  // info 仅在 Electron 环境下尝试加载 net 模块
  if (!process.versions.electron) {
    cachedNetFetch = null;
    return null;
  }
  try {
    const { net } = await import('electron');
    cachedNetFetch = net.fetch as typeof globalThis.fetch;
    return cachedNetFetch;
  } catch {
    // info 加载失败回退到 null（使用 globalThis.fetch）
    cachedNetFetch = null;
    return null;
  }
}

// info customFetch — AI provider HTTP 调用的底层 fetch
// info 未配置模型代理时走 AI 专用直连 session；未启用时回退 net.fetch / Node fetch
// info session.fetch / net.fetch 仅接受 string | Request，FetchFunction 可能传入 URL，需转换
// info AI SDK FetchFunction 形状（= typeof fetch）要求 preconnect 属性，补 noop 满足形状
/** 默认会话 fetch（跟随系统/PAC 代理）：仅在用户显式开启「跟随系统代理」时使用 */
async function fetchWithDefaultSession(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const netFetch = await resolveNetFetch();
  // info Electron 环境：使用 net.fetch 走 Chromium 网络栈（含系统代理）
  if (netFetch) {
    // info net.fetch 仅接受 string | Request，URL 需转换为 href
    const target = input instanceof URL ? input.href : input;
    return netFetch(target, init);
  }
  // info 非 Electron 环境（测试）：回退到 globalThis.fetch
  return globalThis.fetch(input, init);
}

/**
 * 系统代理 fetch：显式 opt-in 场景使用（用户开启「跟随系统代理」且未配置模型代理）。
 */
export const systemProxyFetch = Object.assign(fetchWithDefaultSession, {
  preconnect: async (): Promise<void> => {},
});

export const customFetch = Object.assign(
  async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    // info 显式要求 Node 运行时（worker）：直接使用 Node fetch
    if (forcedFetchRuntime !== 'node') {
      // info 未配置模型代理且未开启系统代理：走 AI 专用直连 session，隔离系统/全局代理
      const directFetch = await resolveDirectSessionFetch();
      if (directFetch) {
        return directFetch(input, init);
      }
    }
    return fetchWithDefaultSession(input, init);
  },
  { preconnect: async (): Promise<void> => {} },
);

/** 测试专用：清空 fetch 与 session 缓存（session 不可跨用例复用） */
export function clearCustomFetchCacheForTest(): void {
  cachedNetFetch = undefined;
  cachedDirectSessionFetch = null;
  directSessionFailureAt = 0;
}
