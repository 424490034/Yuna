// info 本地模型设置读写
// info 使用 electron-store 持久化 localModels 域，按字段自由合并，缺省为空下载源

import { StoreStorageKey } from '../../../consts'
import { store } from '../../nodeServer/store/basicsModel'

/** 本地模型设置 */
export interface LocalModelsSettings {
  /** HuggingFace 兼容镜像地址；空串表示官方源 */
  hfMirror: string
}

/** 默认本地模型设置 */
export const DEFAULT_LOCAL_MODELS_SETTINGS: LocalModelsSettings = {
  hfMirror: '',
}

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

/** 读取本地模型设置 */
export function getLocalModelsSettings(): LocalModelsSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.LocalModelsSettingsStore)
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_LOCAL_MODELS_SETTINGS }
    }
    const rawMirror = (saved as Record<string, unknown>).hfMirror
    let hfMirror = ''
    try {
      hfMirror = normalizeHfMirror(rawMirror)
    } catch {
      hfMirror = ''
    }
    return { hfMirror }
  } catch {
    return { ...DEFAULT_LOCAL_MODELS_SETTINGS }
  }
}

/** 合并写入本地模型设置 */
export function updateLocalModelsSettings(patch: Partial<LocalModelsSettings>): LocalModelsSettings {
  const current = getLocalModelsSettings()
  const next: LocalModelsSettings = { ...current }
  if (Object.prototype.hasOwnProperty.call(patch, 'hfMirror')) {
    next.hfMirror = normalizeHfMirror(patch.hfMirror)
  }
  store.set(StoreStorageKey.LocalModelsSettingsStore, next)
  return next
}

/** 解析下载使用的 HuggingFace 远程主机 */
export function resolveHfRemoteHost(): string {
  return getLocalModelsSettings().hfMirror || 'https://huggingface.co'
}
