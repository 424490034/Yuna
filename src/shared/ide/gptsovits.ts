// info GPT-SoVITS 本地语音合成共享契约
// info 主进程与渲染层共用状态、音色与训练形状，避免两侧漂移

/** 引擎定位信息 */
export interface GptSovitsEngineInfo {
  /** 引擎目录 */
  dir: string
  /** 是否已安装 */
  installed: boolean
  /** 版本 */
  version: string | null
  /** python 可执行文件 */
  pythonPath: string
  /** 仓库根目录 */
  repoPath: string
  /** 内置服务脚本路径 */
  serverScript: string
  /** 是否缺少完成标记但有 python */
  incomplete: boolean
}

/** 下载状态 */
export interface GptSovitsDownloadState {
  /** 阶段 */
  phase: 'idle' | 'manifest' | 'downloading' | 'verifying' | 'extracting' | 'done' | 'error'
  /** 当前分片序号 */
  index: number
  /** 分片总数 */
  parts: number
  /** 已下载字节 */
  bytesDone: number
  /** 总字节 */
  bytesTotal: number
  /** 实时速度 */
  speed: number
  /** 预计剩余秒数（与下载中心同口径） */
  etaSeconds?: number
  /** 提示文案 */
  message: string
  /** 错误文案 */
  error: string
}

/** 单条音色 */
export interface GptSovitsVoice {
  /** 音色 id */
  id: string
  /** 展示名 */
  label: string
  /** GPT 权重（.ckpt） */
  gpt: string
  /** SoVITS 权重（.pth） */
  sovits: string
  /** 参考音频路径 */
  refAudio: string
  /** 参考台词 */
  promptText: string
  /** 参考台词语言 */
  promptLang: string
  /** 合成文本语言 */
  textLang: string
  /** 语速 */
  speed?: number
}

/** 音色列表 */
export interface GptSovitsVoiceList {
  /** 默认音色 */
  default: string
  /** 全部音色 */
  voices: GptSovitsVoice[]
  /** 是否已配置可用音色 */
  ready: boolean
}

/** 权重扫描结果 */
export interface GptSovitsWeightsScan {
  /** GPT 权重 */
  ckpt: string[]
  /** SoVITS 权重 */
  pth: string[]
}

/** 运行设置 */
export interface GptSovitsRuntimeSettings {
  /** 引擎目录 */
  engineDir: string
  /** 数据目录 */
  dataDir: string
  /** 下载源 */
  downloadBase: string
  /** python 覆盖 */
  pythonPath: string
  /** 仓库覆盖 */
  repoPath: string
  /** 服务脚本覆盖 */
  serverScript: string
  /** 日志路径 */
  logPath: string
  /** 本地服务地址 */
  baseURL: string
  /** 默认语速 */
  speed: number
  /** 空闲卸载显存秒数 */
  idleUnloadSec: number
  /** 应用启动后延迟拉起本地服务 */
  autoStart: boolean
  /** 引擎缺失时自动下载 */
  autoDownload: boolean
  /** 快捷语音生成输出目录 */
  quickOutputDir: string
}

/** 聚合状态 */
export interface GptSovitsStatusPayload {
  /** 引擎信息 */
  engine: GptSovitsEngineInfo
  /** 下载状态 */
  download: GptSovitsDownloadState
  /** 音色列表 */
  voices: GptSovitsVoiceList
  /** 服务是否在线 */
  service: boolean
  /** 模型是否加载 */
  loaded: boolean
  /** 最近一次服务启动失败原因（服务在线时为空） */
  serviceFailure?: string
  /** 运行设置 */
  settings: GptSovitsRuntimeSettings
  /** 数据目录 */
  dataDir: string
}

/** 快捷语音生成结果 */
export interface GptSovitsQuickSynthResult {
  /** 生成文件绝对路径 */
  path: string
  /** 实际合成的句段数 */
  sentences: number
  /** 文件字节数 */
  bytes: number
  /** 音频总时长秒数（按 PCM 估算） */
  durationSec: number
}

/** 训练阶段 key */
export type GptSovitsTrainStageKey =
  | 'collect'
  | 'separate'
  | 'slice'
  | 'asr'
  | 'dataset'
  | 'train_s2'
  | 'train_s1'
  | 'register'

/** 训练状态 */
export interface GptSovitsTrainStatus {
  /** 阶段 */
  phase: string
  /** 进度百分比 */
  percent?: number
  /** 提示文案 */
  message?: string
  /** 是否完成 */
  done?: boolean
  /** 是否失败 */
  error?: string
  /** 服务端运行标记 */
  running?: boolean
  /** 服务端完成标记 */
  ok?: boolean | null
  /** 当前阶段 key */
  stage?: string
  /** 当前阶段展示名 */
  stage_label?: string
  /** 阶段展示名列表 */
  pipeline?: string[]
  /** 有效素材秒数 */
  audio_seconds?: number
  /** 开始时间（Unix 秒） */
  started?: number
}

/** 动作请求 */
export interface GptSovitsActionRequest {
  /** 动作名 */
  action: string
  /** 负载 */
  payload?: Record<string, unknown>
}

/** 动作响应 */
export interface GptSovitsActionResponse {
  /** 是否成功 */
  ok: boolean
  /** 失败原因 */
  error?: string
  /** 动作结果 */
  data?: unknown
}
