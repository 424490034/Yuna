// info 模型文件下载用 fetch 封装
// info 优先使用 Electron net.fetch（尊重系统代理设置），
// info 非 Electron 环境（测试）回退到 globalThis.fetch
// info 与 customFetch.ts 的区别：
// info   - customFetch.ts 用于 AI provider HTTP 调用（走 AI SDK FetchFunction）
// info   - downloadFetch 用于模型文件下载（onnxruntime / OCR 权重 / 字典）

let cachedNetFetch: typeof globalThis.fetch | null | undefined = undefined

async function resolveNetFetch(): Promise<typeof globalThis.fetch | null> {
  if (cachedNetFetch !== undefined) return cachedNetFetch
  // info 仅在 Electron 环境下尝试加载 net 模块
  if (!process.versions.electron) {
    cachedNetFetch = null
    return null
  }
  try {
    const { net } = await import('electron')
    cachedNetFetch = net.fetch as typeof globalThis.fetch
    return cachedNetFetch
  } catch {
    // info 加载失败回退到 null（使用 globalThis.fetch）
    cachedNetFetch = null
    return null
  }
}

/**
 * 模型文件下载用 fetch
 * Electron 环境使用 net.fetch（走 Chromium 网络栈，支持代理/PAC），
 * 非 Electron 环境回退到 globalThis.fetch
 */
export async function downloadFetch(
  input: RequestInfo | URL,
  init?: RequestInit,
): Promise<Response> {
  const netFetch = await resolveNetFetch()
  if (netFetch) {
    // info net.fetch 仅接受 string | Request，URL 需转换为 href
    const target = input instanceof URL ? input.href : input
    return netFetch(target, init)
  }
  return globalThis.fetch(input, init)
}