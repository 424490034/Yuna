// info 本地模型外部目录登记
// info 校验用户目录必需文件，并以目录链接方式接入现有缓存布局，不复制用户文件

import fs from 'node:fs'
import path from 'node:path'

import {
  DEFAULT_LOCAL_TTS_MODEL,
  LOCAL_STT_MODELS,
  LOCAL_TTS_MODELS,
  type LocalSttTier,
  type LocalTtsModelId,
} from '../../../../shared/ide/localVoiceModels'
import { LOCAL_MODELS } from './localModelCatalog'
import {
  EMBEDDING_MODELS_DIR,
  STT_MODELS_DIR,
  TTS_MODELS_DIR,
} from './localModelPaths'
import {
  createDirLink,
  findFiles,
  readMarkerModelId,
  removeDirLink,
  removeVoiceMarker,
  removeVoiceModelMarker,
  writeVoiceMarker,
} from './externalModelFs'
import { setExternalModelPath, getExternalModelPath } from './localModelSettings'
import type { LocalModelKind } from './LocalModelDownloadService'

/** 外部目录导入入参 */
export interface ExternalModelImportInput {
  /** 模型种类 */
  kind: LocalModelKind
  /** STT 档位（kind=stt 时需要） */
  tier?: unknown
  /** TTS 模型（kind=tts 时需要） */
  modelId?: unknown
  /** 用户选择的目录 */
  dir: string
}

/** 外部目录校验结果 */
export interface ExternalModelImportResult {
  /** 是否登记成功 */
  ok: boolean
  /** 登记后使用的目录 */
  dir?: string
  /** 缺失文件（失败时返回） */
  missing: string[]
  /** 失败原因 */
  error?: string
}

/** 模型目录规格 */
interface ExternalModelSpec {
  /** 模型键（设置存储用） */
  modelKey: string
  /** 目标仓库（无仓库为空串） */
  repo: string
  /** 必需文件名 */
  requiredFiles: string[]
  /** 必需扩展名（如 .onnx） */
  requiredExtension?: string
  /** 链接落点（空串表示直接使用外部目录） */
  linkPath: string
  /** 就绪标记目录（可选） */
  markerDir?: string;
  /** 就绪标记中的模型标识（可选，缺省用模型键） */
  markerModelId?: string;
}

/** 递归判断目录内是否存在指定扩展名文件 */
async function hasExtension(dir: string, ext: string): Promise<boolean> {
  let entries: fs.Dirent[]
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true })
  } catch {
    return false
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      if (await hasExtension(full, ext)) return true
    } else if (entry.isFile() && entry.name.toLowerCase().endsWith(ext)) {
      return true
    }
  }
  return false
}

/** 判断目录内是否包含全部必需文件 */
async function dirHasFiles(dir: string, files: readonly string[]): Promise<boolean> {
  const found = await findFiles(dir, files)
  return files.every((name) => Boolean(found[name]))
}

/** 解析实际仓库目录（兼容直接快照与缓存根目录） */
async function resolveRepoDir(
  root: string,
  repo: string,
  files: readonly string[],
): Promise<string> {
  const candidates = [
    path.join(root, ...repo.split('/')),
    path.join(root, `models--${repo.replace('/', '--')}`),
  ]
  for (const candidate of candidates) {
    if (await dirHasFiles(candidate, files)) {
      return candidate
    }
  }
  return root
}

/** 解析文件所在目录（OCR 要求所有文件同目录） */
function resolveFlatDir(found: Record<string, string>): string | null {
  const dirs = new Set(Object.values(found).map((file) => path.dirname(file)))
  return dirs.size === 1 ? [...dirs][0] : null
}

/** 解析导入规格 */
function resolveSpec(input: ExternalModelImportInput): ExternalModelSpec {
  if (input.kind === 'embedding') {
    const repo = LOCAL_MODELS.embedding.repo
    return {
      modelKey: repo,
      repo,
      requiredFiles: [LOCAL_MODELS.embedding.readyFile],
      linkPath: path.join(EMBEDDING_MODELS_DIR, ...repo.split('/')),
    }
  }
  if (input.kind === 'ocr') {
    const weights = LOCAL_MODELS.ocr.weights
    return {
      modelKey: 'ocr',
      repo: '',
      requiredFiles: [
        weights.detection.fileName,
        weights.recognition.fileName,
        LOCAL_MODELS.ocr.dictionary.fileName,
      ],
      linkPath: '',
    }
  }
  if (input.kind === 'stt') {
    const tier = typeof input.tier === 'string' ? (input.tier as LocalSttTier) : 'base'
    const spec = LOCAL_STT_MODELS[tier] ?? LOCAL_STT_MODELS.base
    return {
      modelKey: spec.repo,
      repo: spec.repo,
      requiredFiles: ['config.json'],
      requiredExtension: '.onnx',
      linkPath: path.join(STT_MODELS_DIR, ...spec.repo.split('/')),
      markerDir: STT_MODELS_DIR,
      markerModelId: spec.tier,
    }
  }
  const modelId =
    typeof input.modelId === 'string' ? (input.modelId as LocalTtsModelId) : DEFAULT_LOCAL_TTS_MODEL
  if (modelId === 'gptsovits') {
    throw new Error('GPT-SoVITS 请使用专用配置导入权重')
  }
  const spec = LOCAL_TTS_MODELS[modelId] ?? LOCAL_TTS_MODELS[DEFAULT_LOCAL_TTS_MODEL]
  return {
    modelKey: spec.repo,
    repo: spec.repo,
    requiredFiles: ['config.json'],
    requiredExtension: '.onnx',
    linkPath: path.join(TTS_MODELS_DIR, ...spec.repo.split('/')),
    markerDir: TTS_MODELS_DIR,
    markerModelId: spec.id,
  }
}

