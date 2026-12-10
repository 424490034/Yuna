// info Filee UI 端点：设置、格式、引擎与产物定位
// info 与转换任务端点分离，保持单文件职责清晰

import fs from 'node:fs'
import path from 'node:path'
import { shell } from 'electron'

import {
  assertInstallDirUsable,
  getFileeSettings,
  normalizeInstallDir,
  updateFileeSettings,
} from '../../../filee/fileeSettings'
import {
  getFileeConfigDir,
  getFileeDefaultRootDir,
  getFileeEngineDir,
  getFileeRootDir,
} from '../../../filee/paths'
import { listFileeFormats } from '../../../filee/formats'
import {
  cancelFileeEngineInstall,
  getFileeEnginesSnapshot,
  removeFileeEngine,
  startFileeEngineInstall,
} from '../../../filee/EngineManager'
// info 设置快照响应
export interface FileeSettingsResponse {
  /** 当前生效的运行时根目录 */
  installDir: string
  /** 用户自定义安装目录（空串表示默认） */
  installDirCustom: string
  /** 默认运行时根目录 */
  defaultInstallDir: string
  /** 引擎目录（系统固定） */
  engineDir: string
  /** 配置文件目录（系统固定） */
  configDir: string
  /** 是否启用模型格式清洗 */
  cleanEnabled: boolean
  /** 文档类（Office）转 PDF 时是否优先使用 LibreOffice 直转 */
  pdfPreferLibreOffice: boolean
  /** 格式清洗实际生效的模型条目 id（显式配置或回退默认模型；不可用为空串） */
  formatCleanModelId: string
  /** 格式清洗实际生效的模型展示名（不可用为空串） */
  formatCleanModelLabel: string
  /** 是否继承会话/全局默认模型（未显式配置 formatClean 角色） */
  formatCleanInherited: boolean
  /** 是否存在可用的格式清洗模型（不可用时开关不可开启） */
  formatCleanConfigured: boolean
}

// info 请求体：安装目录保存
interface FileeSettingsSaveBody {
  installDir?: unknown
  cleanEnabled?: unknown
  pdfPreferLibreOffice?: unknown
}

// info 请求体：格式查询
interface FileeFormatsBody {
  sources?: unknown
}

// info 请求体：引擎操作
interface FileeEngineBody {
  engineId?: unknown
}

// info 请求体：在文件夹中显示
interface FileeRevealBody {
  filePath?: unknown
}

