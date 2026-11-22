// info GPT-SoVITS 本地语音合成设置
// info 引擎目录、数据目录、下载源与运行参数由主进程持久化

import path from 'node:path'

import { app } from 'electron'

import { StoreStorageKey } from '../../../../consts'
import { store } from '../../../nodeServer/store/basicsModel'

/** GPT-SoVITS 设置 */
export interface GptSovitsSettings {
  /** 引擎目录（空=默认用户数据目录） */
  engineDir: string
  /** 数据目录（音色/参考音频/训练产物；空=默认） */
  dataDir: string
  /** 引擎分片下载根（逗号分隔，空=内置默认） */
  downloadBase: string
  /** 覆盖 python 路径（空=按引擎目录推导） */
  pythonPath: string
  /** 覆盖仓库路径（空=按引擎目录推导） */
  repoPath: string
  /** 覆盖服务脚本路径（空=使用内置脚本） */
  serverScript: string
  /** 日志路径（空=数据目录下 server.log） */
  logPath: string
  /** 本地服务地址（含端口） */
  baseURL: string
  /** 默认语速（0.5-2） */
  speed: number
  /** 空闲卸载显存秒数（0=不卸载） */
  idleUnloadSec: number
  /** 应用启动后延迟拉起本地服务 */
  autoStart: boolean
  /** 引擎缺失时首次合成前自动下载 */
  autoDownload: boolean
  /** 快捷语音生成输出目录 */
  quickOutputDir: string
}

/** 默认下载源（引擎分片清单目录） */
export const DEFAULT_GPTSOVITS_DOWNLOAD_BASE =
  'https://github.com/Nuoyi207/dsh-gptsovits-tts/releases/download/engine-v1/'

/** 默认本地服务地址 */
const DEFAULT_BASE_URL = 'http://127.0.0.1:9866'

/** 默认语速 */
const DEFAULT_SPEED = 1

/** 默认空闲卸载秒数 */
const DEFAULT_IDLE_UNLOAD_SEC = 600

/** 默认引擎目录 */
export function defaultGptSovitsEngineDir(): string {
  return path.join(app.getPath('userData'), 'gptsovits', 'engine')
}

/** 默认数据目录 */
export function defaultGptSovitsDataDir(): string {
  return path.join(app.getPath('userData'), 'gptsovits', 'data')
}

/** 归一化字符串路径（非字符串回落空串） */
const normalizePath = (value: unknown): string => (typeof value === 'string' ? value.trim() : '')

/** 归一化服务地址（仅允许 http/https，非法回落默认） */
const normalizeBaseUrl = (value: unknown): string => {
  const raw = typeof value === 'string' ? value.trim() : ''
  if (!raw) return DEFAULT_BASE_URL
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return DEFAULT_BASE_URL
    return parsed.origin
  } catch {
    return DEFAULT_BASE_URL
  }
}

/** 归一化布尔值（非布尔回落默认） */
const normalizeBoolean = (value: unknown, fallback: boolean): boolean =>
  typeof value === 'boolean' ? value : fallback

/** 归一化语速到 0.5-2 */
const normalizeSpeed = (value: unknown): number => {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_SPEED
  return Math.max(0.5, Math.min(2, num))
}

/** 归一化空闲卸载秒数（0-86400） */
const normalizeIdleUnload = (value: unknown): number => {
  const num = typeof value === 'number' && Number.isFinite(value) ? value : DEFAULT_IDLE_UNLOAD_SEC
  return Math.max(0, Math.min(86_400, Math.round(num)))
}

/** 默认设置 */
export function defaultGptSovitsSettings(): GptSovitsSettings {
  return {
    engineDir: '',
    dataDir: '',
    downloadBase: '',
    pythonPath: '',
    repoPath: '',
    serverScript: '',
    logPath: '',
    baseURL: DEFAULT_BASE_URL,
    speed: DEFAULT_SPEED,
    idleUnloadSec: DEFAULT_IDLE_UNLOAD_SEC,
    autoStart: true,
    autoDownload: false,
    quickOutputDir: '',
  }
}