/**
 * 校验并登记外部模型目录
 * @param input 导入入参
 * @returns 校验与登记结果
 */
export async function importExternalModel(
  input: ExternalModelImportInput,
): Promise<ExternalModelImportResult> {
  const dir = typeof input.dir === 'string' ? input.dir.trim() : ''
  if (!dir || !path.isAbsolute(dir)) {
    return { ok: false, missing: [], error: '请选择绝对路径目录' }
  }
  let stat: fs.Stats
  try {
    stat = await fs.promises.stat(dir)
  } catch {
    return { ok: false, missing: [], error: '目录不存在或无法访问' }
  }
  if (!stat.isDirectory()) {
    return { ok: false, missing: [], error: '所选路径不是目录' }
  }
  let spec: ExternalModelSpec
  try {
    spec = resolveSpec(input)
  } catch (error) {
    return { ok: false, missing: [], error: error instanceof Error ? error.message : String(error) }
  }
  const found = await findFiles(dir, spec.requiredFiles)
  const missing = spec.requiredFiles.filter((name) => !found[name])
  if (spec.requiredExtension && !(await hasExtension(dir, spec.requiredExtension))) {
    missing.push(`*${spec.requiredExtension}`)
  }
  if (missing.length > 0) {
    return { ok: false, missing, error: '目录缺少必需模型文件' }
  }
  /** 实际接入目录（OCR 取文件所在目录，语音模型兼容缓存根） */
  let resolvedDir = dir
  if (input.kind === 'ocr') {
    const flat = resolveFlatDir(found)
    if (!flat) {
      return { ok: false, missing: [], error: 'OCR 必需文件需位于同一目录' }
    }
    resolvedDir = flat
  } else if (spec.linkPath) {
    resolvedDir = await resolveRepoDir(dir, spec.repo, spec.requiredFiles)
  }
  if (spec.linkPath) {
    await createDirLink(spec.linkPath, resolvedDir)
  }
  if (spec.markerDir) {
    await writeVoiceMarker(spec.markerDir, spec.markerModelId ?? spec.modelKey, spec.repo)
  }
  setExternalModelPath(input.kind, spec.modelKey, resolvedDir)
  return { ok: true, dir: resolvedDir, missing: [] }
}

/**
 * 清除外部模型登记（只移除链接与标记，不删除用户目录）
 * @param kind 模型种类
 * @param modelKey 模型键
 */
export async function clearExternalModel(kind: LocalModelKind, modelKey: string): Promise<boolean> {
  const dir = getExternalModelPath(kind, modelKey)
  if (!dir) return false
  if (kind === 'embedding') {
    await removeDirLink(path.join(EMBEDDING_MODELS_DIR, ...modelKey.split('/')))
  } else if (kind === 'stt' || kind === 'tts') {
    const modelsDir = kind === 'stt' ? STT_MODELS_DIR : TTS_MODELS_DIR
    await removeDirLink(path.join(modelsDir, ...modelKey.split('/')))
    /** 标记中的模型标识（档位或模型 id，与下载服务一致） */
    const markerModelId =
      kind === 'stt'
        ? Object.values(LOCAL_STT_MODELS).find((spec) => spec.repo === modelKey)?.tier
        : Object.values(LOCAL_TTS_MODELS).find((spec) => spec.repo === modelKey)?.id
    if (markerModelId) {
      await removeVoiceModelMarker(modelsDir, markerModelId)
      if ((await readMarkerModelId(modelsDir)) === markerModelId) {
        await removeVoiceMarker(modelsDir)
      }
    }
  }
  setExternalModelPath(kind, modelKey, null)
  return true
}

/** 解析导入入参对应的模型键（用于状态查询判断外部登记） */
export function resolveExternalModelKey(input: ExternalModelImportInput): string | null {
  try {
    return resolveSpec(input).modelKey
  } catch {
    return null
  }
}

/** 按导入入参清除外部登记（模型键由同一规格解析） */
export async function clearExternalModelByInput(
  input: ExternalModelImportInput,
): Promise<boolean> {
  const spec = resolveSpec(input)
  return clearExternalModel(input.kind, spec.modelKey)
}

/** 判断指定模型是否登记了外部目录 */
export function hasExternalModel(kind: LocalModelKind, modelKey: string): boolean {
  return Boolean(getExternalModelPath(kind, modelKey))
}