// info 校验非空字符串入参
function parseString(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${field} must be a non-empty string`)
  }
  return value.trim()
}

// info 格式清洗模型解析结果
interface FormatCleanModelInfo {
  /** 实际命中的模型条目 id */
  entryId: string
  /** 条目展示名 */
  displayName: string
  /** 是否继承会话/全局默认模型 */
  inherited: boolean
}

/**
 * 解析格式清洗实际生效的模型：显式配置优先，未配置时回退会话/全局默认模型；
 * 全部不可用（未配置任何模型或凭据缺失）返回 null。
 */
async function resolveFormatCleanModelInfo(): Promise<FormatCleanModelInfo | null> {
  const { resolveIdeAuxiliaryModelSelection } = await import(
    '../../../aiRuntime/ide/chat/ideChatService'
  )
  const selection = resolveIdeAuxiliaryModelSelection('formatClean')
  if (!selection) return null
  return {
    entryId: selection.entryId,
    displayName: selection.displayName,
    inherited: !selection.explicit,
  }
}

// info 组装设置快照
async function buildSettingsResponse(): Promise<FileeSettingsResponse> {
  const settings = getFileeSettings()
  const formatCleanModel = await resolveFormatCleanModelInfo()
  // info 无任何可用模型时自动关闭清洗，避免“开关开着但不生效”
  let cleanEnabled = settings.cleanEnabled
  if (cleanEnabled && !formatCleanModel) {
    updateFileeSettings({ cleanEnabled: false })
    cleanEnabled = false
  }
  return {
    installDir: getFileeRootDir(),
    installDirCustom: settings.installDir,
    defaultInstallDir: getFileeDefaultRootDir(),
    engineDir: getFileeEngineDir(),
    configDir: getFileeConfigDir(),
    cleanEnabled,
    pdfPreferLibreOffice: settings.pdfPreferLibreOffice,
    formatCleanModelId: formatCleanModel?.entryId ?? '',
    formatCleanModelLabel: formatCleanModel?.displayName ?? '',
    formatCleanInherited: formatCleanModel?.inherited ?? false,
    formatCleanConfigured: formatCleanModel != null,
  }
}

// info 查询 Filee 设置与关键目录
export async function settingsGet(): Promise<FileeSettingsResponse> {
  return buildSettingsResponse()
}

// info 保存运行时安装目录（先校验再落库，空串恢复默认）
export async function settingsSave(
  requestData: { requestBody: { body?: FileeSettingsSaveBody } },
): Promise<FileeSettingsResponse> {
  const body = requestData.requestBody.body ?? {}
  const raw = body.installDir
  if (raw !== undefined && raw !== null && typeof raw !== 'string') {
    throw new Error('installDir must be a string')
  }
  // info 仅当显式携带 installDir 时才校验并写入，避免切换清洗开关时重置安装目录
  const hasInstallDir = raw !== undefined && raw !== null
  const normalized = hasInstallDir ? normalizeInstallDir(typeof raw === 'string' ? raw : '') : ''
  if (hasInstallDir) {
    assertInstallDirUsable(normalized)
  }
  // info 清洗开关：显式开启前必须存在可用的格式清洗模型（显式配置或回退全局模型）
  const cleanRaw = body.cleanEnabled
  if (cleanRaw !== undefined && typeof cleanRaw !== 'boolean') {
    throw new Error('cleanEnabled must be a boolean')
  }
  if (cleanRaw === true && !(await resolveFormatCleanModelInfo())) {
    throw new Error('format-clean-model-not-configured')
  }
  // info PDF 优先 LibreOffice 开关：仅接受布尔值
  const pdfPreferRaw = body.pdfPreferLibreOffice
  if (pdfPreferRaw !== undefined && typeof pdfPreferRaw !== 'boolean') {
    throw new Error('pdfPreferLibreOffice must be a boolean')
  }
  updateFileeSettings({
    ...(hasInstallDir ? { installDir: normalized } : {}),
    ...(typeof cleanRaw === 'boolean' ? { cleanEnabled: cleanRaw } : {}),
    ...(typeof pdfPreferRaw === 'boolean' ? { pdfPreferLibreOffice: pdfPreferRaw } : {}),
  })
  return buildSettingsResponse()
}

// info 查询格式清单（可选按源文件求目标交集）
export async function formats(
  requestData: { requestBody: { body?: FileeFormatsBody } },
): Promise<Awaited<ReturnType<typeof listFileeFormats>>> {
  const body = requestData.requestBody.body ?? {}
  const sources = Array.isArray(body.sources)
    ? body.sources.filter((item): item is string => typeof item === 'string')
    : undefined
  return listFileeFormats({ sources })
}

// info 查询引擎清单与安装进度
export async function engines(): Promise<Awaited<ReturnType<typeof getFileeEnginesSnapshot>>> {
  return getFileeEnginesSnapshot()
}

// info 触发引擎后台安装
export async function engineInstall(
  requestData: { requestBody: { body?: FileeEngineBody } },
): Promise<Awaited<ReturnType<typeof getFileeEnginesSnapshot>>> {
  const engineId = parseString(requestData.requestBody.body?.engineId, 'engineId')
  startFileeEngineInstall(engineId)
  return getFileeEnginesSnapshot()
}

// info 取消引擎安装
export async function engineCancel(
  requestData: { requestBody: { body?: FileeEngineBody } },
): Promise<Awaited<ReturnType<typeof getFileeEnginesSnapshot>>> {
  const engineId = parseString(requestData.requestBody.body?.engineId, 'engineId')
  cancelFileeEngineInstall(engineId)
  return getFileeEnginesSnapshot()
}

// info 移除引擎
export async function engineRemove(
  requestData: { requestBody: { body?: FileeEngineBody } },
): Promise<Awaited<ReturnType<typeof getFileeEnginesSnapshot>>> {
  const engineId = parseString(requestData.requestBody.body?.engineId, 'engineId')
  await removeFileeEngine(engineId)
  return getFileeEnginesSnapshot()
}

// info 在文件管理器中显示产物
export async function reveal(
  requestData: { requestBody: { body?: FileeRevealBody } },
): Promise<{ revealed: boolean }> {
  const filePath = parseString(requestData.requestBody.body?.filePath, 'filePath')
  if (!path.isAbsolute(filePath)) {
    throw new Error('filePath must be an absolute path')
  }
  if (!fs.existsSync(filePath)) {
    throw new Error(`file not found: ${filePath}`)
  }
  shell.showItemInFolder(filePath)
  return { revealed: true }
}
