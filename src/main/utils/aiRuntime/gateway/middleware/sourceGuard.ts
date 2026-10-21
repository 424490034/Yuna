// info 网关来源守卫：只允许回环来源与回环 Host（防局域网暴露与 DNS rebinding）
// info 缺失 peer 地址视为回环：仅在进程内 app.handle() 调用时出现，真实远端连接必有地址

// info 允许的 Host 主机名（回环语义等价写法）
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]'])

/** 判断地址是否为回环来源（含 IPv4 映射的 IPv6 写法） */
export function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return true
  return address === '::1' || address.startsWith('127.') || address.startsWith('::ffff:127.')
}

/** 读取请求的对端地址（Node 适配器把 peer 挂在 ip / runtime.node.req.socket） */
export function readRemoteAddress(request: Request): string | undefined {
  const carrier = request as {
    ip?: string
    runtime?: { node?: { req?: { socket?: { remoteAddress?: string } } } }
  }
  return carrier.ip ?? carrier.runtime?.node?.req?.socket?.remoteAddress
}

/**
 * 校验 Host 头是否指向本机回环地址。
 * 浏览器/CLI 一律带 Host 头；非回环 Host 说明请求被 DNS rebinding 指向了本机端口，必须拒绝。
 */
export function isAllowedHostHeader(host: string | undefined): boolean {
  if (!host) return true
  // info 去掉端口段（IPv6 形如 [::1]:23333）
  const hostname = host.startsWith('[')
    ? host.slice(0, host.indexOf(']') + 1)
    : (host.split(':')[0] ?? '')
  return LOOPBACK_HOSTS.has(hostname.toLowerCase())
}

/**
 * 网关请求来源筛查：非回环 peer 或非回环 Host 返回拒绝原因。
 * 返回 undefined 表示放行。
 */
export function screenRequestSource(request: Request): string | undefined {
  const remote = readRemoteAddress(request)
  if (!isLoopbackAddress(remote)) {
    return 'Forbidden: this API gateway only accepts loopback clients'
  }
  const host = request.headers.get('host') ?? undefined
  if (!isAllowedHostHeader(host)) {
    return 'Forbidden: unexpected Host header'
  }
  return undefined
}
