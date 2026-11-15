/**
 * electronSessionProxyCore — Electron 默认会话代理状态探测。
 *
 * AI HTTP 链路走 Electron net.fetch（复用默认会话的系统/PAC 代理），
 * WebSocket 物理通道不支持代理；启用 WS 前需确认默认会话是否命中代理。
 */

/** Electron resolveProxy 返回的代理规则前缀 */
const PROXY_RULE_PATTERN = /^(?:PROXY|HTTPS|SOCKS|SOCKS4|SOCKS5|QUIC)\s+/i;

/**
 * 判断 Electron resolveProxy 返回值是否命中非直连代理。
 * @param proxyString 形如 "DIRECT" / "PROXY host:port" / "PROXY a:1;DIRECT"
 * @returns 是否至少命中一条有效代理规则
 */
export function hasActiveProxyRule(proxyString: string): boolean {
  for (const rule of proxyString.split(';')) {
    const trimmed = rule.trim();
    if (!trimmed || /^DIRECT$/i.test(trimmed)) {
      continue;
    }
    if (PROXY_RULE_PATTERN.test(trimmed)) {
      return true;
    }
  }
  return false;
}

/**
 * 读取主进程 Electron 默认会话对目标 URL 的代理状态。
 * 非 Electron 环境、worker 线程或读取失败时返回 false（不阻断 WS 启用）。
 * @param url 目标端点（用于 PAC 按 URL 解析）
 * @returns 是否命中系统/PAC 代理
 */
export async function detectElectronSessionProxyActive(url: string): Promise<boolean> {
  if (!process.versions.electron) {
    return false;
  }
  try {
    const electron = await import('electron');
    const resolveProxy = electron.session?.defaultSession?.resolveProxy;
    if (typeof resolveProxy !== 'function') {
      return false;
    }
    const proxyString = await resolveProxy.call(electron.session.defaultSession, url);
    return hasActiveProxyRule(proxyString);
  } catch {
    return false;
  }
}
