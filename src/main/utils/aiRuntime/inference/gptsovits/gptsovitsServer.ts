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
import {
  clearGptSovitsStartupLock,
  isGptSovitsStartupLockStale,
  isProcessAlive,
  readGptSovitsStartupLock,
  writeGptSovitsStartupLock,
} from './gptsovitsStartupLock'
import { appendGptSovitsServerLog } from './gptsovitsSpawnLog'

/** 服务启动最长等待（毫秒；覆盖慢机 torch 导入与模型预热） */
const STARTUP_WAIT_MS = 20 * 60_000

/** 服务启动轮询间隔（毫秒） */
const STARTUP_POLL_INTERVAL_MS = 500

/** 启动探测超时（毫秒） */
const STARTUP_PROBE_TIMEOUT_MS = 800

/** 心跳间隔（毫秒） */
const HEARTBEAT_INTERVAL_MS = 5000

/** 子进程启动参数 */
interface GptSovitsChildSpec {
  /** 服务端口 */
  port: number
  /** 服务脚本 */
  serverScript: string
  /** Python 路径 */
  pythonPath: string
}

/** 当前子进程 */
let activeChild: ChildProcess | null = null

/** 当前子进程启动参数（用于识别配置变更） */
let activeChildSpec: GptSovitsChildSpec | null = null

/** 启动中的 Promise（避免并发拉起） */
let startingPromise: Promise<boolean> | null = null

/** 启动失败或已退出的子进程集合 */
const failedChildren = new WeakSet<ChildProcess>()

/** 启动等待代次（shutdown 时递增，使旧等待失效） */
let startupGeneration = 0

/** 是否正在关闭服务（关闭期间拒绝新拉起） */
let shuttingDown = false

/** 关闭中的 Promise（避免并发重复关闭） */
let shutdownPromise: Promise<void> | null = null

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

/** 解析服务错误详情（兼容字符串、校验数组与对象） */
function formatErrorDetail(parsed: unknown, text: string): string {
  if (parsed && typeof parsed === 'object' && 'detail' in parsed) {
    const detail = (parsed as { detail: unknown }).detail
    if (typeof detail === 'string') return detail
    if (Array.isArray(detail)) {
      const messages = detail
        .map((item) => {
          if (item && typeof item === 'object' && 'msg' in item) {
            const msg = (item as { msg: unknown }).msg
            if (typeof msg === 'string') return msg
          }
          try {
            return JSON.stringify(item)
          } catch {
            return String(item)
          }
        })
        .filter((item): item is string => Boolean(item))
      if (messages.length > 0) return messages.join('；')
    }
    try {
      return JSON.stringify(detail)
    } catch {
      return String(detail)
    }
  }
  return text.slice(0, 400)
}

/** 调用服务 JSON 接口 */export async function callGptSovitsServer<T>(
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
    const detail = formatErrorDetail(parsed, text)
    throw new Error(detail || `服务返回 ${res.status}`)
  }
  return parsed as T
}

/**
 * 调用 /synthesize 返回 WAV 音频字节（用于缓存与本地播放）
 * @param body 合成参数
 * @param timeoutMs 超时毫秒
 * @returns WAV 字节
 */
