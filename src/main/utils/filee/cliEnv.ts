// info filee-cli 子进程环境构建
// info 代理设置只存在于主进程设置存储，filee-cli 只能通过标准代理环境变量感知
// info 本地地址始终绕过代理，避免转换任务访问本地 Ollama 等被错误代理

import path from 'node:path'

import { resolveDownloadProxyEnvOverrides } from '../aiRuntime/core/downloadProxyStore'
import { resolveFfmpegRuntime } from '../node/ffmpegResolver'

// info 把当前可用的 ffmpeg 目录前置到 PATH，让 filee-cli 以外部安装方式识别
function prependFfmpegDir(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const runtime = resolveFfmpegRuntime()
  const dir = runtime.ffmpegPath ? path.dirname(runtime.ffmpegPath) : ''
  if (!dir) return env
  // info Windows 环境变量键常为 Path，其它平台为 PATH，按实际存在的键写入
  const key = env.PATH !== undefined || !('Path' in env) ? 'PATH' : 'Path'
  const parts = (env[key] ?? '').split(path.delimiter).filter(Boolean)
  if (parts.some((part) => path.resolve(part) === path.resolve(dir))) return env
  return { ...env, [key]: [dir, ...parts].join(path.delimiter) }
}

// info 本地直连地址（追加到 NO_PROXY，避免代理拦截本机服务）
const LOCAL_BYPASS_RULES = ['localhost', '127.0.0.1', '::1']

// info 合并代理绕过规则（保留已有规则并追加本机地址）
function mergeNoProxyRules(noProxy: string | undefined): string {
  const rules = new Set(
    (noProxy ?? '')
      .split(',')
      .map((rule) => rule.trim())
      .filter(Boolean),
  )
  for (const rule of LOCAL_BYPASS_RULES) {
    rules.add(rule)
  }
  return [...rules].join(',')
}

// info 构建 filee-cli 子进程环境（继承宿主环境并叠加 IDE 内部下载代理）
export function buildFileeCliEnv(): NodeJS.ProcessEnv {
  let overrides: Record<string, string> = {}
  try {
    overrides = resolveDownloadProxyEnvOverrides()
  } catch {
    // info 设置读取失败时保持宿主环境，但仍注入 ffmpeg 目录
    return prependFfmpegDir({ ...process.env })
  }
  if (Object.keys(overrides).length === 0) {
    return prependFfmpegDir({ ...process.env })
  }
  // info 代理启用时统一补齐大小写 NO_PROXY，确保本地地址不被代理
  const noProxy = mergeNoProxyRules(overrides.NO_PROXY ?? overrides.no_proxy)
  return prependFfmpegDir({
    ...process.env,
    ...overrides,
    NO_PROXY: noProxy,
    no_proxy: noProxy,
  })
}
