// info Filee CLI 管理器
// info 职责：安装状态机（not_installed/downloading/ready/error）+ 下载流程编排 + 已安装检测
// info 状态查询纯读磁盘，下载非阻塞后台执行（下载细节见 CliDownloader）

import fs from 'node:fs'

import { aiLogger } from '../logger'
import {
  fileeBundledCliPath,
  fileeCliPath,
  getFileeAppDir,
  getFileeRootDir,
  isFileeCliReady,
  detectUserInstalledFilee,
  removeFileeRuntime,
} from './paths'
import { runFileeDownload } from './CliDownloader'
import { createDownloadGroup, withDownloadGroup } from '../aiRuntime/downloadCenter/downloadGroup'
import { FILEE_VERSION } from './types'
import type { FileeCliSnapshot, FileeDownloadProgress } from './types'

// info 下载中进度（内存态，跨重启丢失无碍）
let downloadProgress: FileeDownloadProgress | null = null

// info 最近一次错误（内存态）
let lastError: string | null = null

// info 下载取消信号
let abortController: AbortController | null = null

// info 当前是否处于下载中（防并发重入）
let downloading = false

// info 下载代际标记：remove 后旧下载流程不再落盘写状态（防删除后写回竞态）
let downloadGeneration = 0

// info 获取当前安装状态快照
export function getFileeCliSnapshot(): FileeCliSnapshot {
  const installDir = getFileeRootDir()
  if (downloading) {
    return {
      status: 'downloading',
      installDir,
      progress: downloadProgress ?? { loaded: 0, percent: 0, phase: 'download' },
    }
  }
  if (lastError && !isFileeCliReady()) {
    return { status: 'error', installDir, error: lastError }
  }
  if (isFileeCliReady()) {
    return {
      status: 'ready',
      source: 'bundled-download',
      version: FILEE_VERSION,
      cliPath: fileeCliPath(),
      installDir,
    }
  }
  // info 打包内置 CLI 兜底（安装包 extraResources；优先级低于 userData 下载目录）
  const bundled = fileeBundledCliPath()
  if (bundled && fs.existsSync(bundled)) {
    return { status: 'ready', source: 'bundled-app', version: FILEE_VERSION, cliPath: bundled, installDir }
  }
  // info 未安装：探测用户自装 Filee
  const detected = detectUserInstalledFilee()
  if (detected) {
    return { status: 'ready', source: 'user-installed', cliPath: detected, installDir }
  }
  return { status: 'not_installed', installDir }
}

// info 当前可用的 CLI 路径（就绪返回路径，未就绪返回 null）
export function resolveFileeCliPath(): string | null {
  const snap = getFileeCliSnapshot()
  return snap.status === 'ready' ? (snap.cliPath ?? null) : null
}

// info 取消下载
export function cancelFileeDownload(): void {
  abortController?.abort()
}

// info 删除已下载的 Filee 运行时（重置）
export function removeFileeCli(): void {
  cancelFileeDownload()
  // info 代际 +1 使进行中的旧下载流程在各落盘步骤前自检失效
  downloadGeneration += 1
  downloading = false
  downloadProgress = null
  lastError = null
  removeFileeRuntime()
}

// info 启动后台下载（非阻塞；完成后自动解压并写版本标记）
export function startFileeDownload(): FileeCliSnapshot {
  if (downloading) return getFileeCliSnapshot()
  if (isFileeCliReady()) return getFileeCliSnapshot()
  downloading = true
  lastError = null
  const generation = downloadGeneration
  abortController = new AbortController()
  void runDownload(abortController.signal, generation)
    .catch((error: unknown) => {
      lastError = error instanceof Error ? error.message : String(error)
      aiLogger.error('[filee] download failed:', error)
    })
    .finally(() => {
      downloading = false
      downloadProgress = null
      abortController = null
    })
  return getFileeCliSnapshot()
}

// info 下载流程编排（代际失效检查 + 进度回写 + 失效清理）
async function runDownload(signal: AbortSignal, generation: number): Promise<void> {
  // 本次 CLI 安装的下载批次
  const group = createDownloadGroup({
    kind: 'filee.cli',
    source: 'ide.filee.cli',
    title: '转换 CLI 安装',
  })
  await withDownloadGroup(group, () =>
    runFileeDownload(signal, {
      isStale: () => generation !== downloadGeneration,
      setProgress: (progress) => {
        downloadProgress = progress
      },
      onStale: () => {
        // info 下载期间被 remove：清理刚解压的产物，不再写状态
        fs.rmSync(getFileeAppDir(), { recursive: true, force: true })
      },
    }),
  )
}
