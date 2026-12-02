// info Filee 可选引擎下载清单
// info 读取随包携带的 engines.json，按运行时解析组件与包定义

import os from 'node:os'

import catalogData from './engines.json'

/** 组件定义 */
export interface FileeEngineComponent {
  /** 组件标识 */
  id: string
  /** 版本 */
  version: string
  /** 下载地址 */
  url: string
  /** SHA-256 */
  sha256: string
  /** 字节数 */
  size: number
  /** 解包类型 */
  kind: string
  /** 最低 macOS 版本 */
  minimumMacOS?: string
}

/** 包定义 */
export interface FileeEnginePackage {
  /** 包标识 */
  id: string
  /** 组件标识列表 */
  components: string[]
  /** 安装后大小 */
  installedSize: number
  /** 转换器标识 */
  converterIds: string[]
}

/** 清单结构 */
interface EngineCatalogFile {
  /** Windows x64 组件 */
  components: Record<string, Omit<FileeEngineComponent, 'id'> & { minimumMacOS?: string }>
  /** 其他平台组件 */
  platforms?: Record<string, { components: Record<string, Omit<FileeEngineComponent, 'id'> & { minimumMacOS?: string }> }>
}

/** 运行时解析结果 */
export interface ResolvedEngineCatalog {
  /** 运行时标识 */
  runtimeId: string
  /** 组件表 */
  components: Map<string, FileeEngineComponent>
  /** 包列表 */
  packages: FileeEnginePackage[]
}

/** 读取清单 */
function readCatalog(): EngineCatalogFile {
  return catalogData as EngineCatalogFile
}

/** 当前运行时标识（Windows 11 ARM64 回退 x64） */
function resolveRuntimeId(): string {
  const os = process.platform === 'win32' ? 'win' : process.platform === 'darwin' ? 'osx' : 'linux'
  const arch = process.arch === 'arm64' ? 'arm64' : 'x64'
  const raw = `${os}-${arch}`
  if (raw === 'win-arm64' && windowsBuild() >= 22000) return 'win-x64'
  return raw
}

/** 读取 Windows 构建号 */
function windowsBuild(): number {
  const parts = os.release().split('.')
  return Number(parts[2] ?? 0)
}

/** 比较 macOS 版本 */
function meetsMacOS(minimum: string | undefined): boolean {
  if (!minimum || process.platform !== 'darwin') return true
  const [major = 0, minor = 0] = minimum.split('.').map(Number)
  const current = (process as unknown as { getSystemVersion?: () => string }).getSystemVersion?.() ?? os.release()
  const [curMajor = 0, curMinor = 0] = current.split('.').map(Number)
  return curMajor > major || (curMajor === major && curMinor >= minor)
}

/** 构建包列表 */
function buildPackages(isWindows: boolean): FileeEnginePackage[] {
  const packages: FileeEnginePackage[] = [
    { id: 'libreoffice', components: isWindows ? ['libreoffice', 'h2orestart', 'jre'] : ['libreoffice'], installedSize: 1_265_000_000, converterIds: ['libreoffice'] },
    { id: 'pandoc', components: ['pandoc'], installedSize: 236_000_000, converterIds: ['pandoc'] },
    { id: 'ghostscript', components: isWindows ? ['ghostscript', 'vcruntime'] : ['ghostscript'], installedSize: 31_000_000, converterIds: ['ghostscript'] },
    { id: 'ffmpeg', components: ['ffmpeg'], installedSize: 272_000_000, converterIds: ['ffmpeg'] },
    { id: 'calibre', components: ['calibre'], installedSize: 663_000_000, converterIds: ['calibre'] },
    { id: 'tesseract', components: ['tesseract'], installedSize: 168_000_000, converterIds: ['tesseract'] },
  ]
  if (isWindows) {
    packages.push({ id: 'whisper', components: ['whisper', 'whisper-model'], installedSize: 156_880_105, converterIds: ['whisper'] })
  }
  return packages
}

/** 解析当前运行时清单 */
export function resolveEngineCatalog(): ResolvedEngineCatalog {
  const data = readCatalog()
  const runtimeId = resolveRuntimeId()
  const rawComponents = runtimeId === 'win-x64' ? data.components : data.platforms?.[runtimeId]?.components ?? {}
  const components = new Map<string, FileeEngineComponent>()
  for (const [id, component] of Object.entries(rawComponents)) {
    if (!meetsMacOS(component.minimumMacOS)) continue
    components.set(id, { id, ...component })
  }
  return { runtimeId, components, packages: buildPackages(process.platform === 'win32') }
}

/**
 * 按标识读取包定义
 * @param id 包标识
 * @returns 包定义，找不到时抛错
 */
export function resolveEnginePackage(id: string): FileeEnginePackage {
  const found = resolveEngineCatalog().packages.find((item) => item.id === id)
  if (!found) throw new Error(`未知的转换引擎：${id}`)
  return found
}
