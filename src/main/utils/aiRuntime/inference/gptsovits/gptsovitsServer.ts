// info GPT-SoVITS 本地服务进程管理
// info 按需拉起 python 服务并通过 HTTP 调用合成、音色与训练接口

import { spawn, type ChildProcess } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

import { aiLogger } from '../../../logger'
import {
  gptSovitsDownloadState,
  inspectGptSovitsEngine,
  installGptSovitsEngine,
  type GptSovitsEngineInfo,
} from './gptsovitsEngine'
import {
  getGptSovitsSettings,
  resolveGptSovitsBaseUrl,
  resolveGptSovitsDataDir,
  resolveGptSovitsEngineDir,
  resolveGptSovitsPort,
} from './gptsovitsSettings'

/** 服务启动轮询次数 */
const STARTUP_POLL_COUNT = 120

/** 服务启动轮询间隔（毫秒） */
const STARTUP_POLL_INTERVAL_MS = 500

/** 心跳间隔（毫秒） */
const HEARTBEAT_INTERVAL_MS = 5000

/** 当前子进程 */
let activeChild: ChildProcess | null = null

/** 启动中的 Promise（避免并发拉起） */
let startingPromise: Promise<boolean> | null = null

/** 自动下载中的 Promise（避免重复安装） */
let autoInstallPromise: Promise<void> | null = null

/** 心跳定时器 */
let heartbeatTimer: NodeJS.Timeout | null = null

/** 解析内置服务脚本路径 */
export function resolveGptSovitsServerScript(): string {
  const override = getGptSovitsSettings().serverScript
  if (override) return override
  const packagedPath = path.join(process.resourcesPath, 'gptsovits', 'server', 'server.py')
  if (fs.existsSync(packagedPath)) return packagedPath
  return path.join(process.cwd(), 'resources', 'gptsovits', 'server', 'server.py')
}

/** 探测服务是否在线 */
export async function probeGptSovitsServer(timeoutMs = 1500): Promise<boolean> {
  try {
    const res = await fetch(`${resolveGptSovitsBaseUrl()}/health`, {
      signal: AbortSignal.timeout(timeoutMs),
    })
    return res.ok
  } catch {
    return false
  }
}

/** 调用服务 JSON 接口 */
export async function callGptSovitsServer<T>(
  route: string,
  options?: { method?: 'GET' | 'POST'; body?: unknown; timeoutMs?: number },
): Promise<T> {
  const method = options?.method ?? 'POST'
  const res = await fetch(`${resolveGptSovitsBaseUrl()}${route}`, {
    method,
    headers: method === 'POST' ? { 'content-type': 'application/json' } : undefined,
    body: method === 'POST' ? JSON.stringify(options?.body ?? {}) : undefined,
    signal: AbortSignal.timeout(options?.timeoutMs ?? 15_000),
  })
  const text = await res.text()
  let parsed: unknown = null
  try {
    parsed = text ? JSON.parse(text) : null
  } catch {
    parsed = null
  }
  if (!res.ok) {
    const detail =
      parsed && typeof parsed === 'object' && 'detail' in parsed
        ? String((parsed as { detail: unknown }).detail)
        : text.slice(0, 400)
    throw new Error(detail || `服务返回 ${res.status}`)
  }
  return parsed as T
}

/**
 * 等待指定朗读序号播放结束
 * @param seq 服务端返回的播放序号
 * @param timeoutMs 超时毫秒
 * @returns 播放结束（成功）
 */
export async function waitGptSovitsPlayback(
  seq: number,
  timeoutMs = 60_000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  for (;;) {
    const status = await callGptSovitsServer<{
      seq?: number
      state?: string
      error?: string
    }>('/status', { method: 'GET', timeoutMs: 3000 })
    if (status.seq === seq && status.error) {
      throw new Error(status.error)
    }
    if (status.seq === seq && status.state === 'idle') {
      return
    }
    if (Date.now() >= deadline) {
      throw new Error('GPT-SoVITS 播放超时')
    }
    await new Promise((resolve) => setTimeout(resolve, 80))
  }
}

/** 解析运行所需路径 */
export interface GptSovitsRuntimePaths {
  /** 引擎信息 */
  engine: GptSovitsEngineInfo
  /** python 路径 */
  pythonPath: string
  /** 仓库路径 */
  repoPath: string
  /** 服务脚本路径 */
  serverScript: string
  /** 数据目录 */
  dataDir: string
  /** 日志路径 */
  logPath: string
}

/** 解析运行路径（缺引擎时 installed=false） */
export async function resolveGptSovitsRuntimePaths(): Promise<GptSovitsRuntimePaths> {
  const settings = getGptSovitsSettings()
  const engine = await inspectGptSovitsEngine(resolveGptSovitsEngineDir())
  const dataDir = resolveGptSovitsDataDir()
  return {
    engine,
    pythonPath: settings.pythonPath || engine.pythonPath,
    repoPath: settings.repoPath || engine.repoPath,
    serverScript: resolveGptSovitsServerScript(),
    dataDir,
    logPath: settings.logPath || path.join(dataDir, 'server.log'),
  }
}

