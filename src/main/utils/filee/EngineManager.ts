// info Filee 引擎（可选插件）管理器
// info 职责：引擎清单查询 + 后台安装（stderr 逐行 JSON 进度）+ 取消 + 移除
// info 引擎目录由 Filee 内核固定在系统数据目录，本模块只驱动 CLI，不自行拼装引擎路径

import { spawn, type ChildProcess } from 'node:child_process'

import { aiLogger } from '../logger'
import { applyFfmpegRuntimePaths } from '../node/ffmpegRuntimeApply'
import { resolveFileeCliPath } from './CliManager'
import { buildEngineInstallArgs, buildEngineRemoveArgs, buildEnginesArgs } from './cliArgs'
import { buildFileeCliEnv } from './cliEnv'
import { runCliProcess } from './cliProcess'
import { parseEngineListJson, parseEngineStreamLine } from './engineParse'
import { runFfmpegInstallVerification } from './ffmpegEngineVerify'
import { clearFfmpegInstallError } from './ffmpegInstallError'
import type {
  FileeEngineInstallProgress,
  FileeEnginesSnapshot,
} from './types'

export { parseEngineListJson, parseEngineStreamLine } from './engineParse'
export type { FileeEngineStreamEvent } from './engineParse'

// info 引擎清单查询超时
const ENGINES_TIMEOUT_MS = 60_000

// info 引擎移除超时
const ENGINE_REMOVE_TIMEOUT_MS = 5 * 60_000

// info 安装中引擎进程表
const installProcesses = new Map<string, ChildProcess>()

// info 安装进度表
const installProgress = new Map<string, FileeEngineInstallProgress>()

// info 安装错误表
const installErrors = new Map<string, string>()

// info 主动取消标记（取消导致的非零退出不记为错误）
const cancelledEngines = new Set<string>()

// info 查询引擎快照（清单 + 安装中进度 + 最近错误）
export async function getFileeEnginesSnapshot(): Promise<FileeEnginesSnapshot> {
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    throw new Error('filee-cli 未安装，无法查询引擎')
  }
  const result = await runCliProcess(cliPath, buildEnginesArgs(), { timeoutMs: ENGINES_TIMEOUT_MS })
  const parsed = parseEngineListJson(result.stdout)
  if (!parsed) {
    throw new Error('解析引擎清单失败')
  }
  return {
    platform: parsed.platform,
    engines: parsed.engines,
    installing: pickInstalling(),
    error: pickError(),
  }
}

// info 启动引擎后台安装（同一时刻仅允许一个引擎安装）
export function startFileeEngineInstall(engineId: string): void {
  if (installProcesses.size > 0) {
    throw new Error('已有引擎正在安装，请等待完成')
  }
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    throw new Error('filee-cli 未安装，无法安装引擎')
  }
  installErrors.delete(engineId)
  cancelledEngines.delete(engineId)
  if (engineId === 'ffmpeg') {
    clearFfmpegInstallError()
  }
  installProgress.set(engineId, {
    engineId,
    stage: 'downloading',
    fraction: 0,
    bytesDone: 0,
    bytesTotal: 0,
  })
  const child = spawn(cliPath, buildEngineInstallArgs(engineId), {
    windowsHide: true,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: buildFileeCliEnv(),
  })
  installProcesses.set(engineId, child)
  consumeEngineStream(child, engineId)
  child.on('error', (error) => {
    installProcesses.delete(engineId)
    installProgress.delete(engineId)
    installErrors.set(engineId, error.message)
    aiLogger.error(`[filee] engine install ${engineId} spawn error:`, error)
  })
  child.on('close', (code) => {
    installProcesses.delete(engineId)
    installProgress.delete(engineId)
    if (code !== 0 && !cancelledEngines.has(engineId)) {
      // info 已解析到 CLI 失败终态时保留真实原因，避免被退出码覆盖
      if (!installErrors.has(engineId)) {
        installErrors.set(engineId, `引擎安装失败（退出码 ${code ?? -1}）`)
      }
    } else if (engineId === 'ffmpeg' && code === 0 && !installErrors.has(engineId)) {
      clearFfmpegInstallError()
      void runFfmpegInstallVerification({
        removeEngine: removeFileeEngine,
        hooks: {
          setProgress: (progress) => installProgress.set(engineId, progress),
          clearProgress: () => installProgress.delete(engineId),
          setError: (message) => installErrors.set(engineId, message),
          logInfo: (message) => aiLogger.info(message),
          logWarn: (message) => aiLogger.warn(message),
        },
      })
    }
    cancelledEngines.delete(engineId)
  })
}

