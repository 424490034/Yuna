// info Provider 级 HTTP 代理 fetch 工厂（专项 F：per-provider proxy）
// info Electron 环境：为每个代理 URL 创建专用 session（fromPartition + setProxy fixed_servers），
// info 通过 session.fetch 走 Chromium 代理隧道（支持 http/https/socks5）
// info 非 Electron 环境（测试）：undici ProxyAgent 作为 dispatcher 注入 globalThis.fetch
// info
// info 设计约束：
// info   - 与 customFetch（session 默认代理）并存：proxyUrl 为空时调用方直接回退 customFetch
// info   - session/fetch 按 proxyUrl 归一化缓存，避免每请求重建
// info   - session 创建失败降级为 null（调用方回退默认 fetch 链），不阻断主流程
import { aiLogger } from '../../logger';

// info 归一化代理 URL：trim + 去尾部斜杠，作为缓存 key
function normalizeProxyUrl(proxyUrl: string): string {
  return proxyUrl.trim().replace(/\/+$/, '');
}

// info 校验代理地址形态（非法地址返回 null 走默认链路）
export function isValidProxyUrl(proxyUrl: string): boolean {
  const normalized = normalizeProxyUrl(proxyUrl);
  if (!normalized) return false;
  // info 带 scheme：要求 host:port 齐全
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized)) {
    return /^(https?|socks4a?|socks5h?):\/\/[a-z0-9._-]+:\d{1,5}$/i.test(
      normalized,
    );
  }
  // info 裸 host:port（Chromium fixed_servers 应用到全部协议）
  return /^[a-z0-9._-]+:\d{1,5}$/i.test(normalized);
}

// info Electron session 类型（宽松引用避免顶层 import electron）
type ProxySession = {
  setProxy: (config: {
    mode: 'fixed_servers';
    proxyRules: string;
  }) => Promise<void>;
};

// info per-proxy session 缓存（含创建 Promise，防并发重建）
const proxySessionCache = new Map<string, Promise<ProxySession | null>>();

// info per-proxy fetch 缓存
const proxyFetchCache = new Map<string, unknown>();

// info 哈希代理 URL 生成稳定分区名（分区名只允许安全字符）
function partitionKey(proxyUrl: string): string {
  let hash = 0;
  for (let i = 0; i < proxyUrl.length; i++) {
    hash = (hash * 31 + proxyUrl.charCodeAt(i)) | 0;
  }
  return `ai-proxy-${(hash >>> 0).toString(36)}`;
}

// info 解析 per-proxy Electron session（专用分区 + fixed_servers 代理规则）
async function resolveProxySession(
  proxyUrl: string,
): Promise<ProxySession | null> {
  const cached = proxySessionCache.get(proxyUrl);
  if (cached) return cached;

  const creating = (async (): Promise<ProxySession | null> => {
    try {
      const electron = await import('electron');
      const { session } = electron;
      if (!session?.fromPartition) return null;
      const ses = session.fromPartition(partitionKey(proxyUrl), {
        cache: false,
      });
      // info fixed_servers + 完整 proxyRules（支持 http://host:port / socks5://host:port / 裸 host:port）
      await ses.setProxy({ mode: 'fixed_servers', proxyRules: proxyUrl });
      return ses as unknown as ProxySession;
    } catch (err) {
      aiLogger.warn(
        `[proxyFetch] 创建代理 session 失败 (${proxyUrl}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  })();
  proxySessionCache.set(proxyUrl, creating);
  return creating;
}

// info 解析 per-proxy fetch：Electron → 专用 session.fetch；非 Electron → undici ProxyAgent
async function createProxyFetchInner(
  proxyUrl: string,
): Promise<typeof globalThis.fetch | null> {
  const normalized = normalizeProxyUrl(proxyUrl);
  if (!isValidProxyUrl(normalized)) return null;

  // info Electron 环境：专用代理 session 的 fetch（Chromium 网络栈处理 CONNECT/SOCKS 隧道与代理认证）
  if (process.versions.electron) {
    try {
      const ses = await resolveProxySession(normalized);
      const proxySession = ses as unknown as Electron.Session | null;
      if (!proxySession?.fetch) return null;
      const proxiedFetch = async (
        input: RequestInfo | URL,
        init?: RequestInit,
      ): Promise<Response> => {
        // info ses.fetch 仅接受 string | Request，URL 需转换（采用 customFetch）
        const target = input instanceof URL ? input.href : input;
        return proxySession.fetch(target as string, init);
      };
      return Object.assign(proxiedFetch, {
        preconnect: async (): Promise<void> => {},
      }) as typeof globalThis.fetch;
    } catch (err) {
      aiLogger.warn(
        `[proxyFetch] Electron 代理 fetch 构建失败 (${normalized}): ${err instanceof Error ? err.message : String(err)}`,
      );
      return null;
    }
  }

  // info 非 Electron（测试/裸 Node）：undici ProxyAgent dispatcher 注入 globalThis.fetch
  try {
    const { ProxyAgent } = await import('undici');
    const dispatcher = new ProxyAgent(normalized);
    const proxiedFetch = async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ): Promise<Response> => {
      return globalThis.fetch(input, {
        ...init,
        // info undici dispatcher 超出标准 RequestInit 类型，需断言
        ...( { dispatcher } as unknown as RequestInit),
      } as RequestInit);
    };
    return Object.assign(proxiedFetch, {
      preconnect: async (): Promise<void> => {},
    }) as typeof globalThis.fetch;
  } catch (err) {
    aiLogger.warn(
      `[proxyFetch] undici ProxyAgent 构建失败 (${normalized}): ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

// info 解析 provider 级代理 fetch（带缓存）
// info 返回 null 表示未配置/非法/构建失败 — 调用方回退默认 fetch 链（customFetch）
export async function resolveProxyFetch(
  proxyUrl: string | undefined,
): Promise<typeof globalThis.fetch | null> {
  const normalized = proxyUrl?.trim().replace(/\/+$/, '');
  if (!normalized) return null;

  const cached = proxyFetchCache.get(normalized);
  if (cached) return cached as typeof globalThis.fetch | null;

  const created = await createProxyFetchInner(normalized);
  proxyFetchCache.set(normalized, created);
  return created;
}

// info 测试专用：清空 per-proxy 缓存（session 缓存无法跨测试复用）
export function clearProxyFetchCacheForTest(): void {
  proxySessionCache.clear();
  proxyFetchCache.clear();
}
