// info 本地语音模型下载服务基类
// info 统一下载即加载、就绪标记、权重目录检测与删除流程，子类只提供模型选择与 pipeline 加载

import fs from 'node:fs'
import path from 'node:path'

import {
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels'
import { LocalModelDownloadService } from './LocalModelDownloadService'
import { ensureDirectoryPath } from './ensureDirectoryPath'
import { clearResumeParts } from './resilientDownload'
import { disposeVoicePipelines, type VoiceProgressHandler } from './localVoicePipeline'
import { createDownloadGroup, withDownloadGroup } from '../downloadCenter/downloadGroup'
import { clearExternalModel } from './localModelExternalImport'

// info 下载目标
export interface VoiceDownloadTarget {
  /** 当前选择模型的标识 */
  modelId: string
  /** 主仓库 */
  repo: string
  /** 伴随仓库（如声码器） */
  companionRepo?: string
}

// info 就绪标记内容
export interface VoiceReadyMarker {
  /** 模型标识 */
  modelId: string
  /** 下载仓库（用于识别同 id 仓库升级；旧标记可缺省） */
  repo?: string
  /** 完成时间 */
  downloadedAt: string
  /** 目录字节数 */
  bytes: number
}

// info 就绪标记文件名（兼容旧布局）
const READY_MARKER = '.ready.json'

// info 按模型就绪标记目录
const MODEL_READY_DIR = '.ready'

// info 拼接仓库在缓存目录中的候选路径（兼容新旧缓存布局）
function repoDirCandidates(modelsDir: string, repo: string): string[] {
  return [
    path.join(modelsDir, ...repo.split('/')),
    path.join(modelsDir, `models--${repo.replace('/', '--')}`),
  ]
}

// info 递归判断目录是否包含文件
async function hasAnyFile(dir: string): Promise<boolean> {
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (await hasAnyFile(full)) return true
    } else if (entry.isFile()) {
      return true
    }
  }
  return false
}

// info 递归统计目录字节数
async function directorySize(dir: string): Promise<number> {
  let total = 0
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    return 0
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      total += await directorySize(full)
    } else if (entry.isFile()) {
      try {
        total += (await fs.promises.stat(full)).size
      } catch {
        // info 忽略统计期间被删除的文件
      }
    }
  }
  return total
}

