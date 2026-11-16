// info GPT-SoVITS 本地模型服务
// info 复用本地模型状态机，负责引擎安装、就绪判定与清理

import fs from 'node:fs'

import { LocalModelDownloadService } from '../LocalModelDownloadService'
import {
  gptSovitsDownloadState,
  inspectGptSovitsEngine,
  installGptSovitsEngine,
} from './gptsovitsEngine'
import { shutdownGptSovitsServer } from './gptsovitsServer'
import {
  getGptSovitsSettings,
  resolveGptSovitsEngineDir,
  updateGptSovitsSettings,
} from './gptsovitsSettings'
import { getDefaultGptSovitsVoice } from './gptsovitsVoices'

/**
 * GPT-SoVITS 本地模型服务
 */
class GptSovitsService extends LocalModelDownloadService {
  protected readonly kind = 'tts' as const

  /** 引擎是否安装 */
  protected isReady(): boolean {
    return Boolean(this.engineInstalledSnapshot())
  }

  /** 快速读取引擎安装态（同步） */
  private engineInstalledSnapshot(): boolean {
    const settings = getGptSovitsSettings()
    const dir = resolveGptSovitsEngineDir()
    const python =
      settings.pythonPath ||
      `${dir}/runtime/${process.platform === 'win32' ? 'python.exe' : 'bin/python3'}`
    return fs.existsSync(python)
  }

  /** 下载即安装引擎（定时同步全局安装进度） */
  protected async performDownload(signal: AbortSignal): Promise<void> {
    const engineDir = resolveGptSovitsEngineDir()
    const timer = setInterval(() => {
      const total = gptSovitsDownloadState.bytesTotal
      const percent = total > 0 ? Math.min(99, Math.round((gptSovitsDownloadState.bytesDone / total) * 100)) : 0
      this.onProgress({
        status: 'downloading',
        percent,
        loaded: gptSovitsDownloadState.bytesDone,
        total: gptSovitsDownloadState.bytesTotal,
        bytesPerSecond: gptSovitsDownloadState.speed,
        etaSeconds: gptSovitsDownloadState.etaSeconds,
        file: gptSovitsDownloadState.message,
      })
    }, 800)
    try {
      await installGptSovitsEngine({ engineDir, signal })
    } finally {
      clearInterval(timer)
    }
    if (signal.aborted) {
      throw new Error('download cancelled')
    }
    this.onProgress({ status: 'ready', percent: 100 })
  }

  /** 读取引擎安装进度 */
  getProgressInfo(): ReturnType<LocalModelDownloadService['getProgressInfo']> {
    if (this.getStatus() !== 'downloading') return null
    return {
      status: gptSovitsDownloadState.phase,
      percent: this.getProgress(),
      loaded: gptSovitsDownloadState.bytesDone,
      total: gptSovitsDownloadState.bytesTotal,
      bytesPerSecond: gptSovitsDownloadState.speed,
      etaSeconds: gptSovitsDownloadState.etaSeconds,
      file: gptSovitsDownloadState.message,
    }
  }

  /** 清理 GPT-SoVITS（默认目录删除引擎；用户自选目录只停服务） */
  async remove(): Promise<{ removed: boolean }> {
    await shutdownGptSovitsServer()
    const settings = getGptSovitsSettings()
    const dir = resolveGptSovitsEngineDir()
    if (settings.engineDir) {
      updateGptSovitsSettings({ engineDir: '' })
      return { removed: true }
    }
    try {
      await fs.promises.rm(dir, { recursive: true, force: true })
      return { removed: true }
    } catch {
      return { removed: false }
    }
  }
}

/** 单例 */
export const gptSovitsService = new GptSovitsService()

/** 引擎是否就绪（供状态查询） */
export async function isGptSovitsEngineReady(): Promise<boolean> {
  const settings = getGptSovitsSettings()
  if (settings.pythonPath && fs.existsSync(settings.pythonPath)) {
    return true
  }
  const info = await inspectGptSovitsEngine(resolveGptSovitsEngineDir())
  return info.installed
}

/** 合成能力是否可用（引擎 + 默认音色完整） */
export async function isGptSovitsTtsReady(): Promise<boolean> {
  if (!(await isGptSovitsEngineReady())) return false
  const voice = await getDefaultGptSovitsVoice()
  return Boolean(voice)
}
