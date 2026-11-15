// info AI provider HTTP 调用的底层 fetch 包装
// info 将 Electron net.fetch 包装为 AI SDK FetchFunction
// info 让 AI 流量走 Chromium 网络 stack，复用 session 代理（PAC/SOCKS/proxy auth）
// info
// info 代理策略由 session.defaultSession.setProxy(...) 集中配置
// info AI provider 流量使用 Electron net.fetch 运行在 Chromium 网络栈上
// info 受益于 session 代理处理（PAC、SOCKS、代理认证）
// info
// info 作为 AI SDK FetchFunction 的最内层：高层包装器（HTTP trace、provider 请求签名）
// info 接收 inner FetchFunction 并委托实际网络调用给此函数
// info
// info 适配差异：
// info   - 使用动态 import 避免非 Electron 环境（测试）报错
// info   - 非 Electron 环境回退到 globalThis.fetch

// info 缓存 Electron net.fetch 引用，避免每次调用都动态 import
let cachedNetFetch: typeof globalThis.fetch | null | undefined = undefined;

// info 运行时注入：worker 线程无法访问 Electron net 模块，强制回退 Node 全局 fetch
let forcedFetchRuntime: 'auto' | 'node' | 'electron' = 'auto';

/**
 * 注入 fetch 运行时形态。
 * worker 入口在启动时设为 node，避免 worker 线程内反复尝试不可用的 Electron net.fetch。
 */
export function setCustomFetchRuntime(runtime: 'auto' | 'node' | 'electron'): void {
  forcedFetchRuntime = runtime;
  cachedNetFetch = undefined;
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
// info 包装 Electron net.fetch 为 AI SDK FetchFunction
// info net.fetch 仅接受 string | Request，FetchFunction 可能传入 URL，需转换
// info AI SDK FetchFunction 形状（= typeof fetch）要求 preconnect 属性，补 noop 满足形状
export const customFetch = Object.assign(
  async (
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> => {
    const netFetch = await resolveNetFetch();
    // info Electron 环境：使用 net.fetch 走 Chromium 网络栈
    if (netFetch) {
      // info net.fetch 仅接受 string | Request，URL 需转换为 href
      const target = input instanceof URL ? input.href : input;
      return netFetch(target, init);
    }
    // info 非 Electron 环境（测试）：回退到 globalThis.fetch
    return globalThis.fetch(input, init);
  },
  { preconnect: async (): Promise<void> => {} },
);
