// info Filee 面板格式化与常量
// info 提供字节/速率/时间文案、状态徽标类名、引擎名称映射与预设定义

import type { TFunction } from '../../../../i18n/types'
import type { FileeCliStatus, FileeEngineStatus, FileeFormatEntry, FileeTaskStatus } from './filee.types'

// info 预设定义
export interface FileePresetDefinition {
  /** 预设 id（CLI 原生） */
  id: string
  /** i18n 文案 key */
  labelKey: string
  /** 是否允许多选源文件 */
  multiple: boolean
  /** 允许的源扩展名（空数组表示任意） */
  extensions: string[]
}

// info 五个常用预设
export const FILEE_PRESETS: FileePresetDefinition[] = [
  { id: 'merge-pdf', labelKey: 'settings.filee.preset.mergePdf', multiple: true, extensions: ['pdf'] },
  { id: 'pdf-split', labelKey: 'settings.filee.preset.pdfSplit', multiple: false, extensions: ['pdf'] },
  { id: 'compress-pdf', labelKey: 'settings.filee.preset.compressPdf', multiple: false, extensions: ['pdf'] },
  { id: 'zip-all', labelKey: 'settings.filee.preset.zipAll', multiple: true, extensions: [] },
  {
    id: 'extract',
    labelKey: 'settings.filee.preset.extract',
    multiple: false,
    extensions: ['zip', '7z', 'rar', 'tar', 'gz', 'bz2', 'xz', 'iso', 'cab', 'dmg', 'alz', 'egg'],
  },
]

// info 引擎名称映射（未知 id 回落首字母大写）
const ENGINE_LABELS: Record<string, string> = {
  libreoffice: 'LibreOffice',
  pandoc: 'Pandoc',
  ghostscript: 'Ghostscript',
  ffmpeg: 'FFmpeg',
  calibre: 'Calibre',
  tesseract: 'Tesseract',
  whisper: 'Whisper',
}

// info 格式化字节数为 B/MB/GB
export function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined || Number.isNaN(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  const mb = bytes / 1024 / 1024
  if (mb < 1024) return `${mb.toFixed(1)} MB`
  return `${(mb / 1024).toFixed(2)} GB`
}

// info 格式化速率为 KB/s 或 MB/s
export function formatSpeed(bytesPerSecond: number | undefined): string {
  if (bytesPerSecond === undefined || bytesPerSecond <= 0) return '—'
  const kb = bytesPerSecond / 1024
  if (kb < 1024) return `${kb.toFixed(0)} KB/s`
  return `${(kb / 1024).toFixed(1)} MB/s`
}

// info 格式化剩余秒数
export function formatEta(seconds: number | undefined, t: TFunction): string {
  if (seconds === undefined || seconds < 0) return '—'
  if (seconds < 60) return t('settings.filee.etaSeconds', { count: Math.round(seconds) })
  return t('settings.filee.etaMinutes', { count: Math.round(seconds / 60) })
}

// info 格式化时间戳为本地时间
export function formatTimestamp(ms: number | undefined): string {
  if (!ms) return '—'
  const date = new Date(ms)
  const pad = (value: number): string => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

// info 引擎友好名称
export function engineLabel(engineId: string): string {
  const known = ENGINE_LABELS[engineId]
  if (known) return known
  return engineId ? engineId.charAt(0).toUpperCase() + engineId.slice(1) : engineId
}

// info 分类展示名（首字母大写）
export function categoryLabel(category: string): string {
  if (!category) return 'Other'
  return category.charAt(0).toUpperCase() + category.slice(1)
}

// info 支持质量参数的图片目标格式
const IMAGE_QUALITY_TARGETS = new Set(['jpg', 'jpeg', 'webp', 'avif', 'jxl', 'jp2', 'heic'])

// info 目标格式是否支持质量参数
export function supportsQuality(target: string): boolean {
  return IMAGE_QUALITY_TARGETS.has(target.toLowerCase())
}

// info 按分类分组目标格式选项（targets 非空时仅保留交集）
export function buildTargetOptions(
  formats: FileeFormatEntry[],
  targets: string[],
): Array<{ label: string; options: Array<{ label: string; value: string }> }> {
  const allowed = targets.length > 0 ? new Set(targets) : null
  const groups = new Map<string, Array<{ label: string; value: string }>>()
  for (const item of formats) {
    if (!item.writable) continue
    if (allowed && !allowed.has(item.id)) continue
    const list = groups.get(item.category) ?? []
    list.push({ label: item.name || item.id.toUpperCase(), value: item.id })
    groups.set(item.category, list)
  }
  return [...groups.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([category, options]) => ({ label: categoryLabel(category), options }))
}

// info CLI 状态徽标类名
export function cliStatusClass(status: FileeCliStatus): string {
  switch (status) {
    case 'ready':
      return 'ref-mcp-status ref-mcp-status--connected'
    case 'downloading':
      return 'ref-mcp-status ref-mcp-status--connecting'
    case 'error':
      return 'ref-mcp-status ref-mcp-status--error'
    default:
      return 'ref-mcp-status ref-mcp-status--not-started'
  }
}

// info 引擎状态徽标类名
export function engineStatusClass(status: FileeEngineStatus): string {
  if (status === 'installed') return 'ref-mcp-status ref-mcp-status--connected'
  if (status === 'owncopy') return 'ref-mcp-status ref-mcp-status--stopped'
  return 'ref-mcp-status ref-mcp-status--not-started'
}

// info 任务状态徽标类名
export function taskStatusClass(status: FileeTaskStatus): string {
  switch (status) {
    case 'done':
      return 'ref-mcp-status ref-mcp-status--connected'
    case 'running':
    case 'queued':
      return 'ref-mcp-status ref-mcp-status--connecting'
    case 'error':
      return 'ref-mcp-status ref-mcp-status--error'
    default:
      return 'ref-mcp-status ref-mcp-status--stopped'
  }
}

// info 任务是否处于活动态（决定轮询）
export function isActiveTaskStatus(status: FileeTaskStatus): boolean {
  return status === 'queued' || status === 'running'
}

// info 取文件扩展名（小写无点）
export function fileExtension(filePath: string): string {
  const base = filePath.replace(/\\/g, '/').split('/').pop() ?? ''
  const index = base.lastIndexOf('.')
  return index >= 0 ? base.slice(index + 1).toLowerCase() : ''
}

// info 预设是否接受该源文件
export function presetAcceptsSource(preset: FileePresetDefinition, filePath: string): boolean {
  if (preset.extensions.length === 0) return true
  return preset.extensions.includes(fileExtension(filePath))
}
