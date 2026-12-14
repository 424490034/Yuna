// info Filee 集成设置读写
// info 使用 electron-store 持久化 filee 域，支持自定义运行时安装目录

import path from 'node:path'
import fs from 'node:fs'

import { StoreStorageKey } from '../../consts'
import { store } from '../nodeServer/store/basicsModel'

// info Filee 设置
export interface FileeSettings {
  /** 自定义运行时安装目录；空串表示使用默认 {userData}/filee */
  installDir: string
  /** 转换前/后是否启用模型格式清洗（需先配置 formatClean 辅助模型） */
  cleanEnabled: boolean
  /** 转换前是否启用模型内容美化（与格式清洗互斥，需先配置 formatBeautify 辅助模型） */
  beautifyEnabled: boolean
  /** 文档类（Office）转 PDF 时是否优先使用 LibreOffice 直转（默认开） */
  pdfPreferLibreOffice: boolean
}

// info 默认 Filee 设置
export const DEFAULT_FILEE_SETTINGS: FileeSettings = {
  installDir: '',
  cleanEnabled: false,
  beautifyEnabled: false,
  pdfPreferLibreOffice: true,
}

// info 规范化安装目录：空串表示恢复默认；非空必须是合法绝对路径
// info 仅做纯字符串校验，不触碰文件系统（可写性由 assertInstallDirUsable 负责）
export function normalizeInstallDir(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  if (trimmed.includes('\0')) {
    throw new Error('安装目录包含非法字符')
  }
  // info 先按原始输入检查 .. 段，避免 normalize 词法消解后漏判
  if (trimmed.split(/[\\/]+/).includes('..')) {
    throw new Error('安装目录不能包含 ..')
  }
  if (!path.isAbsolute(trimmed)) {
    throw new Error('安装目录必须是绝对路径')
  }
  const normalized = path.normalize(trimmed)
  if (path.parse(normalized).root === normalized) {
    throw new Error('安装目录不能是磁盘根目录')
  }
  return normalized
}

// info 校验安装目录可用：已存在必须是可写目录；不存在则要求父目录可写
export function assertInstallDirUsable(dir: string): void {
  if (!dir) return
  try {
    const stat = fs.statSync(dir)
    if (!stat.isDirectory()) {
      throw new Error('安装目录不是文件夹')
    }
    fs.accessSync(dir, fs.constants.W_OK)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      fs.accessSync(path.dirname(dir), fs.constants.W_OK)
      return
    }
    throw error
  }
}

// info 读取 Filee 设置
export function getFileeSettings(): FileeSettings {
  try {
    const saved = store.get<Record<string, unknown>>(StoreStorageKey.FileeSettingsStore)
    if (!saved || typeof saved !== 'object') {
      return { ...DEFAULT_FILEE_SETTINGS }
    }
    let installDir = ''
    try {
      installDir = normalizeInstallDir((saved as Record<string, unknown>).installDir)
    } catch {
      installDir = ''
    }
    return {
      installDir,
      cleanEnabled: (saved as Record<string, unknown>).cleanEnabled === true,
      beautifyEnabled: (saved as Record<string, unknown>).beautifyEnabled === true,
      // info 仅显式 false 才关闭，缺省按开启处理
      pdfPreferLibreOffice: (saved as Record<string, unknown>).pdfPreferLibreOffice !== false,
    }
  } catch {
    return { ...DEFAULT_FILEE_SETTINGS }
  }
}

// info 合并写入 Filee 设置
export function updateFileeSettings(patch: Partial<FileeSettings>): FileeSettings {
  const current = getFileeSettings()
  const next: FileeSettings = { ...current }
  if (Object.prototype.hasOwnProperty.call(patch, 'installDir')) {
    next.installDir = normalizeInstallDir(patch.installDir)
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'cleanEnabled')) {
    next.cleanEnabled = patch.cleanEnabled === true
    // info 格式清洗与内容美化互斥：开启一个立即关闭另一个
    if (next.cleanEnabled) {
      next.beautifyEnabled = false
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'beautifyEnabled')) {
    next.beautifyEnabled = patch.beautifyEnabled === true
    // info 格式清洗与内容美化互斥：开启一个立即关闭另一个
    if (next.beautifyEnabled) {
      next.cleanEnabled = false
    }
  }
  if (Object.prototype.hasOwnProperty.call(patch, 'pdfPreferLibreOffice')) {
    next.pdfPreferLibreOffice = patch.pdfPreferLibreOffice === true
  }
  store.set(StoreStorageKey.FileeSettingsStore, next)
  return next
}