/** 读取设置（缺省与非法字段逐项回落） */
export function getGptSovitsSettings(): GptSovitsSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.GptSovitsSettingsStore)
    const raw = saved && typeof saved === 'object' ? saved : {}
    return {
      engineDir: normalizePath(raw.engineDir),
      dataDir: normalizePath(raw.dataDir),
      downloadBase: normalizePath(raw.downloadBase),
      pythonPath: normalizePath(raw.pythonPath),
      repoPath: normalizePath(raw.repoPath),
      serverScript: normalizePath(raw.serverScript),
      logPath: normalizePath(raw.logPath),
      baseURL: normalizeBaseUrl(raw.baseURL),
      speed: normalizeSpeed(raw.speed),
      idleUnloadSec: normalizeIdleUnload(raw.idleUnloadSec),
      autoStart: normalizeBoolean(raw.autoStart, true),
      autoDownload: normalizeBoolean(raw.autoDownload, false),
      quickOutputDir: normalizePath(raw.quickOutputDir),
    }
  } catch {
    return defaultGptSovitsSettings()
  }
}

/** 合并写入设置 */
export function updateGptSovitsSettings(patch: Partial<GptSovitsSettings>): GptSovitsSettings {
  const current = getGptSovitsSettings()
  const next: GptSovitsSettings = {
    engineDir: patch.engineDir !== undefined ? normalizePath(patch.engineDir) : current.engineDir,
    dataDir: patch.dataDir !== undefined ? normalizePath(patch.dataDir) : current.dataDir,
    downloadBase:
      patch.downloadBase !== undefined ? normalizePath(patch.downloadBase) : current.downloadBase,
    pythonPath: patch.pythonPath !== undefined ? normalizePath(patch.pythonPath) : current.pythonPath,
    repoPath: patch.repoPath !== undefined ? normalizePath(patch.repoPath) : current.repoPath,
    serverScript:
      patch.serverScript !== undefined ? normalizePath(patch.serverScript) : current.serverScript,
    logPath: patch.logPath !== undefined ? normalizePath(patch.logPath) : current.logPath,
    baseURL: patch.baseURL !== undefined ? normalizeBaseUrl(patch.baseURL) : current.baseURL,
    speed: patch.speed !== undefined ? normalizeSpeed(patch.speed) : current.speed,
    idleUnloadSec:
      patch.idleUnloadSec !== undefined ? normalizeIdleUnload(patch.idleUnloadSec) : current.idleUnloadSec,
    autoStart: patch.autoStart !== undefined ? normalizeBoolean(patch.autoStart, true) : current.autoStart,
    autoDownload:
      patch.autoDownload !== undefined
        ? normalizeBoolean(patch.autoDownload, false)
        : current.autoDownload,
    quickOutputDir:
      patch.quickOutputDir !== undefined
        ? normalizePath(patch.quickOutputDir)
        : current.quickOutputDir,
  }
  store.set(StoreStorageKey.GptSovitsSettingsStore, next)
  return next
}

/** 解析实际引擎目录 */
export function resolveGptSovitsEngineDir(): string {
  return getGptSovitsSettings().engineDir || defaultGptSovitsEngineDir()
}

/** 解析实际数据目录 */
export function resolveGptSovitsDataDir(): string {
  return getGptSovitsSettings().dataDir || defaultGptSovitsDataDir()
}

/** 解析本地服务地址 */
export function resolveGptSovitsBaseUrl(): string {
  return getGptSovitsSettings().baseURL
}

/** 解析本地服务端口（地址缺省端口时回落 9866） */
export function resolveGptSovitsPort(): number {
  try {
    const parsed = new URL(resolveGptSovitsBaseUrl())
    return parsed.port ? Number(parsed.port) : 9866
  } catch {
    return 9866
  }
}

/** 解析下载源候选（逗号分隔） */
export function resolveGptSovitsDownloadBases(): string[] {
  const raw = getGptSovitsSettings().downloadBase || DEFAULT_GPTSOVITS_DOWNLOAD_BASE
  return raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
}
