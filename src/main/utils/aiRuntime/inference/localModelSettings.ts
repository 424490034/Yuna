// info 本地模型设置读写
// info 使用 electron-store 持久化 localModels 域，按字段自由合并，缺省为空下载源

import path from 'node:path'

import { StoreStorageKey } from '../../../consts'
import { store } from '../../nodeServer/store/basicsModel'
import type { LocalModelKind } from './LocalModelDownloadService'

/** 本地模型设置 */
export interface LocalModelsSettings {
  /** HuggingFace 兼容镜像地址；空串表示官方源 */
  hfMirror: string
  /** 外部目录登记（kind → 模型键 → 目录路径） */
  externalModelPaths: Partial<Record<LocalModelKind, Record<string, string>>>
}

/** 默认本地模型设置 */
export const DEFAULT_LOCAL_MODELS_SETTINGS: LocalModelsSettings = {
  hfMirror: '',
  externalModelPaths: {},
}

/** 合法模型种类（设置归一用） */
const MODEL_KINDS: readonly LocalModelKind[] = ['embedding', 'ocr', 'stt', 'tts']

// info 规范化镜像地址：去空格与末尾斜杠，空串保持为空
export function normalizeHfMirror(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim().replace(/\/+$/, '')
  if (!trimmed) return ''
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new Error('镜像地址必须以 http:// 或 https:// 开头')
  }
  return trimmed
}

/** 判断未知值是否为普通对象 */
const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** 归一化外部目录登记表（仅保留绝对路径字符串） */
function normalizeExternalPaths(raw: unknown): Partial<Record<LocalModelKind, Record<string, string>>> {
  if (!isRecord(raw)) return {}
  const result: Partial<Record<LocalModelKind, Record<string, string>>> = {}
  for (const kind of MODEL_KINDS) {
    const group = raw[kind]
    if (!isRecord(group)) continue
    const entries: Record<string, string> = {}
    for (const [key, value] of Object.entries(group)) {
      if (typeof value === 'string' && path.isAbsolute(value)) {
        entries[key] = value
      }
    }
    if (Object.keys(entries).length > 0) {
      result[kind] = entries
    }
  }
  return result
}

/** 读取本地模型设置 */
export function getLocalModelsSettings(): LocalModelsSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.LocalModelsSettingsStore)
    if (!saved || typeof saved !== 'object') {
      return { hfMirror: '', externalModelPaths: {} }
    }
    const rawMirror = (saved as Record<string, unknown>).hfMirror
    let hfMirror = ''
    try {
      hfMirror = normalizeHfMirror(rawMirror)
    } catch {
      hfMirror = ''
    }
    return {
      hfMirror,
      externalModelPaths: normalizeExternalPaths((saved as Record<string, unknown>).externalModelPaths),
    }
  } catch {
    return { hfMirror: '', externalModelPaths: {} }
  }
}

/** 合并写入本地模型设置 */
export function updateLocalModelsSettings(patch: Partial<LocalModelsSettings>): LocalModelsSettings {
  const current = getLocalModelsSettings()
  const next: LocalModelsSettings = { ...current }
  if (Object.prototype.hasOwnProperty.call(patch, 'hfMirror')) {
    next.hfMirror = normalizeHfMirror(patch.hfMirror)
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'externalModelPaths')) {
    next.externalModelPaths = normalizeExternalPaths(patch.externalModelPaths)
  }
  store.set(StoreStorageKey.LocalModelsSettingsStore, next)
  return next
}

/** 读取指定模型的外部目录（未登记返回空串） */
export function getExternalModelPath(kind: LocalModelKind, modelKey: string): string {
  return getLocalModelsSettings().externalModelPaths[kind]?.[modelKey] ?? ''
}

/** 写入或清除指定模型的外部目录 */
export function setExternalModelPath(
  kind: LocalModelKind,
  modelKey: string,
  dir: string | null,
): LocalModelsSettings {
  const current = getLocalModelsSettings()
  const group = { ...(current.externalModelPaths[kind] ?? {}) }
  if (dir) {
    group[modelKey] = dir
  } else {
    delete group[modelKey]
  }
  return updateLocalModelsSettings({
    externalModelPaths: { ...current.externalModelPaths, [kind]: group },
  })
}

/** 解析下载使用的 HuggingFace 远程主机 */
export function resolveHfRemoteHost(): string {
  return getLocalModelsSettings().hfMirror || 'https://huggingface.co'
}
