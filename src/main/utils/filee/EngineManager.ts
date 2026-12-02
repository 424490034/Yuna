// info Filee 引擎管理
// info 负责清单查询、应用侧安装（经下载中心）、取消与移除

import { aiLogger } from '../logger'
import { resolveFileeCliPath } from './CliManager'
import { buildEngineRemoveArgs, buildEnginesArgs } from './cliArgs'
import { runCliProcess } from './cliProcess'
import { parseEngineListJson } from './engineParse'
import { cancelFileeEngineInstall as cancelInstaller, installFileeEngine } from './engineInstaller'
import type { FileeEngineInstallProgress, FileeEnginesSnapshot } from './types'

export { parseEngineListJson, parseEngineStreamLine } from './engineParse'
export type { FileeEngineStreamEvent } from './engineParse'

/** 清单查询超时（毫秒） */
const ENGINES_TIMEOUT_MS = 60_000

/** 引擎移除超时（毫秒） */
const ENGINE_REMOVE_TIMEOUT_MS = 5 * 60_000

/** 安装进度 */
const installProgress = new Map<string, FileeEngineInstallProgress>()

/** 安装错误 */
const installErrors = new Map<string, string>()

/** 已取消的引擎 */
const cancelledEngines = new Set<string>()

/** 在途安装控制器 */
const installControllers = new Map<string, AbortController>()

// info 查询引擎清单：清单 + 安装中进度 + 错误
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
    engines: parsed.engines.filter((engine) => engine.id !== 'ffmpeg' || engine.status !== 'notinstalled'),
    installing: pickInstalling(),
    error: pickError(),
  }
}

// info 启动引擎安装（同一时间仅允许一个）
export function startFileeEngineInstall(engineId: string): void {
  if (engineId === 'ffmpeg') {
    throw new Error('FFmpeg 由本地模型管理，请在「设置 → 本地模型」下载')
  }
  if (installProgress.size > 0) {
    throw new Error('其他引擎正在安装，请等待完成')
  }
  installErrors.delete(engineId)
  cancelledEngines.delete(engineId)
  installProgress.set(engineId, {
    engineId,
    stage: 'downloading',
    fraction: 0,
    bytesDone: 0,
    bytesTotal: 0,
  })
  const controller = new AbortController()
  installControllers.set(engineId, controller)
  void installFileeEngine(
    engineId,
    (progress) => {
      installProgress.set(engineId, progress)
    },
    controller.signal,
  )
    .then(() => {
      installErrors.delete(engineId)
      aiLogger.info(`[filee] engine ${engineId} installed via download center`)
    })
    .catch((error: unknown) => {
      if (!cancelledEngines.has(engineId)) {
        installErrors.set(engineId, error instanceof Error ? error.message : String(error))
      }
      aiLogger.error(`[filee] engine install ${engineId} failed`, error)
    })
    .finally(() => {
      installControllers.delete(engineId)
      installProgress.delete(engineId)
      cancelledEngines.delete(engineId)
    })
}

// info 取消引擎安装
export function cancelFileeEngineInstall(engineId: string): boolean {
  if (!installControllers.has(engineId)) return false
  cancelledEngines.add(engineId)
  installProgress.delete(engineId)
  cancelInstaller(engineId)
  return true
}

// info 移除引擎（等待 CLI 完成）
export async function removeFileeEngine(engineId: string): Promise<void> {
  if (installControllers.has(engineId)) {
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
}

// info 应用退出前取消全部在途安装
export function killAllFileeEngineProcesses(): void {
  for (const engineId of installControllers.keys()) {
    cancelledEngines.add(engineId)
    cancelInstaller(engineId)
  }
  installControllers.clear()
  installProgress.clear()
  installErrors.clear()
  cancelledEngines.clear()
}

// info 获取当前安装进度（同一时间仅一个）
function pickInstalling(): FileeEngineInstallProgress | null {
  for (const progress of installProgress.values()) {
    return progress
  }
  return null
}

// info 获取最近一个错误
function pickError(): string | undefined {
  for (const message of installErrors.values()) {
    return message
  }
  return undefined
}
