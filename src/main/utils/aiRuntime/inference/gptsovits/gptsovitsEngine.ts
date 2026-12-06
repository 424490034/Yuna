// info GPT-SoVITS 引擎安装与定位
// info 引擎为预编译整合包分片，下载后校验 sha256 并解压到用户目录

import fsp from 'node:fs/promises'
import path from 'node:path'

import type { GptSovitsDownloadState } from '../../../../../shared/ide/gptsovits'
import {
  downloadAndExtractEngine,
  fetchEngineManifest,
  setEnginePhase,
  writeEngineMarker,
} from './gptsovitsEngineDownload'
import { resolveGptSovitsDownloadBases, resolveGptSovitsEngineDir } from './gptsovitsSettings'
import { createDownloadGroup, withDownloadGroup } from '../../downloadCenter/downloadGroup'

/** 完成标记文件名 */
const MARKER_NAME = '.complete.json'

/** 引擎定位结果 */
export interface GptSovitsEngineInfo {
  /** 引擎目录 */
  dir: string
  /** 是否已安装 */
  installed: boolean
  /** 版本 */
  version: string | null
  /** python 可执行文件 */
  pythonPath: string
  /** 仓库根目录 */
  repoPath: string
  /** 内置服务脚本路径（由调用方补齐） */
  serverScript: string
  /** 是否缺少完成标记但有 python */
  incomplete: boolean
}

/** 全局下载状态 */
export const gptSovitsDownloadState: GptSovitsDownloadState = {
  phase: 'idle',
  index: 0,
  parts: 0,
  bytesDone: 0,
  bytesTotal: 0,
  speed: 0,
  etaSeconds: undefined,
  message: '',
  error: '',
}

/** 重置下载状态 */
export function resetGptSovitsDownloadState(): void {
  Object.assign(gptSovitsDownloadState, {
    phase: 'idle',
    index: 0,
    parts: 0,
    bytesDone: 0,
    bytesTotal: 0,
    speed: 0,
    etaSeconds: undefined,
    message: '',
    error: '',
  })
}

/** 定位引擎目录 */
export async function inspectGptSovitsEngine(engineDir?: string): Promise<GptSovitsEngineInfo> {
  const dir = engineDir || resolveGptSovitsEngineDir()
  const info: GptSovitsEngineInfo = {
    dir,
    installed: false,
    version: null,
    pythonPath: path.join(dir, 'runtime', process.platform === 'win32' ? 'python.exe' : 'bin/python3'),
    repoPath: dir,
    serverScript: '',
    incomplete: false,
  }
  let hasPython = false
  try {
    hasPython = (await fsp.stat(info.pythonPath)).isFile()
  } catch {
    hasPython = false
  }
  try {
    const raw = await fsp.readFile(path.join(dir, MARKER_NAME), 'utf8')
    const meta = JSON.parse(raw) as { version?: unknown }
    info.version = typeof meta.version === 'string' ? meta.version : null
    info.installed = hasPython
  } catch {
    info.incomplete = hasPython
  }
  return info
}

/** 下载并安装引擎 */
export async function installGptSovitsEngine(params?: {
  engineDir?: string
  bases?: string[]
  signal?: AbortSignal
}): Promise<GptSovitsEngineInfo> {
  const dir = params?.engineDir || resolveGptSovitsEngineDir()
  const bases = params?.bases && params.bases.length > 0 ? params.bases : resolveGptSovitsDownloadBases()
  resetGptSovitsDownloadState()
  // 本次引擎安装的下载批次
  const group = createDownloadGroup({
    kind: 'gptsovits.engine',
    source: 'ide.gptsovits.engine',
    title: 'GPT-SoVITS 引擎安装',
  })
  try {
    await withDownloadGroup(group, async () => {
      await fsp.mkdir(dir, { recursive: true })
      setEnginePhase(gptSovitsDownloadState, 'manifest', '获取安装清单')
      const { manifest, base } = await fetchEngineManifest(bases, params?.signal)
      await downloadAndExtractEngine({
        manifest,
        base,
        dir,
        state: gptSovitsDownloadState,
        ...(params?.signal ? { signal: params.signal } : {}),
      })
      await writeEngineMarker(dir, manifest)
    })
    setEnginePhase(gptSovitsDownloadState, 'done', '引擎安装完成')
    return inspectGptSovitsEngine(dir)
  } catch (error) {
    gptSovitsDownloadState.error = error instanceof Error ? error.message : String(error)
    setEnginePhase(gptSovitsDownloadState, 'error', gptSovitsDownloadState.error)
    throw error
  }
}