/** 拉起服务进程 */
async function spawnGptSovitsServer(): Promise<void> {
  const paths = await resolveGptSovitsRuntimePaths()
  if (!paths.engine.installed && !paths.pythonPath) {
    throw new Error('语音引擎未安装')
  }
  const child = spawn(paths.pythonPath, ['-u', paths.serverScript], {
    cwd: paths.repoPath,
    detached: true,
    stdio: 'ignore',
    env: {
      ...process.env,
      PYTHONIOENCODING: 'utf-8',
      PYTHONDONTWRITEBYTECODE: '1',
      GSV_REPO: paths.repoPath,
      GSV_LOG: paths.logPath,
      GSV_DATA_ROOT: paths.dataDir,
      GSV_PORT: String(resolveGptSovitsPort()),
    },
  })
  child.unref()
  child.on('error', (error) => {
    aiLogger.error('[gptsovits] 服务进程启动失败', error)
  })
  activeChild = child
}

/** 开始心跳（防止服务因无心跳退出） */
function startHeartbeat(): void {
  if (heartbeatTimer) return
  heartbeatTimer = setInterval(() => {
    void callGptSovitsServer('/heartbeat', { timeoutMs: 4000 }).catch(() => undefined)
  }, HEARTBEAT_INTERVAL_MS)
  heartbeatTimer.unref?.()
}

/** 停止心跳 */
function stopHeartbeat(): void {
  if (!heartbeatTimer) return
  clearInterval(heartbeatTimer)
  heartbeatTimer = null
}

/** 引擎缺失时按配置后台安装（不阻塞当前调用） */
function startAutoInstallIfNeeded(): void {
  const settings = getGptSovitsSettings()
  if (!settings.autoDownload || autoInstallPromise) return
  const phase = gptSovitsDownloadState.phase
  if (phase === 'manifest' || phase === 'downloading' || phase === 'verifying' || phase === 'extracting') {
    return
  }
  autoInstallPromise = installGptSovitsEngine({ engineDir: resolveGptSovitsEngineDir() })
    .then(() => undefined)
    .catch((error) => {
      aiLogger.error('[gptsovits] 自动下载引擎失败', error)
    })
    .finally(() => {
      autoInstallPromise = null
    })
}

/** 确保服务在线（未安装或启动失败返回 false） */
export async function ensureGptSovitsServer(): Promise<boolean> {
  if (await probeGptSovitsServer()) {
    startHeartbeat()
    return true
  }
  if (startingPromise) return startingPromise
  startingPromise = (async () => {
    try {
      const paths = await resolveGptSovitsRuntimePaths()
      if (!paths.engine.installed && !fs.existsSync(paths.pythonPath)) {
        startAutoInstallIfNeeded()
        return false
      }
      await spawnGptSovitsServer()
    } catch (error) {
      aiLogger.error('[gptsovits] 拉起服务失败', error)
      return false
    }
    for (let index = 0; index < STARTUP_POLL_COUNT; index += 1) {
      await new Promise((resolve) => setTimeout(resolve, STARTUP_POLL_INTERVAL_MS))
      if (await probeGptSovitsServer(800)) {
        startHeartbeat()
        return true
      }
    }
    return false
  })()
  try {
    return await startingPromise
  } finally {
    startingPromise = null
  }
}

/** 停止播放（不停止服务进程） */
export async function stopGptSovitsPlayback(): Promise<void> {
  try {
    await callGptSovitsServer('/stop', { timeoutMs: 3000 })
  } catch {
    // info 服务未启动时无需停止
  }
}

/** 停止服务进程 */
export async function shutdownGptSovitsServer(): Promise<void> {
  stopHeartbeat()
  try {
    await callGptSovitsServer('/shutdown', { timeoutMs: 5000 })
  } catch {
    // info 服务可能已退出
  }
  if (activeChild && activeChild.exitCode === null) {
    try {
      activeChild.kill()
    } catch {
      // info 进程已退出
    }
  }
  activeChild = null
}

/** 服务在线时刷新其内存音色缓存（写盘后避免 unknown voice） */
export async function refreshGptSovitsVoicesCache(): Promise<void> {
  if (!(await probeGptSovitsServer(1000))) return
  try {
    await callGptSovitsServer('/voices', { method: 'GET', timeoutMs: 5000 })
  } catch {
    // info 服务刚退出时忽略
  }
}

/** 读取服务运行状态 */
export async function getGptSovitsServiceStatus(): Promise<{
  service: boolean
  loaded: boolean
  state?: unknown
}> {
  if (!(await probeGptSovitsServer(1000))) {
    return { service: false, loaded: false }
  }
  try {
    const data = await callGptSovitsServer<Record<string, unknown>>('/service', {
      method: 'GET',
      timeoutMs: 5000,
    })
    return { service: true, loaded: data.loaded === true, state: data }
  } catch {
    return { service: false, loaded: false }
  }
}