// info 取消引擎安装（杀进程，状态回落未安装）
export function cancelFileeEngineInstall(engineId: string): boolean {
  const child = installProcesses.get(engineId)
  if (!child) return false
  cancelledEngines.add(engineId)
  installProcesses.delete(engineId)
  installProgress.delete(engineId)
  try {
    child.kill()
  } catch (error) {
    aiLogger.warn(`[filee] engine install ${engineId} kill failed:`, error)
  }
  return true
}

// info 移除引擎（等待 CLI 完成）
export async function removeFileeEngine(engineId: string): Promise<void> {
  if (installProcesses.has(engineId)) {
    throw new Error('该引擎正在安装，请先取消')
  }
  const cliPath = resolveFileeCliPath()
  if (!cliPath) {
    throw new Error('filee-cli 未安装，无法移除引擎')
  }
  const result = await runCliProcess(cliPath, buildEngineRemoveArgs(engineId), {
    timeoutMs: ENGINE_REMOVE_TIMEOUT_MS,
  })
  if (result.code !== 0) {
    throw new Error(`引擎移除失败（退出码 ${result.code}）：${result.stderr.slice(-300)}`)
  }
  installErrors.delete(engineId)
  // info ffmpeg 引擎移除后刷新全局路径（回落到系统 ffmpeg 或裸命令名）
  if (engineId === 'ffmpeg') {
    applyFfmpegRuntimePaths()
  }
}

// info 应用退出前收割全部引擎安装子进程
export function killAllFileeEngineProcesses(): void {
  for (const [engineId, child] of installProcesses) {
    try {
      child.kill()
    } catch (error) {
      aiLogger.warn(`[filee] kill engine install ${engineId} failed:`, error)
    }
  }
  installProcesses.clear()
  installProgress.clear()
  installErrors.clear()
  cancelledEngines.clear()
}

// info 消费引擎子进程输出（stdout/stderr 逐行解析，持续消费防 pipe 阻塞）
function consumeEngineStream(child: ChildProcess, engineId: string): void {
  const attach = (stream: NodeJS.ReadableStream | null, isStderr: boolean): void => {
    if (!stream) return
    let buffer = ''
    stream.on('data', (chunk: Buffer) => {
      buffer += chunk.toString()
      let newlineIndex = buffer.indexOf('\n')
      while (newlineIndex >= 0) {
        const line = buffer.slice(0, newlineIndex)
        buffer = buffer.slice(newlineIndex + 1)
        handleEngineLine(line, engineId, isStderr)
        newlineIndex = buffer.indexOf('\n')
      }
    })
    stream.on('end', () => {
      if (buffer.trim()) {
        handleEngineLine(buffer, engineId, isStderr)
      }
      buffer = ''
    })
  }
  attach(child.stdout, false)
  attach(child.stderr, true)
}

// info 处理单行引擎输出
function handleEngineLine(line: string, engineId: string, isStderr: boolean): void {
  const event = parseEngineStreamLine(line)
  if (!event) {
    if (isStderr && line.trim()) {
      aiLogger.info(`[filee][engine:${engineId}] ${line.trim().slice(0, 300)}`)
    }
    return
  }
  if (event.type === 'failed') {
    installProgress.delete(engineId)
    installErrors.set(engineId, event.message ?? '引擎安装失败')
    return
  }
  if (event.type === 'cancelled') {
    installProgress.delete(engineId)
    // info CLI 自身取消也视为主动终止，避免退出码被误记为失败
    cancelledEngines.add(engineId)
    return
  }
  if (event.type === 'progress') {
    installProgress.set(event.progress.engineId || engineId, event.progress)
    return
  }
  if (event.type === 'installed') {
    installProgress.delete(engineId)
    installErrors.delete(engineId)
    // info ffmpeg 引擎安装完成：立即刷新 fluent-ffmpeg 全局路径，避免仍用启动时的兜底命令名
    if (engineId === 'ffmpeg') {
      const applied = applyFfmpegRuntimePaths()
      aiLogger.info(`[filee] ffmpeg runtime refreshed: ${applied.ffmpegPath}`)
    }
    aiLogger.info(`[filee] engine ${engineId} installed${event.version ? ` v${event.version}` : ''}`)
  }
}

// info 取当前安装中进度（同一时刻仅一个）
function pickInstalling(): FileeEngineInstallProgress | null {
  for (const progress of installProgress.values()) {
    return progress
  }
  return null
}

// info 取最近一次引擎错误
function pickError(): string | undefined {
  for (const message of installErrors.values()) {
    return message
  }
  return undefined
}