export async function synthesizeGptSovitsWav(
  body: {
    text: string
    voice?: string
    speed?: number
    text_lang?: string
  },
  timeoutMs = 90_000,
): Promise<Buffer> {
  const res = await fetch(`${resolveGptSovitsBaseUrl()}/synthesize`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!res.ok) {
    const text = await res.text()
    throw new Error(formatErrorDetail(null, text) || `服务返回 ${res.status}`)
  }
  const buffer = await res.arrayBuffer()
  return Buffer.from(buffer)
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

/** 判断子进程是否仍存活 */
function isChildAlive(child: ChildProcess | null): child is ChildProcess {
  return Boolean(child && child.exitCode === null && child.signalCode === null)
}

/** 判断子进程是否已结束（含信号终止与启动失败） */
function isChildGone(child: ChildProcess): boolean {
  return (
    child.exitCode !== null ||
    child.signalCode !== null ||
    failedChildren.has(child)
  )
}

/** 当前子进程是否匹配指定启动参数 */
function matchesActiveChildSpec(spec: GptSovitsChildSpec): boolean {
  return Boolean(
    activeChildSpec &&
      activeChildSpec.port === spec.port &&
      activeChildSpec.serverScript === spec.serverScript &&
      activeChildSpec.pythonPath === spec.pythonPath,
  )
}

/** 终止指定子进程并等待退出 */
async function stopChildProcess(child: ChildProcess | null): Promise<void> {
  if (!child) {
    return
  }
  /** 子进程 PID */
  const pid = child.pid
  if (child.exitCode === null && child.signalCode === null) {
    await new Promise<void>((resolve) => {
      /** 结算标记（exit/error/超时仅取首项） */
      let settled = false
      const finish = (): void => {
        if (settled) {
          return
        }
        settled = true
        resolve()
      }
      child.once('exit', finish)
      child.once('error', finish)
      try {
        child.kill()
      } catch {
        finish()
      }
      setTimeout(finish, 2000).unref?.()
    })
  }
  if (pid) {
    clearGptSovitsStartupLock(pid)
  }
  if (activeChild === child) {
    activeChild = null
    activeChildSpec = null
  }
}

/** 拉起服务进程 */
async function spawnGptSovitsServer(): Promise<ChildProcess> {
  const paths = await resolveGptSovitsRuntimePaths()
  if (!paths.engine.installed && !paths.pythonPath) {
    throw new Error('语音引擎未安装')
  }
  const child = spawn(paths.pythonPath, ['-u', paths.serverScript], {
    cwd: paths.repoPath,
    detached: true,
    // info stderr 管道采集：服务崩溃输出落日志（此前 stdio 全 ignore 导致启动即崩完全无迹可循）
    stdio: ['ignore', 'ignore', 'pipe'],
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
  // info stderr 逐块追加写入服务日志（fire-and-forget；日志帮手失败静默）
  child.stderr?.on('data', (chunk) => {
    void appendGptSovitsServerLog(paths.logPath, chunk)
  })
  child.once('exit', () => {
    if (child.pid) {
      clearGptSovitsStartupLock(child.pid)
    }
    if (activeChild === child) {
      activeChild = null
      activeChildSpec = null
    }
  })
  child.once('error', (error) => {
    failedChildren.add(child)
    if (child.pid) {
      clearGptSovitsStartupLock(child.pid)
    }
    if (activeChild === child) {
      activeChild = null
      activeChildSpec = null
    }
    aiLogger.error('[gptsovits] 服务进程启动失败', error)
  })
  activeChild = child
  activeChildSpec = {
    port: resolveGptSovitsPort(),
    serverScript: paths.serverScript,
    pythonPath: paths.pythonPath,
  }
  if (child.pid) {
    const locked = writeGptSovitsStartupLock({
      pid: child.pid,
      port: resolveGptSovitsPort(),
      serverScript: paths.serverScript,
    })
    if (!locked) {
      aiLogger.warn('[gptsovits] 写入启动锁失败，跨重启防重复拉起可能失效')
    }
  }
  return child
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

/** 最近一次服务启动失败原因（空串表示无记录；服务在线时清空） */
let lastServiceFailure = ''

/** 读取最近一次服务启动失败原因（供设置页展示；空串表示无失败记录） */
export function gptSovitsServiceFailure(): string {
  return lastServiceFailure
}

/** 记录服务启动失败原因（幂等覆盖） */
function markServiceFailure(reason: string): void {
  lastServiceFailure = reason
}

/** 服务未就绪错误文案（附服务日志路径：启动即崩等场景排查有入口） */
export function gptSovitsNotReadyError(): Error {
  const settings = getGptSovitsSettings()
  const logPath = settings.logPath || path.join(resolveGptSovitsDataDir(), 'server.log')
  return new Error(`合成服务未就绪（服务日志：${logPath}）`)
}

/** 确保服务在线（未安装或启动失败返回 false） */
export async function ensureGptSovitsServer(): Promise<boolean> {
  if (shuttingDown) {
    markServiceFailure('应用正在关闭，服务不再拉起')
    return false
  }
  /** 本次启动等待代次 */
  const generation = startupGeneration
  if (await probeGptSovitsServer()) {
    if (generation !== startupGeneration || shuttingDown) {
      return false
    }
    /** 当前端口对应的启动锁 */
    const lock = readGptSovitsStartupLock()
    if (lock && lock.port === resolveGptSovitsPort()) {
      clearGptSovitsStartupLock(lock.pid)
    }
    startHeartbeat()
    lastServiceFailure = ''
    return true
  }
  if (startingPromise) return startingPromise
  const currentPromise = (async () => {
    /** 本次等待的服务进程（复用仍在启动的子进程，避免重复拉起） */
    let child: ChildProcess | null = null
    /** 其它应用实例写入的启动进程 PID（跨重启复用） */
    let foreignPid: number | null = null
    try {
      const paths = await resolveGptSovitsRuntimePaths()
      if (generation !== startupGeneration || shuttingDown) {
        return false
      }
      if (!paths.engine.installed && !fs.existsSync(paths.pythonPath)) {
        markServiceFailure('语音引擎未安装且未配置 python，无法拉起服务')
        startAutoInstallIfNeeded()
        return false
      }
      /** 当前配置对应的子进程参数 */
      const spec: GptSovitsChildSpec = {
        port: resolveGptSovitsPort(),
        serverScript: paths.serverScript,
        pythonPath: paths.pythonPath,
      }
      if (isChildAlive(activeChild) && !matchesActiveChildSpec(spec)) {
        aiLogger.info('[gptsovits] 服务配置已变更，重启服务')
        await stopChildProcess(activeChild)
        if (generation !== startupGeneration || shuttingDown) {
          return false
        }
      }
      child = isChildAlive(activeChild) ? activeChild : null
      if (!child) {
        const lock = readGptSovitsStartupLock()
        if (
          lock &&
          lock.serverScript === spec.serverScript &&
          lock.port === spec.port &&
          isProcessAlive(lock.pid) &&
          !isGptSovitsStartupLockStale(lock)
        ) {
          foreignPid = lock.pid
          aiLogger.info('[gptsovits] 检测到其它进程正在启动，继续等待')
        } else {
          if (lock) {
            clearGptSovitsStartupLock(lock.pid)
          }
          child = await spawnGptSovitsServer()
          if (generation !== startupGeneration || shuttingDown) {
            child.kill()
            return false
          }
        }
      }
    } catch (error) {
      aiLogger.error('[gptsovits] 拉起服务失败', error)
      markServiceFailure(`拉起服务进程失败：${error instanceof Error ? error.message : String(error)}`)
      return false
    }
    /** 启动截止时间（冷启动需等待 torch 导入与模型预热） */
    const deadline = Date.now() + STARTUP_WAIT_MS
    while (Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, STARTUP_POLL_INTERVAL_MS))
      if (generation !== startupGeneration) {
        aiLogger.info('[gptsovits] 启动等待已取消')
        return false
      }
      if (await probeGptSovitsServer(STARTUP_PROBE_TIMEOUT_MS)) {
        if (generation !== startupGeneration || shuttingDown) {
          return false
        }
        if (child?.pid) {
          clearGptSovitsStartupLock(child.pid)
        } else if (foreignPid !== null) {
          clearGptSovitsStartupLock(foreignPid)
        }
        startHeartbeat()
        lastServiceFailure = ''
        return true
      }
      if (foreignPid !== null && !isProcessAlive(foreignPid)) {
        aiLogger.warn('[gptsovits] 其它启动进程已退出，重新拉起')
        clearGptSovitsStartupLock(foreignPid)
        foreignPid = null
        try {
          child = await spawnGptSovitsServer()
          if (generation !== startupGeneration || shuttingDown) {
            child.kill()
            return false
          }
        } catch (error) {
          aiLogger.error('[gptsovits] 重新拉起服务失败', error)
          markServiceFailure(`重新拉起服务进程失败：${error instanceof Error ? error.message : String(error)}`)
          return false
        }
      }
      if (child && isChildGone(child)) {
        aiLogger.warn('[gptsovits] 服务进程提前退出，停止等待')
        markServiceFailure('服务进程提前退出（崩溃原因详见服务日志）')
        return false
      }
    }
    aiLogger.warn(`[gptsovits] 服务启动等待超时（${STARTUP_WAIT_MS / 60_000} 分钟）`)
    markServiceFailure(`服务启动等待超时（${STARTUP_WAIT_MS / 60_000} 分钟），模型预热未完成`)
    return false
  })()
  startingPromise = currentPromise
  try {
    return await currentPromise
  } finally {
    if (startingPromise === currentPromise) {
      startingPromise = null
    }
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
  if (shutdownPromise) {
    return shutdownPromise
  }
  shutdownPromise = (async () => {
    shuttingDown = true
    startupGeneration += 1
    startingPromise = null
    stopHeartbeat()
    /** 待终止的子进程（关闭开始前固定归属） */
    const child = activeChild
    try {
      try {
        await callGptSovitsServer('/shutdown', { timeoutMs: 5000 })
      } catch {
        // info 服务可能已退出
      }
      await stopChildProcess(child)
    } finally {
      if (activeChild === child) {
        activeChild = null
        activeChildSpec = null
      }
      shuttingDown = false
    }
  })().finally(() => {
    shutdownPromise = null
  })
  return shutdownPromise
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
