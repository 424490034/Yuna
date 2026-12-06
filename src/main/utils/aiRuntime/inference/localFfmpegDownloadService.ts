// info 本地模型 FFmpeg 运行时下载服务
// info 固定版本直链下载 → SHA-256 校验 → 解压 → 功能校验 → 落就绪标记，并刷新全局 ffmpeg 路径

import fs from 'node:fs'
import path from 'node:path'

import {
  FFMPEG_RUNTIME_VERSION,
  resolveLocalFfmpegSpec,
  type LocalFfmpegSpec,
} from '../../../../shared/ide/localFfmpegRuntime'
import { FFMPEG_RUNTIME_DIR } from './localModelPaths'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { downloadToFile, type DownloadProgressInfo } from './resilientDownload'
import { createDownloadGroup, withDownloadGroup } from '../downloadCenter/downloadGroup'
import { verifyFileSha256 } from '../../filee/vendor/sha256'
import { applyFfmpegRuntimePaths } from '../../node/ffmpegRuntimeApply'
import { setLocalModelFfmpegRoot } from '../../node/ffmpegResolver'
import type { FfmpegRuntime } from '../../node/ffmpegResolver'
import {
  verifyFfmpegBinaries,
  type FfmpegBinariesVerification,
} from '../../node/ffmpegVerification'
import { aiLogger } from '../../logger'
import {
  buildLocalFfmpegUrls,
  directoryBytes,
  extractFfmpegArchive,
  ffmpegBinaryName,
  findFfmpegBinary,
} from './localFfmpegArtifacts'

/** 就绪标记文件名 */
const READY_MARKER = '.ready.json'

/** 就绪标记结构 */
interface LocalFfmpegMarker {
  /** 构建标识 */
  version: string
  /** 平台标识 */
  key: string
  /** 写入时间 */
  downloadedAt: string
  /** 安装目录字节数 */
  bytes: number
}

/** 归档下载函数（仅依赖写入目标文件与进度回调） */
export type LocalFfmpegDownloadFn = (options: {
  /** 候选下载地址 */
  urls: readonly string[]
  /** 本地目标路径 */
  dest: string
  /** 取消信号 */
  signal?: AbortSignal
  /** 最小字节数 */
  minBytes?: number
  /** 进度回调 */
  onProgress?: (progress: DownloadProgressInfo) => void
  /** 下载来源 */
  source?: 'ide.local-model.ffmpeg'
  /** 必须经下载中心 */
  requireDownloadCenter?: boolean
}) => Promise<unknown>

/** 可注入依赖（测试覆盖下载/校验/解压/校验器） */
export interface LocalFfmpegDownloadDeps {
  /** 归档下载实现 */
  download?: LocalFfmpegDownloadFn
  /** 摘要校验实现 */
  verifySha256?: (filePath: string, expected: string) => Promise<boolean>
  /** 二进制校验实现 */
  verifyBinaries?: (params: { runtime: FfmpegRuntime }) => Promise<FfmpegBinariesVerification>
  /** 解压实现 */
  extract?: (archivePath: string, destDir: string, signal: AbortSignal) => Promise<void>
  /** 平台资产解析 */
  resolveSpec?: () => LocalFfmpegSpec | null
  /** 运行时根目录 */
  rootDir?: () => string
  /** 下载完成后刷新全局路径 */
  applyRuntime?: () => void
}

/** FFmpeg 运行时下载服务 */
export class LocalFfmpegDownloadService extends LocalModelDownloadService {
  protected readonly kind = 'ffmpeg' as const

  /** 可注入依赖 */
  readonly #deps: Required<LocalFfmpegDownloadDeps>

  constructor(deps: LocalFfmpegDownloadDeps = {}) {
    super()
    this.#deps = {
      download: deps.download ?? downloadToFile,
      verifySha256: deps.verifySha256 ?? verifyFileSha256,
      verifyBinaries:
        deps.verifyBinaries ??
        ((params) => verifyFfmpegBinaries({ runtime: params.runtime, functionalProbe: true })),
      extract: deps.extract ?? extractFfmpegArchive,
      resolveSpec: deps.resolveSpec ?? (() => resolveLocalFfmpegSpec(process.platform, process.arch)),
      rootDir: deps.rootDir ?? (() => FFMPEG_RUNTIME_DIR),
      applyRuntime:
        deps.applyRuntime ??
        (() => {
          setLocalModelFfmpegRoot(this.#deps.rootDir())
          applyFfmpegRuntimePaths()
        }),
    }
  }

  /** 版本目录 */
  #versionDir(): string {
    return path.join(this.#deps.rootDir(), FFMPEG_RUNTIME_VERSION)
  }

  /** 二进制目录 */
  #binDir(): string {
    return path.join(this.#versionDir(), 'bin')
  }

  /** 平台是否支持（有对应资产即可） */
  protected isPlatformSupported(): boolean {
    return this.#deps.resolveSpec() !== null
  }

