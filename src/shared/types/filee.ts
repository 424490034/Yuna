// info Filee 跨进程共享类型
// info 供桌面渲染层与 IDE 渲染层复用的最小集合（完整领域类型见 IDE 侧 filee.types）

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
  /** 安装可选引擎后可转换的目标（单格式查询） */
  withEngines?: string[]
}

// info 格式查询响应
export interface FileeFormatsResponse {
  /** 数据来源 */
  source: 'cli' | 'builtin'
  /** 格式清单 */
  formats: FileeFormatEntry[]
  /** 源文件可转换目标交集 */
  targets?: string[]
  /** 安装可选引擎后可转换的目标交集 */
  withEngines?: string[]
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
