// info Filee 集成类型定义
// info 覆盖 CLI 安装状态、转换任务、格式矩阵三大领域

// info Filee CLI 获取途径
export type FileeCliSource = 'bundled-download' | 'bundled-app' | 'user-installed'

// info Filee CLI 安装状态
export type FileeCliStatus =
  | 'not_installed'
  | 'downloading'
  | 'ready'
  | 'error'

// info CLI 下载进度
export interface FileeDownloadProgress {
  /** 已下载字节（解压阶段取 0/100 等占位值） */
  loaded: number
  /** 总字节 */
  total?: number
  /** 百分比 0-100 */
  percent: number
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
  /** 当前使用的下载源 */
  url?: string
  /** 当前重试轮次 */
  attempt?: number
  /** 当前阶段：下载 / 解压 */
  phase: 'download' | 'extract'
}

// info CLI 状态快照（nodeServer status 端点响应）
export interface FileeCliSnapshot {
  /** 安装状态 */
  status: FileeCliStatus
  /** 获取途径 */
  source?: FileeCliSource
  /** CLI 版本号（来自 .version 文件或 filee --version 探测） */
  version?: string
  /** 可执行文件绝对路径 */
  cliPath?: string
  /** 运行时安装根目录 */
  installDir?: string
  /** 最近一次错误信息 */
  error?: string
  /** 下载进度（仅 downloading 态） */
  progress?: FileeDownloadProgress
}

// info 平台标识（下载包选择用）
export type FileePlatform = 'win' | 'osx' | 'linux'

// info CPU 架构标识
export type FileeArch = 'x64' | 'arm64'

// info 发布物资产描述（release 资产名与校验）
export interface FileeReleaseAsset {
  /** 资产文件名，如 Filee-2.3.0-win-Portable.zip */
  name: string
  /** 下载体积（字节） */
  size: number
}

// info 固定版本号（升级 = 改此常量 + 校验和表）
export const FILEE_VERSION = '2.3.0'

// info 三平台发布资产名表（GitHub Releases v2.3.0 实测清单，单一事实来源）
export const FILEE_ASSET_NAMES: Record<FileePlatform, Partial<Record<FileeArch, string>>> = {
  win: { x64: 'Filee-2.3.0-win-Portable.zip' },
  osx: {
    x64: 'Filee-2.3.0-osx-x64.tar.gz',
    arm64: 'Filee-2.3.0-osx-arm64.tar.gz',
  },
  linux: {
    x64: 'Filee-2.3.0-linux-x64.tar.gz',
    arm64: 'Filee-2.3.0-linux-arm64.tar.gz',
  },
}

// info SHA256SUMS 清单文件名（与资产同版本发布）
export const FILEE_SHA256SUMS_NAME = `Filee-${FILEE_VERSION}-SHA256SUMS.txt`

// info 各资产体积（字节，来自 GitHub API v2.3.0 实测，用于 minBytes 下限校验）
export const FILEE_ASSET_MIN_BYTES: Record<string, number> = {
  'Filee-2.3.0-win-Portable.zip': 130 * 1024 * 1024,
  'Filee-2.3.0-osx-x64.tar.gz': 100 * 1024 * 1024,
  'Filee-2.3.0-osx-arm64.tar.gz': 100 * 1024 * 1024,
  'Filee-2.3.0-linux-x64.tar.gz': 100 * 1024 * 1024,
  'Filee-2.3.0-linux-arm64.tar.gz': 100 * 1024 * 1024,
}

// info 转换任务状态
export type FileeTaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

// info 单文件转换结果
export interface FileeFileResult {
  /** 源文件路径 */
  source: string
  /** 输出文件路径（成功时） */
  output?: string
  /** 失败原因（失败时） */
  error?: string
  /** 格式清洗结果（前置/后置、是否应用、失败原因） */
  clean?: {
    stage: 'pre' | 'post'
    applied: boolean
    error?: string
  }
  /** 内容美化结果（是否应用、失败原因、演示页数） */
  beautify?: {
    applied: boolean
    error?: string
    /** pptx 目标生成的演示页数 */
    slides?: number
  }
}

// info 任务进度（已完成源文件数 / 总数）
export interface FileeTaskProgress {
  /** 已完成的源文件数 */
  completed: number
  /** 源文件总数 */
  total: number
}

// info 转换任务记录
export interface FileeTask {
  /** 任务 ID */
  taskId: string
  /** 任务类型 */
  kind: 'convert' | 'watch'
  /** 任务状态 */
  status: FileeTaskStatus
  /** 源文件列表 */
  sources: string[]
  /** 目标格式或预设名 */
  target: string
  /** 输出目录 */
  outputDir?: string
  /** 逐文件结果 */
  results: FileeFileResult[]
  /** 任务进度（执行期实时回填） */
  progress?: FileeTaskProgress
  /** 创建时间（epoch ms） */
  createdAt: number
  /** 结束时间（epoch ms） */
  finishedAt?: number
  /** 错误信息 */
  error?: string
}

// info 格式矩阵条目
export interface FileeFormatInfo {
  /** 格式扩展名（小写无点），如 jpg */
  ext: string
  /** 可转换到的目标格式列表 */
  targets: string[]
}

// info 动态格式条目（CLI formats --json 口径）
export interface FileeFormatEntry {
  /** 格式 id（小写无点），如 jpg */
  id: string
  /** 展示名，如 JPG */
  name: string
  /** 分类，如 image/document */
  category: string
  /** 可识别的扩展名别名 */
  extensions: string[]
  /** 是否可作为转换目标 */
  writable: boolean
  /** 可转换目标格式 id（单格式查询时返回） */
  targets?: string[]
  /** 安装可选引擎后可转换的目标格式 id（单格式查询时返回） */
  withEngines?: string[]
}

// info 引擎状态（CLI engines --json 口径）
export type FileeEngineStatus = 'notinstalled' | 'installed' | 'owncopy'

// info 引擎条目
export interface FileeEngineInfo {
  /** 引擎 id，如 libreoffice */
  id: string
  /** 引擎状态 */
  status: FileeEngineStatus
  /** 引擎版本 */
  version: string
  /** 是否可下载 */
  downloadable: boolean
  /** 下载体积（字节） */
  downloadSize: number
  /** 安装后体积（字节） */
  installedSize: number
  /** 对应转换器标识 */
  converters: string[]
}

// info 引擎安装进度（CLI stderr 逐行 JSON 口径）
export interface FileeEngineInstallProgress {
  /** 引擎 id */
  engineId: string
  /** 当前阶段：下载 / 解压 / 校验 */
  stage: 'downloading' | 'unpacking' | 'verifying'
  /** 进度比例 0-1 */
  fraction: number
  /** 已处理字节 */
  bytesDone: number
  /** 总字节 */
  bytesTotal: number
}

// info 引擎快照（nodeServer engines 端点响应）
export interface FileeEnginesSnapshot {
  /** 平台标识，如 win-x64 */
  platform?: string
  /** 引擎列表 */
  engines: FileeEngineInfo[]
  /** 当前安装中的引擎进度 */
  installing?: FileeEngineInstallProgress | null
  /** 最近一次错误信息 */
  error?: string
}