  /** 读取就绪标记 */
  #readMarker(): LocalFfmpegMarker | null {
    try {
      const raw = fs.readFileSync(path.join(this.#versionDir(), READY_MARKER), 'utf-8')
      const parsed = JSON.parse(raw) as LocalFfmpegMarker
      return parsed && typeof parsed.version === 'string' ? parsed : null
    } catch {
      return null
    }
  }

  /** 就绪判定：标记版本/平台匹配且两个二进制存在 */
  protected isReady(): boolean {
    const marker = this.#readMarker()
    if (!marker || marker.version !== FFMPEG_RUNTIME_VERSION) return false
    const spec = this.#deps.resolveSpec()
    if (spec && marker.key !== spec.key) return false
    return (
      fs.existsSync(path.join(this.#binDir(), ffmpegBinaryName('ffmpeg'))) &&
      fs.existsSync(path.join(this.#binDir(), ffmpegBinaryName('ffprobe')))
    )
  }

  /** 下载并安装 FFmpeg 运行时 */
  protected async performDownload(signal: AbortSignal): Promise<void> {
    const spec = this.#deps.resolveSpec()
    if (!spec) {
      throw new Error(`当前平台不支持下载 FFmpeg：${process.platform} ${process.arch}`)
    }
    const versionDir = this.#versionDir()
    const archivesDir = path.join(versionDir, 'archives')
    const extractDir = path.join(versionDir, 'extract')
    const binDir = this.#binDir()
    fs.rmSync(versionDir, { recursive: true, force: true })
    fs.mkdirSync(archivesDir, { recursive: true })
    fs.mkdirSync(extractDir, { recursive: true })
    fs.mkdirSync(binDir, { recursive: true })

    // 本次 FFmpeg 下载批次
    const group = createDownloadGroup({
      kind: 'local-model',
      source: 'ide.local-model.ffmpeg',
      title: 'FFmpeg 组件下载',
    })
    /** 已完成归档的字节数（用于总进度） */
    let completedBytes = 0
    for (let index = 0; index < spec.archives.length; index += 1) {
      const archive = spec.archives[index]
      const dest = path.join(archivesDir, archive.fileName)
      await withDownloadGroup(group, () =>
        this.#deps.download({
          urls: buildLocalFfmpegUrls(archive),
          dest,
          signal,
          minBytes: archive.minBytes,
          source: 'ide.local-model.ffmpeg',
          requireDownloadCenter: true,
          onProgress: (progress) => {
            this.onProgress({
              status: 'downloading',
              percent: Math.min(99, Math.floor((index * 100 + progress.percent) / spec.archives.length)),
              loaded: completedBytes + progress.loaded,
              ...(progress.total !== undefined ? { total: progress.total } : {}),
              ...(progress.bytesPerSecond !== undefined ? { bytesPerSecond: progress.bytesPerSecond } : {}),
              ...(progress.etaSeconds !== undefined ? { etaSeconds: progress.etaSeconds } : {}),
              file: archive.fileName,
            })
          },
        }),
      )
      const matched = await this.#deps.verifySha256(dest, archive.sha256)
      if (!matched) {
        throw new Error(`校验失败：${archive.fileName} 的 SHA-256 与固定摘要不一致`)
      }
      completedBytes += fs.statSync(dest).size
      await this.#deps.extract(dest, extractDir, signal)
    }

    const ffmpegSource = findFfmpegBinary(extractDir, ffmpegBinaryName('ffmpeg'))
    const ffprobeSource = findFfmpegBinary(extractDir, ffmpegBinaryName('ffprobe'))
    if (!ffmpegSource || !ffprobeSource) {
      throw new Error('解压结果缺少 ffmpeg 或 ffprobe')
    }
    const ffmpegPath = path.join(binDir, ffmpegBinaryName('ffmpeg'))
    const ffprobePath = path.join(binDir, ffmpegBinaryName('ffprobe'))
    fs.copyFileSync(ffmpegSource, ffmpegPath)
    fs.copyFileSync(ffprobeSource, ffprobePath)
    if (process.platform !== 'win32') {
      fs.chmodSync(ffmpegPath, 0o755)
      fs.chmodSync(ffprobePath, 0o755)
    }

    const verification = await this.#deps.verifyBinaries({
      runtime: { ffmpegPath, ffprobePath, available: true, source: 'local-model' },
    })
    if (verification.status === 'failed') {
      throw new Error(verification.message)
    }

    const marker: LocalFfmpegMarker = {
      version: FFMPEG_RUNTIME_VERSION,
      key: spec.key,
      downloadedAt: new Date().toISOString(),
      bytes: directoryBytes(binDir),
    }
    fs.writeFileSync(path.join(versionDir, READY_MARKER), JSON.stringify(marker), 'utf-8')
    fs.rmSync(archivesDir, { recursive: true, force: true })
    fs.rmSync(extractDir, { recursive: true, force: true })
    this.#deps.applyRuntime()
    aiLogger.info(`[local-model] ffmpeg ${FFMPEG_RUNTIME_VERSION} (${spec.key}) ready`)
  }

  /** 删除已安装的 FFmpeg 运行时并刷新全局路径 */
  async remove(): Promise<{ removed: boolean }> {
    const versionDir = this.#versionDir()
    const existed = fs.existsSync(versionDir)
    fs.rmSync(versionDir, { recursive: true, force: true })
    this.#deps.applyRuntime()
    return { removed: existed }
  }

  /** 下载失败清理半成品（避免残缺目录被判为就绪） */
  protected override async cleanupAfterError(): Promise<void> {
    fs.rmSync(this.#versionDir(), { recursive: true, force: true })
  }
}

/** 进程级 FFmpeg 运行时下载服务 */
export const localFfmpegDownloadService = new LocalFfmpegDownloadService()
