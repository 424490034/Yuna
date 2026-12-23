// info Filee 文件转换前端类型
// info 与主进程 filee 领域类型保持一致（渲染层不直接引用主进程模块）

// info CLI 安装状态
export type FileeCliStatus = 'not_installed' | 'downloading' | 'ready' | 'error'

// info CLI 获取途径
export type FileeCliSource = 'bundled-download' | 'bundled-app' | 'user-installed'

// info CLI 下载进度
export interface FileeDownloadProgress {
  /** 已下载字节 */
  loaded: number
  /** 总字节 */
  total?: number
  /** 百分比 0-100 */
  percent: number
  /** 实时速率（字节/秒） */
  bytesPerSecond?: number
  /** 预计剩余秒数 */
  etaSeconds?: number
  /** 当前下载源 */
  url?: string
  /** 当前重试轮次 */
  attempt?: number
  /** 当前阶段 */
  phase: 'download' | 'extract'
}

// info CLI 状态快照
export interface FileeCliSnapshot {
  /** 安装状态 */
  status: FileeCliStatus
  /** 获取途径 */
  source?: FileeCliSource
  /** CLI 版本 */
  version?: string
  /** 可执行文件路径 */
  cliPath?: string
  /** 运行时安装根目录 */
  installDir?: string
  /** 最近一次错误 */
  error?: string
  /** 下载进度 */
  progress?: FileeDownloadProgress
}

// info 单文件转换结果
export interface FileeFileResult {
  /** 源文件路径 */
  source: string
  /** 输出文件路径 */
  output?: string
  /** 失败原因 */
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

// info 转换任务状态
export type FileeTaskStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'

// info 转换任务
export interface FileeTask {
  /** 任务 ID */
  taskId: string
  /** 任务类型 */
  kind: 'convert' | 'watch'
  /** 任务状态 */
  status: FileeTaskStatus
  /** 源文件列表 */
  sources: string[]
  /** 目标格式或预设 */
  target: string
  /** 输出目录 */
  outputDir?: string
  /** 逐文件结果 */
  results: FileeFileResult[]
  /** 创建时间 */
  createdAt: number
  /** 结束时间 */
  finishedAt?: number
  /** 错误信息 */
  error?: string
  /** 状态文案（taskList 返回） */
  statusText?: string
}

// info 格式条目
export interface FileeFormatEntry {
  /** 格式 id */
  id: string
  /** 展示名 */
  name: string
  /** 分类 */
  category: string
  /** 扩展名别名 */
  extensions: string[]
  /** 是否可作为目标 */
  writable: boolean
  /** 可转换目标（单格式查询） */
  targets?: string[]
}

// info 格式查询响应
export interface FileeFormatsResponse {
  /** 数据来源 */
  source: 'cli' | 'builtin'
  /** 格式清单 */
  formats: FileeFormatEntry[]
  /** 源文件可转换目标交集 */
  targets?: string[]
}

// info 设置与目录快照
export interface FileeSettingsResponse {
  /** 生效的运行时根目录 */
  installDir: string
  /** 用户自定义安装目录（空串表示默认） */
  installDirCustom: string
  /** 默认运行时根目录 */
  defaultInstallDir: string
  /** 引擎目录（系统固定） */
  engineDir: string
  /** 配置目录（系统固定） */
  configDir: string
  /** 是否启用模型格式清洗 */
  cleanEnabled: boolean
  /** 是否启用模型内容美化（与格式清洗互斥） */
  beautifyEnabled: boolean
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
  /** 内容美化实际生效的模型条目 id（显式配置或回退 formatClean/默认模型；不可用为空串） */
  formatBeautifyModelId: string
  /** 内容美化实际生效的模型展示名（不可用为空串） */
  formatBeautifyModelLabel: string
  /** 是否继承 formatClean/会话/全局默认模型（未显式配置 formatBeautify 角色） */
  formatBeautifyInherited: boolean
  /** 是否存在可用的内容美化模型（不可用时开关不可开启） */
  formatBeautifyConfigured: boolean
}

// info 引擎状态
export type FileeEngineStatus = 'notinstalled' | 'installed' | 'owncopy'

// info 引擎条目
export interface FileeEngineInfo {
  /** 引擎 id */
  id: string
  /** 引擎状态 */
  status: FileeEngineStatus
  /** 版本 */
  version: string
  /** 是否可下载 */
  downloadable: boolean
  /** 下载体积 */
  downloadSize: number
  /** 安装后体积 */
  installedSize: number
  /** 转换器标识 */
  converters: string[]
}

// info 引擎安装进度
export interface FileeEngineInstallProgress {
  /** 引擎 id */
  engineId: string
  /** 阶段 */
  stage: 'downloading' | 'unpacking'
  /** 进度比例 0-1 */
  fraction: number
  /** 已处理字节 */
  bytesDone: number
  /** 总字节 */
  bytesTotal: number
}

// info 引擎快照
export interface FileeEnginesSnapshot {
  /** 平台标识 */
  platform?: string
  /** 引擎列表 */
  engines: FileeEngineInfo[]
  /** 安装中进度 */
  installing?: FileeEngineInstallProgress | null
  /** 最近一次错误 */
  error?: string
}

// info 转换请求体
export interface FileeConvertBody {
  /** 源文件列表 */
  sources: string[]
  /** 目标格式或预设 */
  target: string
  /** 输出目录 */
  outputDir?: string
  /** 质量 1-100 */
  quality?: number
}

// info watch 请求体
export interface FileeWatchBody {
  /** 监听文件夹 */
  folder: string
  /** 目标格式 */
  target: string
  /** 输出目录 */
  outputDir?: string
  /** 转换后移走原文件 */
  moveOriginals?: boolean
}