// info 读取就绪标记
export async function readVoiceMarker(markerPath: string): Promise<VoiceReadyMarker | null> {
  try {
    const raw = await fs.promises.readFile(markerPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<VoiceReadyMarker>
    if (typeof parsed.modelId !== 'string') return null
    return {
      modelId: parsed.modelId,
      ...(typeof parsed.repo === 'string' ? { repo: parsed.repo } : {}),
      downloadedAt: typeof parsed.downloadedAt === 'string' ? parsed.downloadedAt : '',
      bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
    }
  } catch {
    return null
  }
}

/**
 * 语音模型下载服务基类
 * 子类负责当前选择模型与 pipeline 加载，基类负责状态机衔接与磁盘清理
 */
export abstract class LocalVoiceDownloadService extends LocalModelDownloadService {
  /** 模型缓存目录 */
  protected abstract readonly modelsDir: string

  /** 解析当前选择的下载目标 */
  protected abstract resolveTarget(): VoiceDownloadTarget

  /** 触发 pipeline 初始化（即下载） */
  protected abstract loadPipeline(
    target: VoiceDownloadTarget,
    cacheDir: string,
    progress: VoiceProgressHandler,
    signal: AbortSignal,
  ): Promise<void>

  // info 兼容旧布局的根就绪标记路径
  private markerPath(): string {
    return path.join(this.modelsDir, READY_MARKER)
  }

  // info 按模型就绪标记路径
  private modelMarkerPath(modelId: string): string {
    return path.join(this.modelsDir, MODEL_READY_DIR, `${modelId}.json`)
  }

  // info 判断目标模型权重是否存在
  protected async weightsPresent(target: VoiceDownloadTarget): Promise<boolean> {
    for (const dir of repoDirCandidates(this.modelsDir, target.repo)) {
      if (await hasAnyFile(dir)) return true
    }
    if (target.companionRepo) {
      for (const dir of repoDirCandidates(this.modelsDir, target.companionRepo)) {
        if (await hasAnyFile(dir)) return true
      }
    }
    return false
  }

  // info 指定目标是否就绪：标记模型匹配且（可选）该目标权重目录非空
  protected isTargetReady(target: VoiceDownloadTarget, requireWeights = true): boolean {
    const marker =
      readMarkerSync(this.modelMarkerPath(target.modelId)) ??
      readMarkerSync(this.markerPath())
    if (!marker || marker.modelId !== target.modelId) return false
    // info 仓库升级（同 modelId 不同 repo）时旧标记失效
    if (marker.repo && marker.repo !== target.repo) return false
    // info 新标记含 repo 且匹配时，允许自管缓存后端只认标记
    if (!requireWeights && marker.repo === target.repo) return true
    const repos = [target.repo, target.companionRepo].filter(
      (repo): repo is string => Boolean(repo),
    )
    return repos.some((repo) =>
      repoDirCandidates(this.modelsDir, repo).some((dir) => hasAnyFileSync(dir)),
    )
  }

  // info 标记存在、模型匹配且权重目录非空时视为就绪
  protected isReady(): boolean {
    return this.isTargetReady(this.resolveTarget())
  }

  protected async performDownload(signal: AbortSignal): Promise<void> {
    // 本次语音模型下载批次
    const group = createDownloadGroup({
      kind: 'local-model',
      source: this.kind === 'stt' ? 'ide.local-model.stt' : 'ide.local-model.tts',
      title: this.kind === 'stt' ? '本地 STT 模型下载' : '本地 TTS 模型下载',
    })
    await withDownloadGroup(group, async () => {
      const target = this.resolveTarget()
      // info 缓存目录历史损坏（同名文件占用目录位置）会让 mkdir 抛 ENOTDIR：下载前逐级自愈
      await ensureDirectoryPath(this.modelsDir)
      const repos = [target.repo, target.companionRepo].filter(
        (repo): repo is string => Boolean(repo),
      )
      for (const repo of repos) {
        for (const dir of repoDirCandidates(this.modelsDir, repo)) {
          // eslint-disable-next-line no-await-in-loop
          await ensureDirectoryPath(dir)
        }
      }
      // info 断点续传边车目录同样需要是目录，否则续传 fetch 初始化失败
      await ensureDirectoryPath(path.join(this.modelsDir, '.resume'))
      await this.loadPipeline(
        target,
        this.modelsDir,
        (payload) => this.onProgress(payload),
        signal,
      )
      const marker: VoiceReadyMarker = {
        modelId: target.modelId,
        repo: target.repo,
        downloadedAt: new Date().toISOString(),
        bytes: await directorySize(this.modelsDir),
      }
      const text = JSON.stringify(marker)
      await fs.promises.mkdir(path.dirname(this.modelMarkerPath(target.modelId)), { recursive: true })
      await fs.promises.writeFile(this.modelMarkerPath(target.modelId), text, 'utf8')
      await fs.promises.writeFile(this.markerPath(), text, 'utf8')
    })
  }

  protected override async cleanupAfterError(): Promise<void> {
    await this.removeTargetFiles(await this.resolveTarget())
  }

  async remove(): Promise<{ removed: boolean }> {
    const target = this.resolveTarget()
    await disposeVoicePipelines(this.kind as 'stt' | 'tts')
    // info 外部登记以仓库为键，这里按当前档位/模型解析；只注销链接与标记，保留用户目录
    const externalKey =
      this.kind === 'stt'
        ? LOCAL_STT_MODELS[target.modelId as LocalSttTier]?.repo
        : LOCAL_TTS_MODELS[target.modelId as LocalTtsModelId]?.repo
    if (externalKey && (await clearExternalModel(this.kind, externalKey))) {
      return { removed: true }
    }
    const modelMarker = readMarkerSync(this.modelMarkerPath(target.modelId))
    const marker = await readVoiceMarker(this.markerPath())
    const removed = await this.removeTargetFiles(target)
    if (modelMarker) {
      await fs.promises.rm(this.modelMarkerPath(target.modelId), { force: true })
    }
    if (marker && marker.modelId === target.modelId) {
      await fs.promises.rm(this.markerPath(), { force: true })
    }
    return {
      removed: removed || modelMarker !== null || marker?.modelId === target.modelId,
    }
  }

  // info 清除 transformers 缓存与仓库目录
  private async removeTargetFiles(target: VoiceDownloadTarget): Promise<boolean> {
    const repos = [target.repo, target.companionRepo].filter((repo): repo is string => Boolean(repo))
    let removed = false
    try {
      const { ModelRegistry } = await import('@huggingface/transformers')
      for (const repo of repos) {
        await ModelRegistry.clear_cache(repo, { cache_dir: this.modelsDir })
        removed = true
      }
    } catch {
      // info 缓存 API 不可用时回退到目录删除
    }
    for (const repo of repos) {
      for (const dir of repoDirCandidates(this.modelsDir, repo)) {
        if (fs.existsSync(dir)) {
          await fs.promises.rm(dir, { recursive: true, force: true })
          removed = true
        }
      }
    }
    // info 顺带清理续传边车目录
    await clearResumeParts(path.join(this.modelsDir, '.resume'))
    return removed
  }
}

// info 同步读取标记（状态查询为同步接口）
function readMarkerSync(markerPath: string): VoiceReadyMarker | null {
  try {
    const raw = fs.readFileSync(markerPath, 'utf8')
    const parsed = JSON.parse(raw) as Partial<VoiceReadyMarker>
    if (typeof parsed.modelId !== 'string') return null
    return {
      modelId: parsed.modelId,
      ...(typeof parsed.repo === 'string' ? { repo: parsed.repo } : {}),
      downloadedAt: typeof parsed.downloadedAt === 'string' ? parsed.downloadedAt : '',
      bytes: typeof parsed.bytes === 'number' ? parsed.bytes : 0,
    }
  } catch {
    return null
  }
}

// info 同步判断目录是否包含文件
function hasAnyFileSync(dir: string): boolean {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    if (entry.name === READY_MARKER) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (hasAnyFileSync(full)) return true
    } else if (entry.isFile()) {
      return true
    }
  }
  return false
}
