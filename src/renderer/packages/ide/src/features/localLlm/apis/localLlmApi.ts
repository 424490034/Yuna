/**
 * 本地 LLM 管理页的数据访问层。
 *
 * 管理操作走 nodeServer 的契约 POST 路由，实时推送与原生选择走契约 IPC 通道；
 * 本文件不持有运行状态，只负责传输、响应校验与统一错误抛出。
 */
import axios from 'axios';
import {
  type VisionChatResult,
  type VisionGatewayStatus,
  type VisionInputImage,
  type VisionPickedMedia,
  type VisionRepoFilesInfo,
  type VisionSkillActionResult,
  type VisionVideoFrames,
} from '../../../../../../../shared/localLlm/vision';
import {
  LOCAL_LLM_IPC_CHANNELS,
  LOCAL_LLM_BACKEND_KINDS,
  LOCAL_LLM_MANAGEMENT_ROUTES,
  type LocalLlmEstimateResponse,
  type LocalLlmGatewayRequestLogEntry,
  type LocalLlmDiscoverModel,
  type LocalLlmDiscoverFile,
  type LocalLlmModelDownloadStatus,
  type LocalLlmNetworkProbeResult,
  type LocalLlmNetworkOrderMode,
  type LocalLlmCleanupScan,
  type LocalLlmCleanupResult,
  type LocalLlmImportResponse,
  type LocalLlmMonitorSampleResponse,
  type LocalLlmDiagnoseFaultResponse,
  type LocalLlmDiscoverResolveResponse,
  type LocalLlmModelUpdateResponse,
  type LocalLlmBenchmarkResult,
  type LocalLlmQuantizeRequest,
  type LocalLlmQuantizeStatus,
  type LocalLlmImatrixRequest,
  type LocalLlmImatrixStatus,
  type LocalLlmAutoGpuLayersResponse,
  type LocalLlmHfConvertRequest,
  type LocalLlmHfConvertStatus,
  type LocalLlmLlamaBuildResponse,
  type LocalLlmModelBuildResponse,
  type LocalLlmGpuSweepRequest,
  type LocalLlmGpuSweepStatus,
  type LocalLlmLoraConvertRequest,
  type LocalLlmLoraConvertStatus,
  type LocalLlmAllModeDefaults,
  type LocalLlmAppMode,
  type LocalLlmModeDefaults,
  type LocalLlmLoadInstanceRequest,
  type LocalLlmLoadRequest,
  type LocalLlmLoadPreset,
  type LocalLlmLogTailResponse,
  type LocalLlmDistributionListing,
  type LocalLlmManagementRoutePath,
  type LocalLlmModulePickResult,
  type LocalLlmModuleSelection,
  type LocalLlmScanRequest,
  type LocalLlmSelectModuleRequest,
  type LocalLlmSnapshot,
  type LocalLlmUnloadInstanceRequest,
} from '../../../../../../../shared/localLlm/contracts';
import { validateLocalLlmSnapshot } from '../../../../../../../shared/localLlm/validation';
import type {
  Adventure,
  AdventureChange,
  AdventureEdit,
  AdventureJob,
  AdventureMeta,
  AdventureSetup,
  AdventureStarter,
  PlayRequest,
  RetryRequest,
} from '../../../../../../../shared/localLlm/adventure';
import type {
  LocalLlmBuildCleanupItem,
  LocalLlmBuildCleanupResult,
  LocalLlmBuildUpdateCheck,
  LocalLlmBuildUpdateStatus,
} from '../../../../../../../shared/localLlm/llamaBuildUpdate';
import type {
  WritingJob,
  WritingJobKind,
  WritingOutline,
  WritingProject,
  WritingProjectState,
  WritingProjectSummary,
} from '../../../../../../../shared/localLlm/writing';
import type {
  WritingBibleEntry,
  WritingBibleKind,
} from '../../../../../../../shared/localLlm/writing';
import type { WritingStateFact } from '../../../../../../../shared/localLlm/writing';
import type { WritingCheckResult } from '../../../../../../../shared/localLlm/writing';
import type { WritingHistoryItem } from '../../../../../../../shared/localLlm/writing';
import type { WritingTrashItem } from '../../../../../../../shared/localLlm/writing';
import type { WritingStateChange } from '../../../../../../../shared/localLlm/writingState';
import type { WebToolSettings } from '../../../../../../../shared/localLlm/web';
import type { SavedPrompt } from '../../../../../../../shared/localLlm/prompts';
import type {
  JudgeJob,
  JudgeProgress,
  JudgeVerdictEvent,
} from '../../../../../../../shared/localLlm/judge';
import type {
  BenchPrompt,
  BenchRunEntry,
  WritingBenchRun,
} from '../../../../../../../shared/localLlm/writingBench';
import type {
  ApiRequestLog,
  ApiServerSettings,
  ApiServerStatus,
} from '../../../../../../../shared/localLlm/apiServer';
import type {
  CloudCatalog,
  CloudErrorKind,
  CloudModelPatch,
  CloudOptions,
  CloudState,
} from '../../../../../../../shared/localLlm/cloud';
import type {
  VoiceGet,
  VoiceSettings,
  VoiceStatus,
} from '../../../../../../../shared/localLlm/voice';
import type {
  RagFolder,
  RagHit,
  RagChatSource,
  RagSettings,
} from '../../../../../../../shared/localLlm/rag';
import type { PythonToolSettings } from '../../../../../../../shared/localLlm/python';
import type { PhonePairing, PhoneStatus } from '../../../../../../../shared/localLlm/phone';
import type {
  MachineLists,
  MarkMachineRequest,
  OfferFilter,
  OfferSearch,
  RemoteOffer,
  VastInstance,
  VastStatus,
} from '../../../../../../../shared/localLlm/remote';
import type { RemoteOpState } from '../../../../../../../shared/localLlm/remoteOps';
import type { RemoteTunnelInfo } from '../../../../../../../shared/localLlm/remoteTunnels';
import type {
  DatasetCreate,
  DatasetItem,
  DatasetRun,
  DatasetSummary,
  DatasetVerdict,
} from '../../../../../../../shared/localLlm/dataset';
import type {
  WritingChapterProposal,
  WritingGuidedState,
  WritingSceneProposal,
} from '../../../../../../../shared/localLlm/writing';
import type {
  ReClone,
  ReChatResponse,
  ReOverview,
  ReSession,
  ReSessionPatch,
  ReSessionSummary,
  ReTraceInfo,
  ReToolInfo,
} from '../../../../../../../shared/localLlm/re';
import type {
  RePracticeGrade,
  RePracticeInfo,
  ReSettings,
} from '../../../../../../../shared/localLlm/rePractice';
import type { ReBatchStatus } from '../../../../../../../shared/localLlm/reBatch';
import { getServePort } from '../../../config/setupAxios';

// 管理页使用的 preload 最小能力形状
interface LocalLlmIpcRenderer {
  // 调用主进程通道并等待结果
  invokeMessage?: (channel: string, args?: unknown[]) => Promise<unknown>;
  // 订阅主进程推送并返回移除函数
  on?: (channel: string, listener: (...args: unknown[]) => void) => (() => void) | undefined;
}

// 本地 LLM 管理数据访问接口
export interface LocalLlmApi {
  // 监听主进程推送的快照
  onSnapshotChanged: (listener: (snapshot: LocalLlmSnapshot) => void) => () => void;
  // 建立当前窗口的 IPC 订阅
  subscribe: () => Promise<void>;
  // 退出当前窗口的 IPC 订阅
  unsubscribe: () => Promise<void>;
  // 通过 IPC 拉取一次完整快照
  requestSnapshot: () => Promise<LocalLlmSnapshot>;
  // 打开原生选择框并返回 selection 或取消
  pickModule: (kind: 'folder' | 'file') => Promise<LocalLlmModulePickResult>;
  // 选择数据集输入文件并读取文本
  pickDatasetInputFile: () => Promise<{ text: string; file: string } | null>;
  // 读取当前派生快照
  readSnapshot: () => Promise<LocalLlmSnapshot>;
  // 保存模块选择并触发校验
  selectModule: (selection: LocalLlmModuleSelection) => Promise<LocalLlmSnapshot>;
  // 清除当前模块配置
  clearModule: () => Promise<LocalLlmSnapshot>;
  // 重新扫描模型目录
  scanModels: (request?: LocalLlmScanRequest) => Promise<LocalLlmSnapshot>;
  // 请求加载模型实例
  loadInstance: (request: LocalLlmLoadInstanceRequest) => Promise<LocalLlmSnapshot>;
  // 请求卸载模型实例
  unloadInstance: (request: LocalLlmUnloadInstanceRequest) => Promise<LocalLlmSnapshot>;
  // 读取受信分发清单中可安装的模块版本
  listInstallableModules: () => Promise<LocalLlmDistributionListing['modules']>;
  // 安装受信分发清单中的指定版本并返回最新快照
  installModule: (request: { moduleId: string; moduleVersion: string }) => Promise<LocalLlmSnapshot>;
  // 按加载预设估算显存/内存占用
  estimateMemory: (request: LocalLlmLoadRequest) => Promise<LocalLlmEstimateResponse>;
  // 读取最近修改的模块日志尾部
  readLogTail: (maxLines?: number) => Promise<LocalLlmLogTailResponse>;
  // 读取本地网关最近请求用量
  readGatewayRequestLog: () => Promise<LocalLlmGatewayRequestLogEntry[]>;
  // 搜索 Hugging Face 上的 GGUF 仓库
  discoverModels: (query: string, limit?: number) => Promise<LocalLlmDiscoverModel[]>;
  // 读取 Hugging Face 仓库的 GGUF 文件详情
  discoverModelFiles: (id: string) => Promise<LocalLlmDiscoverFile[]>;
  // 开始下载 Discover 中的 GGUF 文件
  startDiscoverDownload: (input: {
    repoId: string;
    fileName: string;
    sha256?: string | null;
    sizeBytes?: number | null;
    replace?: boolean;
    source?: 'modelscope';
  }) => Promise<LocalLlmModelDownloadStatus>;
  // ModelScope 搜索 GGUF 仓库
  modelscopeSearch: (input: { query: string; limit?: number }) => Promise<LocalLlmDiscoverModel[]>;
  // ModelScope 仓库文件详情
  modelscopeFiles: (id: string) => Promise<LocalLlmDiscoverFile[]>;
  // 本地模型文件夹导入预览或执行
  modelsImport: (input: { mode: 'preview' | 'apply'; dir?: string; strategy?: 'hardlink' | 'copy' }) => Promise<LocalLlmImportResponse>;
  // 监控采样
  monitorSample: () => Promise<LocalLlmMonitorSampleResponse>;
  // 最近引擎启动故障智能诊断
  diagnoseLastFault: () => Promise<LocalLlmDiagnoseFaultResponse>;
  // 通过链接或 owner/repo 直接解析仓库文件
  discoverResolve: (input: string) => Promise<LocalLlmDiscoverResolveResponse>;
  // 解析视觉模型仓库的主权重与配套 mmproj 投影文件
  visionResolveRepo: (input: { repoId: string; source?: 'modelscope' | 'huggingface' }) => Promise<VisionRepoFilesInfo>;
  // 弹出系统文件框选择图片或视频
  visionPickMedia: (input: { kind: 'image' | 'video' }) => Promise<VisionPickedMedia>;
  // 从本地视频抽取均匀时间点的画面帧
  visionExtractFrames: (input: { videoPath: string; frameCount?: number }) => Promise<VisionVideoFrames>;
  // 多模态视觉模型问答（图片或视频帧序列）
  visionChat: (input: {
    modelId: string;
    prompt: string;
    images: VisionInputImage[];
    maxTokens?: number;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
  }) => Promise<VisionChatResult>;
  // 查询对外视觉 MCP 服务运行状态与接入配置
  visionGatewayStatus: () => Promise<VisionGatewayStatus>;
  // 启动本地 HTTP MCP 服务（port 为 0 时自动分配空闲端口）
  visionGatewayStart: (input: { port?: number }) => Promise<VisionGatewayStatus>;
  // 停止对外视觉 MCP 服务
  visionGatewayStop: () => Promise<VisionGatewayStatus>;
  // Skill 包导出到文件夹、安装到本应用 Skills 库或卸载
  visionSkillInstall: (input: { action: 'export' | 'install' | 'uninstall' }) => Promise<VisionSkillActionResult>;
  visionClientConfigInstall: (input: { target: string }) => Promise<{ ok: boolean; path?: string; url?: string; error?: string }>;
  // 网络源可达性与延迟体检
  networkProbe: () => Promise<LocalLlmNetworkProbeResult>;
  // 读取或设置模型下载源优先顺序
  networkOrder: (order?: LocalLlmNetworkOrderMode) => Promise<{ order: LocalLlmNetworkOrderMode }>;
  // 扫描模型目录残留
  cacheScan: () => Promise<LocalLlmCleanupScan>;
  // 清理残留文件
  cacheClean: (paths: string[]) => Promise<LocalLlmCleanupResult>;
  // 查询 Discover 下载任务状态
  getDiscoverDownloadStatus: (taskId: string) => Promise<LocalLlmModelDownloadStatus>;
  // 查询全部模型下载任务列表
  listDownloads: () => Promise<LocalLlmModelDownloadStatus[]>;
  // 暂停指定下载任务（保留断点）
  pauseDownload: (taskId: string) => Promise<LocalLlmModelDownloadStatus>;
  // 继续/重试指定下载任务（断点续传）
  resumeDownload: (taskId: string) => Promise<LocalLlmModelDownloadStatus>;
  // 取消 Discover 下载任务
  cancelDiscoverDownload: (taskId: string) => Promise<LocalLlmModelDownloadStatus>;
  // 检查已下载模型是否有远端更新
  checkModelUpdates: () => Promise<LocalLlmModelUpdateResponse>;
  // 对已加载本地模型跑一次简短速度测试
  benchmarkModel: (input: {
    modelId: string;
    prompt?: string;
    maxTokens?: number;
    runs?: number;
  }) => Promise<LocalLlmBenchmarkResult>;
  // 自动查找当前预算下可放下的最大 GPU 层数
  autoGpuLayers: (request: LocalLlmLoadRequest) => Promise<LocalLlmAutoGpuLayersResponse>;
  // 开始 GGUF 量化任务
  quantizeModel: (input: LocalLlmQuantizeRequest) => Promise<LocalLlmQuantizeStatus>;
  // 查询 GGUF 量化任务状态
  getQuantizeStatus: (taskId: string) => Promise<LocalLlmQuantizeStatus>;
  // 取消 GGUF 量化任务
  cancelQuantize: (taskId: string) => Promise<LocalLlmQuantizeStatus>;
  // 从文本生成 imatrix
  generateImatrix: (input: LocalLlmImatrixRequest) => Promise<LocalLlmImatrixStatus>;
  // 查询 imatrix 生成任务状态
  getImatrixStatus: (taskId: string) => Promise<LocalLlmImatrixStatus>;
  // 取消 imatrix 生成任务
  cancelImatrix: (taskId: string) => Promise<LocalLlmImatrixStatus>;
  // 把 HF 模型目录转换为 GGUF
  convertHfToGguf: (input: LocalLlmHfConvertRequest) => Promise<LocalLlmHfConvertStatus>;
  // 查询 HF 转 GGUF 任务状态
  getHfConvertStatus: (taskId: string) => Promise<LocalLlmHfConvertStatus>;
  // 取消 HF 转 GGUF 任务
  cancelHfConvert: (taskId: string) => Promise<LocalLlmHfConvertStatus>;
  // 读取自定义 llama.cpp 构建目录
  getLlamaBuild: () => Promise<LocalLlmLlamaBuildResponse>;
  // 设置或清除自定义 llama.cpp 构建目录
  setLlamaBuild: (directory: string | null) => Promise<LocalLlmLlamaBuildResponse>;
  // 读取某个模型固定的 llama.cpp 构建目录
  getModelBuild: (modelId: string) => Promise<LocalLlmModelBuildResponse>;
  // 设置或清除某个模型固定的 llama.cpp 构建目录
  setModelBuild: (
    modelId: string,
    directory: string | null,
  ) => Promise<LocalLlmModelBuildResponse>;
  // 开始 GPU 层数加载参数扫描
  startGpuSweep: (input: LocalLlmGpuSweepRequest) => Promise<LocalLlmGpuSweepStatus>;
  // 查询 GPU 层数扫描状态
  getGpuSweepStatus: (taskId: string) => Promise<LocalLlmGpuSweepStatus>;
  // 把 PEFT LoRA 目录转换为 GGUF 适配器
  convertLoraToGguf: (input: LocalLlmLoraConvertRequest) => Promise<LocalLlmLoraConvertStatus>;
  // 查询 PEFT LoRA 转换任务状态
  getLoraConvertStatus: (taskId: string) => Promise<LocalLlmLoraConvertStatus>;
  // 取消 PEFT LoRA 转换任务
  cancelLoraConvert: (taskId: string) => Promise<LocalLlmLoraConvertStatus>;
  // 读取全部模型的按模式覆盖设置
  getModeDefaults: () => Promise<LocalLlmAllModeDefaults>;
  // 设置或清除某模型某模式的覆盖设置
  setModeDefaults: (
    modelId: string,
    mode: LocalLlmAppMode,
    defaults: LocalLlmModeDefaults | null,
  ) => Promise<LocalLlmModeDefaults | null>;
  // 列出全部冒险
  adventureList: () => Promise<AdventureMeta[]>;
  // 读取单个冒险
  adventureGet: (id: string) => Promise<Adventure>;
  // 创建冒险
  adventureCreate: (setup: Partial<AdventureSetup>) => Promise<Adventure>;
  // 更新冒险设置
  adventureUpdateSetup: (id: string, patch: Partial<AdventureSetup>) => Promise<AdventureChange>;
  // 设置重新打开的位置
  adventureSetCurrent: (id: string, nodeId: string) => Promise<AdventureChange>;
  // 手工编辑一个段落
  adventureEdit: (edit: AdventureEdit) => Promise<AdventureChange>;
  // 删除一个冒险
  adventureDelete: (id: string) => Promise<void>;
  // 删除段落分支
  adventureDeleteBranch: (id: string, nodeId: string, rev: number) => Promise<AdventureChange>;
  // 开始写新段落
  adventurePlay: (request: PlayRequest) => Promise<AdventureJob>;
  // 重试段落或选项
  adventureRetry: (request: RetryRequest) => Promise<AdventureJob>;
  // 列出冒险任务
  adventureJobs: (adventureId: string) => Promise<AdventureJob[]>;
  // 中止任务
  adventureAbort: (jobId: string) => Promise<void>;
  // 忘掉任务
  adventureDismiss: (jobId: string) => Promise<void>;
  // 读取预设开局
  adventureStarters: () => Promise<AdventureStarter[]>;
  // 读取可用模型列表
  adventureModels: (input?: { includeRemote?: boolean }) => Promise<{ id: string; name: string; loaded: boolean }[]>;
  // 导出 Markdown
  adventureExport: (id: string, nodeId?: string | null) => Promise<{ markdown: string; fileName: string }>;
  // 检查 llama.cpp 构建更新
  buildUpdateCheck: () => Promise<LocalLlmBuildUpdateCheck>;
  // 查询构建更新状态
  buildUpdateStatus: () => Promise<LocalLlmBuildUpdateStatus>;
  // 开始构建更新
  buildUpdateStart: (build: number) => Promise<LocalLlmBuildUpdateStatus>;
  // 取消构建更新
  buildUpdateCancel: () => Promise<void>;
  // 切换到已就绪的构建
  buildUpdateSwitch: (dir: string) => Promise<{ ok: boolean; error?: string }>;
  // 列出可清理的旧构建
  buildUpdateCleanupList: () => Promise<LocalLlmBuildCleanupItem[]>;
  // 清理旧构建
  buildUpdateCleanup: (dirs: string[]) => Promise<LocalLlmBuildCleanupResult>;
  // 列出写作项目
  writingList: () => Promise<WritingProjectSummary[]>;
  // 读取写作项目
  writingGet: (id: string) => Promise<WritingProjectState>;
  // 创建写作项目
  writingCreate: (title: string) => Promise<WritingProject>;
  // 更新写作项目
  writingUpdate: (
    id: string,
    patch: { title?: string; modelId?: string | null },
  ) => Promise<WritingProject>;
  // 保存写作大纲
  writingSaveOutline: (id: string, outline: WritingOutline) => Promise<WritingOutline>;
  // 保存场景正文
  writingSaveScene: (
    projectId: string,
    sceneId: string,
    text: string,
    baseHash?: string,
  ) => Promise<{ ok: boolean; saved: boolean }>;
  // 删除写作项目
  writingDelete: (id: string) => Promise<void>;
  // 开始写作生成
  writingStart: (
    projectId: string,
    sceneId: string,
    kind: WritingJobKind,
    webSearch?: boolean,
  ) => Promise<WritingJob>;
  // 列出写作任务
  writingJobs: (projectId: string) => Promise<WritingJob[]>;
  // 中止写作任务
  writingAbort: (jobId: string) => Promise<void>;
  // 忘掉写作任务
  writingDismiss: (jobId: string) => Promise<void>;
  // 列出写作设定集条目
  writingBibleList: (id: string) => Promise<WritingBibleEntry[]>;
  // 新建写作设定集条目
  writingBibleCreate: (
    id: string,
    name: string,
    kind: WritingBibleKind,
  ) => Promise<WritingBibleEntry>;
  // 保存写作设定集条目
  writingBibleSave: (id: string, entry: WritingBibleEntry) => Promise<WritingBibleEntry>;
  // 删除写作设定集条目
  writingBibleDelete: (id: string, entryId: string) => Promise<void>;
  // 列出写作状态事实
  writingStateList: (id: string) => Promise<WritingStateFact[]>;
  // 新增写作状态事实
  writingStateAdd: (
    id: string,
    fact: Omit<WritingStateFact, 'id'>,
  ) => Promise<WritingStateFact>;
  // 结束一条写作状态事实
  writingStateEnd: (id: string, factId: string, until: string) => Promise<void>;
  // 删除写作状态事实
  writingStateDelete: (id: string, factId: string) => Promise<void>;
  // 从场景提取状态更新建议
  writingStateUpdateSuggest: (id: string, sceneId: string) => Promise<WritingStateChange[]>;
  // 检查一个写作场景
  writingCheck: (id: string, sceneId: string) => Promise<WritingCheckResult>;
  // 读取写作检查结果
  writingChecks: (id: string) => Promise<Record<string, WritingCheckResult>>;
  // 忽略写作检查的一条发现
  writingCheckDismiss: (
    id: string,
    sceneId: string,
    index: number,
  ) => Promise<WritingCheckResult | null>;
  // 列出写作场景历史快照
  writingHistoryList: (id: string, sceneId: string) => Promise<WritingHistoryItem[]>;
  // 读取写作历史快照文本
  writingHistoryRead: (id: string, snapshot: string) => Promise<string>;
  // 恢复写作历史快照
  writingHistoryRestore: (id: string, sceneId: string, snapshot: string) => Promise<string>;
  // 读取写作 guided 状态
  writingGuidedGet: (id: string) => Promise<WritingGuidedState>;
  // 保存写作 guided 状态
  writingGuidedSave: (id: string, guided: WritingGuidedState) => Promise<WritingGuidedState>;
  // guided 规划章节
  writingGuidedPlanChapters: (id: string) => Promise<WritingChapterProposal[]>;
  // 幕规划
  writingGuidedPlanActs: (id: string) => Promise<{ title: string; intent: string }[]>;
  // guided 规划场景
  writingGuidedPlanScenes: (id: string, chapterId: string) => Promise<WritingSceneProposal[]>;
  // 列出写作回收站
  writingTrashList: () => Promise<WritingTrashItem[]>;
  // 从回收站恢复写作项目
  writingTrashRestore: (trashId: string) => Promise<WritingProject>;
  // 彻底删除回收站项目
  writingTrashPurge: (trashId: string) => Promise<void>;
  // 保存写作风格说明
  writingStyleSave: (id: string, text: string) => Promise<string>;
  // 写作角色访谈
  writingInterview: (
    id: string,
    entryId: string,
    messages: { role: 'user' | 'assistant'; content: string }[],
  ) => Promise<string>;
  // 导出写作全书
  writingExport: (
    id: string,
    format: 'markdown' | 'text',
  ) => Promise<{ path: string; words: number }>;
  // 数据集
  datasetList: () => Promise<DatasetSummary[]>;
  datasetGet: (id: string) => Promise<DatasetRun>;
  datasetCreate: (req: DatasetCreate) => Promise<DatasetRun>;
  datasetStart: (id: string) => Promise<DatasetRun>;
  datasetStop: (id: string, now: boolean) => Promise<void>;
  datasetMark: (
    id: string,
    itemId: string,
    patch: { verdict?: DatasetVerdict; edited?: string | null },
  ) => Promise<DatasetItem>;
  datasetRetry: (id: string, itemIds: string[]) => Promise<DatasetRun>;
  datasetDelete: (id: string) => Promise<void>;
  datasetExport: (
    id: string,
    undecided: boolean,
  ) => Promise<{ outDir: string; train: number; pairs: number; dropped: Record<string, number> }>;
  // 网页工具设置
  webSettingsGet: () => Promise<WebToolSettings>;
  webSettingsSave: (settings: WebToolSettings) => Promise<WebToolSettings>;
  // 提示词库
  promptsList: () => Promise<SavedPrompt[]>;
  promptsSave: (prompt: { id?: string; title: string; text: string }) => Promise<SavedPrompt[]>;
  promptsDelete: (id: string) => Promise<SavedPrompt[]>;
  promptsUsed: (id: string) => Promise<void>;
  promptsImport: (text: string) => Promise<{ added: number; skipped: number; list: SavedPrompt[] }>;
  promptsExport: () => Promise<{ count: number; json: string }>;
  // 评审模型
  judgeStart: (job: JudgeJob) => Promise<{ jobId: string }>;
  judgeStop: (jobId: string) => Promise<void>;
  judgeActive: () => Promise<JudgeProgress[]>;
  judgeVerdicts: (jobId: string) => Promise<JudgeVerdictEvent[]>;
  // 写作基准
  wbenchList: () => Promise<BenchRunEntry[]>;
  wbenchGet: (id: string) => Promise<WritingBenchRun>;
  wbenchSave: (run: WritingBenchRun) => Promise<WritingBenchRun>;
  wbenchDelete: (id: string) => Promise<void>;
  wbenchPrompts: () => Promise<BenchPrompt[]>;
  documentPickText: () => Promise<{
    ok: boolean;
    fileName?: string;
    text?: string;
    error?: string;
    truncated?: boolean;
  }>;
  wbenchSavePrompts: (prompts: BenchPrompt[]) => Promise<BenchPrompt[]>;
  wbenchStart: (id: string) => Promise<WritingBenchRun>;
  wbenchStop: (id: string) => Promise<void>;
  // 本地 API 服务器
  apiServerStatus: () => Promise<ApiServerStatus>;
  apiServerLogs: () => Promise<ApiRequestLog[]>;
  apiServerSettingsGet: () => Promise<ApiServerSettings>;
  apiServerSettingsSave: (settings: ApiServerSettings) => Promise<ApiServerSettings>;
  apiServerStart: () => Promise<ApiServerStatus>;
  apiServerStop: () => Promise<ApiServerStatus>;
  // OpenRouter 云模型
  cloudState: () => Promise<CloudState>;
  cloudSetKey: (key: string) => Promise<CloudState>;
  cloudCheckKey: () => Promise<CloudState>;
  cloudCatalog: (refresh: boolean) => Promise<CloudCatalog>;
  cloudAddModel: (slug: string) => Promise<CloudState>;
  cloudUpdateModel: (slug: string, patch: CloudModelPatch) => Promise<CloudState>;
  cloudRemoveModel: (slug: string) => Promise<CloudState>;
  cloudSetOptions: (patch: Partial<CloudOptions>) => Promise<CloudState>;
  cloudChat: (
    request: Record<string, unknown>,
  ) => Promise<{ ok: true; value: unknown; cost: number } | { ok: false; error: string; kind: CloudErrorKind }>;
  // 语音
  voiceStatus: () => Promise<VoiceStatus>;
  voiceTranscribe: (wavBase64: string) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
  voiceSpeak: (
    id: string,
    text: string,
  ) => Promise<
    { ok: true; parts: { part: number; wavBase64: string; last: boolean }[] } | { ok: false; error: string }
  >;
  voiceStopSpeaking: () => Promise<void>;
  voiceGet: (what: VoiceGet) => Promise<{ ok: true } | { ok: false; error: string }>;
  voiceCancelGet: () => Promise<void>;
  voiceSettingsGet: () => Promise<VoiceSettings>;
  voiceSettingsSave: (settings: VoiceSettings) => Promise<VoiceSettings>;
  // 文档 RAG
  ragList: () => Promise<RagFolder[]>;
  ragAdd: (path: string) => Promise<{ ok: true; folder: RagFolder } | { ok: false; error: string }>;
  ragRemove: (id: string) => Promise<void>;
  ragReindex: (id: string, full?: boolean) => Promise<void>;
  ragSearch: (
    folderIds: string[],
    query: string,
  ) => Promise<{ ok: true; hits: RagHit[] } | { ok: false; error: string }>;
  ragSettingsGet: () => Promise<RagSettings>;
  ragSettingsSave: (settings: RagSettings) => Promise<RagSettings>;
  // PDF 读取
  readPdf: (input: {
    path: string;
    pages?: string | null;
    query?: string;
    offset?: number;
  }) => Promise<{ text: string; isError: boolean }>;
  // Python 沙箱工具
  pythonSettingsGet: () => Promise<PythonToolSettings>;
  pythonSettingsSave: (settings: PythonToolSettings) => Promise<PythonToolSettings>;
  pythonRun: (
    code: string,
    timeoutSeconds?: number,
  ) => Promise<{ text: string; isError: boolean }>;
  // 手机访问
  phoneStatus: () => Promise<PhoneStatus>;
  phoneSetEnabled: (enabled: boolean) => Promise<PhoneStatus>;
  phonePairing: () => Promise<PhonePairing>;
  phoneNewToken: () => Promise<PhonePairing>;
  phoneDisconnect: (clientId: string) => Promise<void>;
  // vast.ai 租用
  vastStatus: () => Promise<VastStatus>;
  vastSetKey: (key: string) => Promise<VastStatus>;
  vastOffers: (filter: OfferFilter) => Promise<{ offers: RemoteOffer[]; hidden: RemoteOffer[]; ignoreError: string | null }>;
  vastInstances: () => Promise<VastInstance[]>;
  vastInstanceAction: (id: number, action: 'start' | 'stop' | 'destroy') => Promise<void>;
  vastMachines: () => Promise<MachineLists>;
  vastMarkMachine: (kind: 'ignore' | 'favorite', req: MarkMachineRequest) => Promise<MachineLists>;
  vastUnmarkMachine: (kind: 'ignore' | 'favorite', machineId: number) => Promise<MachineLists>;
  // vast.ai 租用
  vastRent: (offerId: number, diskGb: number, label: string) => Promise<{ contractId: number }>;
  vastRentals: () => Promise<{ app: number[]; attached: number[] }>;
  vastAttach: (instanceId: number) => Promise<{ app: number[]; attached: number[] }>;
  vastDetach: (instanceId: number) => Promise<{ app: number[]; attached: number[] }>;
  // 租用实例 ssh 探测
  remoteProbe: (
    instanceId: number,
  ) => Promise<
    | {
        ok: true;
        probe: {
          gpus: { index: number; name: string; totalMiB: number; usedMiB: number; utilization: number }[];
          diskFreeGb: number;
          os: string;
          hasLlama: boolean;
        };
        note: string | null;
      }
    | { ok: false; error: string; kind?: string }
  >;
  // 忘掉实例主机密钥
  remoteForgetHostkey: (instanceId: number) => Promise<{ ok: true }>;
  // 启动租用实例后台操作
  remoteOpsStart: (input: {
    kind: 'install' | 'start' | 'status' | 'stop' | 'download' | 'upload';
    instanceId: number;
    modelPath?: string;
    name?: string;
    port?: number;
    ctxSize?: number;
    mmprojPath?: string;
    repo?: string;
    folder?: string;
    localPath?: string;
  }) => Promise<RemoteOpState>;
  // 查询后台操作状态
  remoteOpsStatus: () => Promise<RemoteOpState>;
  // 租用实例隧道
  remoteTunnelOpen: (instanceId: number, port?: number, name?: string) => Promise<RemoteTunnelInfo>;
  remoteTunnelClose: (key: string) => Promise<{ ok: boolean }>;
  remoteTunnelList: () => Promise<RemoteTunnelInfo[]>;
  // 实例上的模型文件
  remoteModelFiles: (
    instanceId: number,
  ) => Promise<{ files: { path: string; size: number; name: string }[] } | { error: string }>;
  // 写作训练记录
  writingRecordsInfo: () => Promise<{
    count: number;
    bytes: number;
    lastAt: number | null;
    file: string;
    journal?: { lines: number; file: string };
  }>;
  writingRecordsExport: () => Promise<{ file: string; count: number }>;
  writingRecordsClear: () => Promise<void>;
  // Office 文本读取
  officeRead: (
    path: string,
  ) => Promise<
    | { ok: true; text: { kind: 'docx' | 'pptx' | 'xlsx'; text: string; count?: number; cut?: boolean } }
    | { ok: false; error: string }
  >;
  // 设定条目辅助
  writingAssist: (input: {
    projectId: string;
    kind: 'options' | 'suggest';
    entryId?: string;
    entryKind?: string;
  }) => Promise<{ ok: true; options?: string[]; cards?: { name: string; line: string }[] }>;
  // 列出 REA MCP 工具
  reTools: () => Promise<ReToolInfo[]>;
  // 列出 RE 会话
  reSessions: () => Promise<ReSessionSummary[]>;
  // 读取 RE 会话
  reSessionGet: (id: string) => Promise<ReSession | null>;
  // 新建 RE 会话
  reSessionCreate: (
    title?: string,
    modelId?: string | null,
    clone?: ReClone | null,
  ) => Promise<ReSession>;
  // 删除 RE 会话
  reSessionDelete: (id: string) => Promise<void>;
  // RE 会话发送消息（工具循环）
  reTurn: (sessionId: string, text: string) => Promise<ReChatResponse>;
  // 更新 RE 会话字段
  reSessionUpdate: (id: string, patch: ReSessionPatch) => Promise<ReSession | null>;
  // 读取 RE 会话轨迹摘要
  reTraces: () => Promise<ReTraceInfo[]>;
  // RE 总览
  reOverview: () => Promise<ReOverview>;
  // 导出 RE 轨迹
  reTracesExport: () => Promise<{ path: string; count: number }>;
  // 开始 RE 批量运行
  reBatchStart: (taskIds?: string[], lanes?: number) => Promise<ReBatchStatus>;
  reBatchStop: () => Promise<ReBatchStatus>;
  // 查询 RE 批量运行状态
  reBatchStatus: () => Promise<ReBatchStatus>;
  // 读取 RE 设置
  reSettingsGet: () => Promise<ReSettings>;
  // 保存 RE 设置
  reSettingsSave: (settings: ReSettings) => Promise<ReSettings>;
  // 列出 RE 练习
  rePracticeList: () => Promise<RePracticeInfo>;
  // 评分 RE 练习答案
  rePracticeGrade: (taskId: string, answer: string) => Promise<RePracticeGrade>;
  // Coding 模式对话
  codingChat: (input: {
    modelId: string | null;
    messages: { role: 'user' | 'assistant'; content: string }[];
    folderIds?: string[];
    webSearch?: boolean;
  }) => Promise<{ text: string; sources: RagChatSource[]; webSources?: Array<{ title: string; url: string }> }>;
  // Reverse engineering 模式对话
  reChat: (input: {
    modelId: string | null;
    messages: { role: 'user' | 'assistant'; content: string }[];
  }) => Promise<{ text: string }>;
  // 读取模型最近一次加载使用的预设
  getLoadedPreset: (modelId: string) => Promise<LocalLlmLoadPreset | null>;
}

// 读取 preload 暴露的 IPC 桥
function readIpcRenderer(): LocalLlmIpcRenderer | null {
  // 非 Electron 环境没有注入桥
  const electron = (
    window as unknown as { electron?: { ipcRenderer?: LocalLlmIpcRenderer } }
  ).electron;
  const ipc = electron?.ipcRenderer;
  if (!ipc || typeof ipc.invokeMessage !== 'function' || typeof ipc.on !== 'function') {
    return null;
  }
  return ipc;
}

// 调用一个无参数 IPC 通道
async function invokeIpc(channel: string): Promise<unknown> {
  // 缺少桥时抛出，由调用方转换为统一提示
  const ipc = readIpcRenderer();
  if (!ipc?.invokeMessage) {
    throw new Error('local_llm_ipc_unavailable');
  }
  return ipc.invokeMessage(channel, []);
}

// 兼容裸快照、{ snapshot } 包装与成功信封三种返回形态
function unwrapSnapshot(input: unknown): unknown {
  if (input && typeof input === 'object') {
    // 只读的包装字段
    const record = input as { snapshot?: unknown; value?: unknown; ok?: unknown };
    if ('snapshot' in record) {
      return record.snapshot;
    }
    if (record.ok === true && 'value' in record) {
      return record.value;
    }
  }
  return input;
}

// 校验并返回快照，响应非法时抛出统一内部错误
function parseSnapshot(input: unknown): LocalLlmSnapshot {
  // 契约校验同时保证 userMessage 只能为统一文案
  const parsed = validateLocalLlmSnapshot(unwrapSnapshot(input));
  if (!parsed.ok) {
    throw new Error('local_llm_snapshot_invalid');
  }
  return parsed.value;
}

// 校验原生选择框返回值
function parseSelection(raw: unknown): LocalLlmModulePickResult {
  // 取消选择
  if (raw === null || raw === undefined) {
    return null;
  }
  // 只接受契约声明的三种来源
  const record = raw as { kind?: unknown; path?: unknown };
  const kind = record.kind;
  if (
    (kind === 'folder' || kind === 'file' || kind === 'manifest') &&
    typeof record.path === 'string' &&
    record.path.length > 0
  ) {
    return { kind, path: record.path };
  }
  throw new Error('local_llm_selection_invalid');
}

// 向管理路由提交 JSON 并返回原始响应
async function postManagementRaw(
  path: LocalLlmManagementRoutePath,
  body: unknown,
  timeoutMs = 30000,
): Promise<unknown> {
  // 单独的请求实例不经过全局提示拦截器，失败文案由页面统一映射
  const response = await axios.request({
    url: `http://127.0.0.1:${getServePort()}/api${path}`,
    method: 'POST',
    data: body,
    timeout: timeoutMs,
    adapter: 'fetch',
  });
  return response.data;
}

// 向管理路由提交 JSON 并解析最新快照
async function postManagement(
  path: LocalLlmManagementRoutePath,
  body: unknown,
): Promise<LocalLlmSnapshot> {
  return parseSnapshot(await postManagementRaw(path, body));
}

// 校验可安装版本列表响应
function parseDistributionListing(input: unknown): LocalLlmDistributionListing {
  const raw = input as { modules?: unknown } | null;
  if (!raw || !Array.isArray(raw.modules)) {
    throw new Error('local_llm_distribution_invalid');
  }
  const modules: LocalLlmDistributionListing['modules'] = [];
  for (const item of raw.modules) {
    const record = item as { moduleId?: unknown; moduleVersion?: unknown } | null;
    if (
      !record ||
      typeof record.moduleId !== 'string' ||
      typeof record.moduleVersion !== 'string'
    ) {
      throw new Error('local_llm_distribution_invalid');
    }
    modules.push({ moduleId: record.moduleId, moduleVersion: record.moduleVersion });
  }
  return { modules };
}

// 校验动态显存估算响应
function parseEstimateResponse(input: unknown): LocalLlmEstimateResponse {
  const raw = input as Record<string, unknown> | null;
  const isNonNegative = (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0;
  if (
    !raw ||
    !(LOCAL_LLM_BACKEND_KINDS as readonly string[]).includes(String(raw.backend)) ||
    !isNonNegative(raw.totalBytes) ||
    !isNonNegative(raw.vramBytes) ||
    !isNonNegative(raw.ramBytes) ||
    !isNonNegative(raw.memoryBudgetBytes) ||
    typeof raw.fits !== 'boolean'
  ) {
    throw new Error('local_llm_estimate_invalid');
  }
  return {
    backend: raw.backend as LocalLlmEstimateResponse['backend'],
    totalBytes: raw.totalBytes,
    vramBytes: raw.vramBytes,
    ramBytes: raw.ramBytes,
    memoryBudgetBytes: raw.memoryBudgetBytes,
    fits: raw.fits,
  };
}

// 校验日志尾部响应
function parseLogTailResponse(input: unknown): LocalLlmLogTailResponse {
  const raw = input as { file?: unknown; lines?: unknown } | null;
  if (
    !raw ||
    (raw.file !== null && typeof raw.file !== 'string') ||
    !Array.isArray(raw.lines) ||
    raw.lines.some((line) => typeof line !== 'string')
  ) {
    throw new Error('local_llm_log_tail_invalid');
  }
  return { file: raw.file, lines: raw.lines as string[] };
}

// 校验网关请求用量记录
function parseGatewayRequestLog(input: unknown): LocalLlmGatewayRequestLogEntry[] {
  const entries = (input as { entries?: unknown } | null)?.entries;
  if (!Array.isArray(entries)) {
    throw new Error('local_llm_gateway_request_log_invalid');
  }
  const numericFields = [
    'at',
    'inputTokens',
    'outputTokens',
    'cacheReadTokens',
    'cacheWriteTokens',
    'totalTokens',
  ] as const;
  return entries.map((item) => {
    const record = item as Record<string, unknown> | null;
    if (
      !record ||
      typeof record.gatewayId !== 'string' ||
      typeof record.gatewayName !== 'string' ||
      typeof record.providerId !== 'string' ||
      typeof record.modelId !== 'string' ||
      numericFields.some((field) => typeof record[field] !== 'number')
    ) {
      throw new Error('local_llm_gateway_request_log_invalid');
    }
    return {
      at: record.at as number,
      gatewayId: record.gatewayId,
      gatewayName: record.gatewayName,
      providerId: record.providerId,
      modelId: record.modelId,
      inputTokens: record.inputTokens as number,
      outputTokens: record.outputTokens as number,
      cacheReadTokens: record.cacheReadTokens as number,
      cacheWriteTokens: record.cacheWriteTokens as number,
      totalTokens: record.totalTokens as number,
    };
  });
}

// 校验 Hugging Face 搜索结果
function parseDiscoverModels(input: unknown): LocalLlmDiscoverModel[] {
  const models = (input as { models?: unknown } | null)?.models;
  if (!Array.isArray(models)) {
    throw new Error('local_llm_discover_invalid');
  }
  return models.map((item) => {
    const record = item as Record<string, unknown> | null;
    if (
      !record ||
      typeof record.id !== 'string' ||
      typeof record.downloads !== 'number' ||
      typeof record.likes !== 'number' ||
      typeof record.gated !== 'boolean' ||
      (record.lastModified !== null && typeof record.lastModified !== 'string') ||
      !Array.isArray(record.ggufFiles) ||
      record.ggufFiles.some((file) => typeof file !== 'string')
    ) {
      throw new Error('local_llm_discover_invalid');
    }
    return {
      id: record.id,
      downloads: record.downloads,
      likes: record.likes,
      gated: record.gated,
      lastModified: record.lastModified,
      ggufFiles: record.ggufFiles as string[],
    };
  });
}

// 校验仓库 GGUF 文件详情
function parseDiscoverFiles(input: unknown): LocalLlmDiscoverFile[] {
  const files = (input as { files?: unknown } | null)?.files;
  if (!Array.isArray(files)) {
    throw new Error('local_llm_discover_files_invalid');
  }
  const fitValues = ['fits', 'partial', 'too_large', 'unknown'];
  return files.map((item) => {
    const record = item as Record<string, unknown> | null;
    if (
      !record ||
      typeof record.name !== 'string' ||
      (record.sizeBytes !== null && typeof record.sizeBytes !== 'number') ||
      (record.quantization !== null && typeof record.quantization !== 'string') ||
      (record.sha256 !== null && typeof record.sha256 !== 'string') ||
      typeof record.fit !== 'string' ||
      !fitValues.includes(record.fit) ||
      typeof record.downloaded !== 'boolean'
    ) {
      throw new Error('local_llm_discover_files_invalid');
    }
    return {
      name: record.name,
      sizeBytes: record.sizeBytes,
      quantization: record.quantization,
      sha256: record.sha256,
      fit: record.fit as LocalLlmDiscoverFile['fit'],
      downloaded: record.downloaded,
    };
  });
}

// 校验 Discover 下载任务状态
function parseModelDownloadStatus(input: unknown): LocalLlmModelDownloadStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['queued', 'downloading', 'paused', 'verifying', 'done', 'failed', 'cancelled'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.repoId !== 'string' ||
    typeof record.fileName !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    typeof record.loadedBytes !== 'number' ||
    (record.totalBytes !== null && typeof record.totalBytes !== 'number') ||
    (record.error !== null && typeof record.error !== 'string')
  ) {
    throw new Error('local_llm_download_status_invalid');
  }
  return {
    taskId: record.taskId,
    repoId: record.repoId,
    fileName: record.fileName,
    state: record.state as LocalLlmModelDownloadStatus['state'],
    loadedBytes: record.loadedBytes,
    totalBytes: record.totalBytes,
    error: record.error,
    ...(typeof record.bytesPerSecond === 'number' ? { bytesPerSecond: record.bytesPerSecond } : {}),
    ...(typeof record.etaSeconds === 'number' || record.etaSeconds === null
      ? { etaSeconds: record.etaSeconds as number | null }
      : {}),
    ...(typeof record.createdAt === 'number' ? { createdAt: record.createdAt } : {}),
  };
}

// 校验模型更新检查响应
function parseModelUpdateResponse(input: unknown): LocalLlmModelUpdateResponse {
  const record = input as { checkedAt?: unknown; notices?: unknown } | null;
  const states = ['current', 'update', 'removed', 'missing'];
  if (!record || typeof record.checkedAt !== 'number' || !Array.isArray(record.notices)) {
    throw new Error('local_llm_model_updates_invalid');
  }
  const notices = record.notices.map((item) => {
    const notice = item as Record<string, unknown> | null;
    if (
      !notice ||
      typeof notice.repoId !== 'string' ||
      typeof notice.fileName !== 'string' ||
      typeof notice.state !== 'string' ||
      !states.includes(notice.state) ||
      (notice.remoteSizeBytes !== null && typeof notice.remoteSizeBytes !== 'number') ||
      (notice.remoteSha256 !== null && typeof notice.remoteSha256 !== 'string')
    ) {
      throw new Error('local_llm_model_updates_invalid');
    }
    return {
      repoId: notice.repoId,
      fileName: notice.fileName,
      state: notice.state as LocalLlmModelUpdateResponse['notices'][number]['state'],
      remoteSizeBytes: notice.remoteSizeBytes,
      remoteSha256: notice.remoteSha256,
    };
  });
  return { checkedAt: record.checkedAt, notices };
}

// 校验速度测试结果
function parseBenchmarkResult(input: unknown): LocalLlmBenchmarkResult {
  const record = input as Record<string, unknown> | null;
  if (
    !record ||
    typeof record.elapsedMs !== 'number' ||
    (record.promptTokens !== null && typeof record.promptTokens !== 'number') ||
    (record.completionTokens !== null && typeof record.completionTokens !== 'number') ||
    (record.tokensPerSecond !== null && typeof record.tokensPerSecond !== 'number') ||
    typeof record.outputChars !== 'number'
  ) {
    throw new Error('local_llm_benchmark_invalid');
  }
  const samples = record.samples;
  if (
    !Array.isArray(samples) ||
    typeof record.runs !== 'number' ||
    typeof record.medianElapsedMs !== 'number' ||
    (record.medianTokensPerSecond !== null && typeof record.medianTokensPerSecond !== 'number')
  ) {
    throw new Error('local_llm_benchmark_invalid');
  }
  return {
    elapsedMs: record.elapsedMs,
    promptTokens: record.promptTokens,
    completionTokens: record.completionTokens,
    tokensPerSecond: record.tokensPerSecond,
    outputChars: record.outputChars,
    runs: record.runs,
    samples: samples as LocalLlmBenchmarkResult['samples'],
    medianElapsedMs: record.medianElapsedMs,
    medianTokensPerSecond: record.medianTokensPerSecond,
  };
}

// 校验自动 GPU 层数结果
function parseAutoGpuLayers(input: unknown): LocalLlmAutoGpuLayersResponse {
  const record = input as { gpuLayers?: unknown; probes?: unknown } | null;
  if (
    !record ||
    (record.gpuLayers !== null && typeof record.gpuLayers !== 'number') ||
    typeof record.probes !== 'number'
  ) {
    throw new Error('local_llm_auto_gpu_layers_invalid');
  }
  return { gpuLayers: record.gpuLayers, probes: record.probes };
}

// 校验量化任务状态
function parseQuantizeStatus(input: unknown): LocalLlmQuantizeStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['running', 'done', 'failed', 'cancelled'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.modelId !== 'string' ||
    typeof record.type !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    (record.outputFileName !== null && typeof record.outputFileName !== 'string') ||
    (record.error !== null && typeof record.error !== 'string')
  ) {
    throw new Error('local_llm_quantize_status_invalid');
  }
  return {
    taskId: record.taskId,
    modelId: record.modelId,
    type: record.type as LocalLlmQuantizeStatus['type'],
    state: record.state as LocalLlmQuantizeStatus['state'],
    outputFileName: record.outputFileName,
    error: record.error,
  };
}

// 校验 imatrix 任务状态
function parseImatrixStatus(input: unknown): LocalLlmImatrixStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['running', 'done', 'failed', 'cancelled'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.modelId !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    (record.outputPath !== null && typeof record.outputPath !== 'string') ||
    (record.error !== null && typeof record.error !== 'string')
  ) {
    throw new Error('local_llm_imatrix_status_invalid');
  }
  return {
    taskId: record.taskId,
    modelId: record.modelId,
    state: record.state as LocalLlmImatrixStatus['state'],
    outputPath: record.outputPath,
    error: record.error,
  };
}

// 校验 HF 转 GGUF 任务状态
function parseHfConvertStatus(input: unknown): LocalLlmHfConvertStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['running', 'done', 'failed', 'cancelled'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.modelName !== 'string' ||
    typeof record.outType !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    (record.outputFileName !== null && typeof record.outputFileName !== 'string') ||
    (record.error !== null && typeof record.error !== 'string')
  ) {
    throw new Error('local_llm_hf_convert_status_invalid');
  }
  return {
    taskId: record.taskId,
    modelName: record.modelName,
    outType: record.outType,
    state: record.state as LocalLlmHfConvertStatus['state'],
    outputFileName: record.outputFileName,
    error: record.error,
  };
}

// 校验自定义 llama.cpp 构建响应
function parseLlamaBuild(input: unknown): LocalLlmLlamaBuildResponse {
  const record = input as { directory?: unknown; restartRequired?: unknown } | null;
  if (
    !record ||
    (record.directory !== null && typeof record.directory !== 'string') ||
    typeof record.restartRequired !== 'boolean'
  ) {
    throw new Error('local_llm_llama_build_invalid');
  }
  return { directory: record.directory, restartRequired: record.restartRequired };
}

// 校验模型级构建目录响应
function parseModelBuild(input: unknown): LocalLlmModelBuildResponse {
  const record = input as { modelId?: unknown; directory?: unknown } | null;
  if (
    !record ||
    typeof record.modelId !== 'string' ||
    (record.directory !== null && typeof record.directory !== 'string')
  ) {
    throw new Error('local_llm_model_build_invalid');
  }
  return { modelId: record.modelId, directory: record.directory };
}

// 校验 GPU 层数扫描状态
function parseGpuSweepStatus(input: unknown): LocalLlmGpuSweepStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['running', 'done', 'failed'];
  const rowStates = ['pending', 'running', 'done', 'failed'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.modelId !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    (record.error !== null && typeof record.error !== 'string') ||
    !Array.isArray(record.rows)
  ) {
    throw new Error('local_llm_gpu_sweep_invalid');
  }
  const rows = record.rows.map((item) => {
    const row = item as Record<string, unknown> | null;
    if (
      !row ||
      typeof row.gpuLayers !== 'number' ||
      (row.kvCacheType !== null && typeof row.kvCacheType !== 'string') ||
      (row.batchSize !== null && typeof row.batchSize !== 'number') ||
      (row.cpuMoeMode !== null && typeof row.cpuMoeMode !== 'string') ||
      typeof row.state !== 'string' ||
      !rowStates.includes(row.state) ||
      (row.elapsedMs !== null && typeof row.elapsedMs !== 'number') ||
      (row.tokensPerSecond !== null && typeof row.tokensPerSecond !== 'number') ||
      (row.error !== null && typeof row.error !== 'string')
      || (row.measuredVramBytes !== null && typeof row.measuredVramBytes !== 'number')
    ) {
      throw new Error('local_llm_gpu_sweep_invalid');
    }
    return {
      gpuLayers: row.gpuLayers,
      kvCacheType: row.kvCacheType as LocalLlmGpuSweepStatus['rows'][number]['kvCacheType'],
      batchSize: row.batchSize,
      cpuMoeMode: row.cpuMoeMode as LocalLlmGpuSweepStatus['rows'][number]['cpuMoeMode'],
      state: row.state as LocalLlmGpuSweepStatus['rows'][number]['state'],
      elapsedMs: row.elapsedMs,
      tokensPerSecond: row.tokensPerSecond,
      measuredVramBytes: row.measuredVramBytes,
      error: row.error,
    };
  });
  return {
    taskId: record.taskId,
    modelId: record.modelId,
    state: record.state as LocalLlmGpuSweepStatus['state'],
    rows,
    error: record.error,
  };
}

// 校验 PEFT LoRA 转换状态
function parseLoraConvertStatus(input: unknown): LocalLlmLoraConvertStatus {
  const record = input as Record<string, unknown> | null;
  const states = ['running', 'done', 'failed', 'cancelled'];
  if (
    !record ||
    typeof record.taskId !== 'string' ||
    typeof record.adapterName !== 'string' ||
    typeof record.outType !== 'string' ||
    typeof record.state !== 'string' ||
    !states.includes(record.state) ||
    (record.outputFileName !== null && typeof record.outputFileName !== 'string') ||
    (record.error !== null && typeof record.error !== 'string')
  ) {
    throw new Error('local_llm_lora_convert_invalid');
  }
  return {
    taskId: record.taskId,
    adapterName: record.adapterName,
    outType: record.outType,
    state: record.state as LocalLlmLoraConvertStatus['state'],
    outputFileName: record.outputFileName,
    error: record.error,
  };
}

// 实际使用的管理数据访问实现
export const localLlmApi: LocalLlmApi = {
  onSnapshotChanged(listener) {
    // 没有 IPC 桥时返回空移除函数
    const ipc = readIpcRenderer();
    if (!ipc?.on) {
      return () => undefined;
    }
    // 推送载荷同样经过契约校验，非法载荷直接丢弃
    const off = ipc.on(LOCAL_LLM_IPC_CHANNELS.snapshotChanged, (payload: unknown) => {
      try {
        listener(parseSnapshot(payload));
      } catch {
        // 非法推送不影响后续订阅
      }
    });
    return () => {
      off?.();
    };
  },
  async subscribe() {
    // 建立订阅后才允许主进程开始向当前窗口推送
    await invokeIpc(LOCAL_LLM_IPC_CHANNELS.subscribe);
  },
  async unsubscribe() {
    // 卸载页面时释放主进程侧的窗口订阅
    await invokeIpc(LOCAL_LLM_IPC_CHANNELS.unsubscribe);
  },
  async requestSnapshot() {
    // 主动拉取一次完整快照，消除订阅建立前的首帧竞态
    return parseSnapshot(await invokeIpc(LOCAL_LLM_IPC_CHANNELS.snapshotRequest));
  },
  async pickModule(kind) {
    // 文件夹与文件分别使用契约通道
    const channel =
      kind === 'folder'
        ? LOCAL_LLM_IPC_CHANNELS.pickModuleFolder
        : LOCAL_LLM_IPC_CHANNELS.pickModuleFile;
    return parseSelection(await invokeIpc(channel));
  },
  async pickDatasetInputFile() {
    const raw = await invokeIpc(LOCAL_LLM_IPC_CHANNELS.pickDatasetInput);
    if (!raw || typeof raw !== 'object') return null;
    const value = raw as { text?: unknown; file?: unknown };
    if (typeof value.text !== 'string' || typeof value.file !== 'string') return null;
    return { text: value.text, file: value.file };
  },
  async readSnapshot() {
    // 快照管理路由同时作为 IPC 不可用时的只读兜底
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.snapshot.path, {});
  },
  async selectModule(selection) {
    // 提交用户来源，校验结果由主进程写入快照并推送
    const body: LocalLlmSelectModuleRequest = { selection };
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.selectModule.path, body);
  },
  async clearModule() {
    // 清除操作返回清除后的最新快照
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.clearModule.path, {});
  },
  async scanModels(request) {
    // 手动扫描默认忽略缓存
    const body: LocalLlmScanRequest = request ?? { force: true };
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.scanModels.path, body);
  },
  async loadInstance(request) {
    // 加载请求体直接使用契约 DTO
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.loadInstance.path, request);
  },
  async unloadInstance(request) {
    // 卸载请求体直接使用契约 DTO
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.unloadInstance.path, request);
  },
  async listInstallableModules() {
    // 列表接口不包含下载地址或签名信息，只暴露模块标识与版本号
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.listDistribution.path,
      {},
    );
    return parseDistributionListing(raw).modules;
  },
  async installModule(request) {
    // 安装成功后主进程已切换并激活模块，这里返回最新快照
    return postManagement(LOCAL_LLM_MANAGEMENT_ROUTES.installModule.path, request);
  },
  async estimateMemory(request) {
    // 估算接口只读，不改变实例与快照状态
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.estimateMemory.path,
      request,
    );
    return parseEstimateResponse(raw);
  },
  async readLogTail(maxLines) {
    // 日志读取只返回尾部行，不暴露宿主目录
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.logTail.path,
      maxLines === undefined ? {} : { maxLines },
    );
    return parseLogTailResponse(raw);
  },
  async readGatewayRequestLog() {
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.gatewayRequestLog.path,
      {},
    );
    return parseGatewayRequestLog(raw);
  },
  async discoverModels(query, limit) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.discoverModels.path, {
      query,
      ...(limit === undefined ? {} : { limit }),
    });
    return parseDiscoverModels(raw);
  },
  async discoverModelFiles(id) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.discoverFiles.path, { id });
    return parseDiscoverFiles(raw);
  },
  async startDiscoverDownload(input) {
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.downloadDiscoverFile.path,
      input,
    );
    return parseModelDownloadStatus(raw);
  },
    async networkProbe() {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.networkProbe.path,
        {},
      )) as LocalLlmNetworkProbeResult;
    },
    async networkOrder(order) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.networkOrder.path,
        order ? { order } : {},
      )) as { order: LocalLlmNetworkOrderMode };
    },
    async cacheScan() {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.cacheScan.path,
        {},
      )) as LocalLlmCleanupScan;
    },
    async cacheClean(paths) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.cacheClean.path,
        { paths },
      )) as LocalLlmCleanupResult;
    },
    async modelscopeSearch(input) {
      const raw = (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.modelscopeSearch.path,
        input,
      )) as { models?: LocalLlmDiscoverModel[] };
      return Array.isArray(raw.models) ? raw.models : [];
    },
    async modelscopeFiles(id) {
      const raw = (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.modelscopeFiles.path,
        { id },
      )) as { files?: LocalLlmDiscoverFile[] };
      return Array.isArray(raw.files) ? raw.files : [];
    },
    async modelsImport(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.modelsImport.path,
        input,
      )) as LocalLlmImportResponse;
    },
    async monitorSample() {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.monitorSample.path,
        {},
      )) as LocalLlmMonitorSampleResponse;
    },
    async diagnoseLastFault() {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.diagnoseLastFault.path,
        {},
      )) as LocalLlmDiagnoseFaultResponse;
    },
    async discoverResolve(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.discoverResolve.path,
        { input },
      )) as LocalLlmDiscoverResolveResponse;
    },
    async visionResolveRepo(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.visionResolveRepo.path,
        input,
      )) as VisionRepoFilesInfo;
    },
    async visionPickMedia(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.visionPickMedia.path,
        input,
      )) as VisionPickedMedia;
    },
    async visionExtractFrames(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.visionExtractFrames.path,
        input,
      )) as VisionVideoFrames;
    },
    async visionChat(input) {
      return (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.visionChat.path,
        input,
        180_000,
      )) as VisionChatResult;
    },
    async visionGatewayStatus() {
      return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.visionGatewayStatus.path, {})) as VisionGatewayStatus;
    },
    async visionGatewayStart(input) {
      return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.visionGatewayStart.path, input, 60_000)) as VisionGatewayStatus;
    },
    async visionGatewayStop() {
      return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.visionGatewayStop.path, {}, 60_000)) as VisionGatewayStatus;
    },
    async visionSkillInstall(input) {
      return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.visionSkillInstall.path, input, 120_000)) as VisionSkillActionResult;
    },
    async getDiscoverDownloadStatus(taskId) {
      const raw = await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.downloadDiscoverStatus.path,
        { taskId },
      );
      return parseModelDownloadStatus(raw);
    },
    async listDownloads() {
      const raw = (await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.listModelDownloads.path,
        {},
      )) as { tasks?: unknown[] };
      return Array.isArray(raw.tasks) ? raw.tasks.map(parseModelDownloadStatus) : [];
    },
    async pauseDownload(taskId) {
      const raw = await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.pauseModelDownload.path,
        { taskId },
      );
      return parseModelDownloadStatus(raw);
    },
    async resumeDownload(taskId) {
      const raw = await postManagementRaw(
        LOCAL_LLM_MANAGEMENT_ROUTES.resumeModelDownload.path,
        { taskId },
      );
      return parseModelDownloadStatus(raw);
    },
  async cancelDiscoverDownload(taskId) {
    const raw = await postManagementRaw(
      LOCAL_LLM_MANAGEMENT_ROUTES.cancelDiscoverDownload.path,
      { taskId },
    );
    return parseModelDownloadStatus(raw);
  },
  async checkModelUpdates() {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.checkModelUpdates.path, {});
    return parseModelUpdateResponse(raw);
  },
  async benchmarkModel(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.benchmark.path, input);
    return parseBenchmarkResult(raw);
  },
  async autoGpuLayers(request) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.autoGpuLayers.path, request);
    return parseAutoGpuLayers(raw);
  },
  async quantizeModel(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.quantizeModel.path, input);
    return parseQuantizeStatus(raw);
  },
  async getQuantizeStatus(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.quantizeStatus.path, {
      taskId,
    });
    return parseQuantizeStatus(raw);
  },
  async cancelQuantize(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cancelQuantize.path, {
      taskId,
    });
    return parseQuantizeStatus(raw);
  },
  async generateImatrix(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.generateImatrix.path, input);
    return parseImatrixStatus(raw);
  },
  async getImatrixStatus(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.imatrixStatus.path, {
      taskId,
    });
    return parseImatrixStatus(raw);
  },
  async cancelImatrix(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cancelImatrix.path, {
      taskId,
    });
    return parseImatrixStatus(raw);
  },
  async convertHfToGguf(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.convertHfToGguf.path, input);
    return parseHfConvertStatus(raw);
  },
  async getHfConvertStatus(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.convertHfStatus.path, {
      taskId,
    });
    return parseHfConvertStatus(raw);
  },
  async cancelHfConvert(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cancelHfConvert.path, {
      taskId,
    });
    return parseHfConvertStatus(raw);
  },
  async getLlamaBuild() {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.getLlamaBuild.path, {});
    return parseLlamaBuild(raw);
  },
  async setLlamaBuild(directory) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.setLlamaBuild.path, {
      directory,
    });
    return parseLlamaBuild(raw);
  },
  async getModelBuild(modelId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.getModelBuild.path, {
      modelId,
    });
    return parseModelBuild(raw);
  },
  async setModelBuild(modelId, directory) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.setModelBuild.path, {
      modelId,
      directory,
    });
    return parseModelBuild(raw);
  },
  async startGpuSweep(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.gpuSweep.path, input);
    return parseGpuSweepStatus(raw);
  },
  async getGpuSweepStatus(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.gpuSweepStatus.path, {
      taskId,
    });
    return parseGpuSweepStatus(raw);
  },
  async convertLoraToGguf(input) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.convertLoraToGguf.path, input);
    return parseLoraConvertStatus(raw);
  },
  async getLoraConvertStatus(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.convertLoraStatus.path, {
      taskId,
    });
    return parseLoraConvertStatus(raw);
  },
  async cancelLoraConvert(taskId) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cancelLoraConvert.path, {
      taskId,
    });
    return parseLoraConvertStatus(raw);
  },
  async getModeDefaults() {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.getModeDefaults.path, {});
    return raw as LocalLlmAllModeDefaults;
  },
  async setModeDefaults(modelId, mode, defaults) {
    const raw = await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.setModeDefaults.path, {
      modelId,
      mode,
      defaults,
    });
    return raw as LocalLlmModeDefaults | null;
  },
  async adventureList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureList.path, {})) as AdventureMeta[];
  },
  async adventureGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureGet.path, { id })) as Adventure;
  },
  async adventureCreate(setup) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureCreate.path, {
      setup,
    })) as Adventure;
  },
  async adventureUpdateSetup(id, patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureUpdateSetup.path, {
      id,
      patch,
    })) as AdventureChange;
  },
  async adventureSetCurrent(id, nodeId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureSetCurrent.path, {
      id,
      nodeId,
    })) as AdventureChange;
  },
  async adventureEdit(edit) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureEdit.path, {
      ...edit,
    })) as AdventureChange;
  },
  async adventureDelete(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureDelete.path, { id });
  },
  async adventureDeleteBranch(id, nodeId, rev) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureDeleteBranch.path, {
      id,
      nodeId,
      rev,
    })) as AdventureChange;
  },
  async adventurePlay(request) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventurePlay.path, {
      ...request,
    })) as AdventureJob;
  },
  async adventureRetry(request) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureRetry.path, {
      ...request,
    })) as AdventureJob;
  },
  async adventureJobs(adventureId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureJobs.path, {
      adventureId,
    })) as AdventureJob[];
  },
  async adventureAbort(jobId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureAbort.path, { jobId });
  },
  async adventureDismiss(jobId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureDismiss.path, { jobId });
  },
  async adventureStarters() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureStarters.path, {})) as AdventureStarter[];
  },
  async adventureModels(input?: { includeRemote?: boolean }) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureModels.path, input ?? {})) as {
      id: string;
      name: string;
      loaded: boolean;
    }[];
  },
  async adventureExport(id, nodeId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.adventureExport.path, {
      id,
      ...(nodeId !== undefined ? { nodeId } : {}),
    })) as { markdown: string; fileName: string };
  },
  async buildUpdateCheck() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateCheck.path, {})) as LocalLlmBuildUpdateCheck;
  },
  async buildUpdateStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateStatus.path, {})) as LocalLlmBuildUpdateStatus;
  },
  async buildUpdateStart(build) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateStart.path, {
      build,
    })) as LocalLlmBuildUpdateStatus;
  },
  async buildUpdateCancel() {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateCancel.path, {});
  },
  async buildUpdateSwitch(dir) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateSwitch.path, {
      dir,
    })) as { ok: boolean; error?: string };
  },
  async buildUpdateCleanupList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateCleanupList.path, {})) as LocalLlmBuildCleanupItem[];
  },
  async buildUpdateCleanup(dirs) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.buildUpdateCleanup.path, {
      dirs,
    })) as LocalLlmBuildCleanupResult;
  },
  async writingList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingList.path, {})) as WritingProjectSummary[];
  },
  async writingGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGet.path, { id })) as WritingProjectState;
  },
  async writingCreate(title) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingCreate.path, { title })) as WritingProject;
  },
  async writingUpdate(id, patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingUpdate.path, { id, patch })) as WritingProject;
  },
  async writingSaveOutline(id, outline) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingSaveOutline.path, { id, outline })) as WritingOutline;
  },
  async writingSaveScene(projectId, sceneId, text, baseHash) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingSaveScene.path, {
      projectId,
      sceneId,
      text,
      ...(baseHash ? { baseHash } : {}),
    })) as { ok: boolean; saved: boolean };
  },
  async writingDelete(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingDelete.path, { id });
  },
  async writingStart(projectId, sceneId, kind, webSearch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStart.path, { projectId, sceneId, kind, ...(webSearch !== undefined ? { webSearch } : {}) })) as WritingJob;
  },
  async writingJobs(projectId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingJobs.path, { projectId })) as WritingJob[];
  },
  async writingAbort(jobId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingAbort.path, { jobId });
  },
  async writingDismiss(jobId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingDismiss.path, { jobId });
  },
  async writingBibleList(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingBibleList.path, { id })) as WritingBibleEntry[];
  },
  async writingBibleCreate(id, name, kind) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingBibleCreate.path, { id, name, kind })) as WritingBibleEntry;
  },
  async writingBibleSave(id, entry) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingBibleSave.path, { id, entry })) as WritingBibleEntry;
  },
  async writingBibleDelete(id, entryId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingBibleDelete.path, { id, entryId });
  },
  async writingStateList(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStateList.path, { id })) as WritingStateFact[];
  },
  async writingStateAdd(id, fact) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStateAdd.path, { id, fact })) as WritingStateFact;
  },
  async writingStateEnd(id, factId, until) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStateEnd.path, { id, factId, until });
  },
  async writingStateDelete(id, factId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStateDelete.path, { id, factId });
  },
  async writingStateUpdateSuggest(id, sceneId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStateUpdateSuggest.path, { id, sceneId })) as WritingStateChange[];
  },
  async writingCheck(id, sceneId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingCheck.path, { id, sceneId })) as WritingCheckResult;
  },
  async writingChecks(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingChecks.path, { id })) as Record<string, WritingCheckResult>;
  },
  async writingCheckDismiss(id, sceneId, index) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingCheckDismiss.path, { id, sceneId, index })) as WritingCheckResult | null;
  },
  async writingHistoryList(id, sceneId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingHistoryList.path, { id, sceneId })) as WritingHistoryItem[];
  },
  async writingHistoryRead(id, snapshot) {
    const raw = (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingHistoryRead.path, { id, snapshot })) as { text: string };
    return raw.text;
  },
  async writingHistoryRestore(id, sceneId, snapshot) {
    const raw = (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingHistoryRestore.path, { id, sceneId, snapshot })) as { text: string };
    return raw.text;
  },
  async writingGuidedGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGuidedGet.path, { id })) as WritingGuidedState;
  },
  async writingGuidedSave(id, guided) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGuidedSave.path, { id, guided })) as WritingGuidedState;
  },
  async writingGuidedPlanChapters(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGuidedPlanChapters.path, { id })) as WritingChapterProposal[];
  },
  async writingGuidedPlanActs(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGuidedPlanActs.path, { id })) as {
      title: string;
      intent: string;
    }[];
  },
  async writingGuidedPlanScenes(id, chapterId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingGuidedPlanScenes.path, { id, chapterId })) as WritingSceneProposal[];
  },
  async writingTrashList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingTrashList.path, {})) as WritingTrashItem[];
  },
  async writingTrashRestore(trashId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingTrashRestore.path, { trashId })) as WritingProject;
  },
  async writingTrashPurge(trashId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingTrashPurge.path, { trashId });
  },
  async writingStyleSave(id, text) {
    const raw = (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingStyleSave.path, { id, text })) as { text: string };
    return raw.text;
  },
  async writingInterview(id, entryId, messages) {
    const raw = (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingInterview.path, { id, entryId, messages })) as { text: string };
    return raw.text;
  },
  async writingExport(id, format) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingExport.path, { id, format })) as { path: string; words: number };
  },
  async datasetList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetList.path, {})) as DatasetSummary[];
  },
  async datasetGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetGet.path, { id })) as DatasetRun;
  },
  async datasetCreate(req) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetCreate.path, req)) as DatasetRun;
  },
  async datasetStart(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetStart.path, { id })) as DatasetRun;
  },
  async datasetStop(id, now) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetStop.path, { id, now });
  },
  async datasetMark(id, itemId, patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetMark.path, { id, itemId, patch })) as DatasetItem;
  },
  async datasetRetry(id, itemIds) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetRetry.path, { id, itemIds })) as DatasetRun;
  },
  async datasetDelete(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetDelete.path, { id });
  },
  async datasetExport(id, undecided) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.datasetExport.path, { id, undecided })) as { outDir: string; train: number; pairs: number; dropped: Record<string, number> };
  },
  async webSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.webSettingsGet.path, {})) as WebToolSettings;
  },
  async webSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.webSettingsSave.path, { settings })) as WebToolSettings;
  },
  async promptsList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsList.path, {})) as SavedPrompt[];
  },
  async promptsSave(prompt) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsSave.path, { prompt })) as SavedPrompt[];
  },
  async promptsDelete(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsDelete.path, { id })) as SavedPrompt[];
  },
  async promptsUsed(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsUsed.path, { id });
  },
  async promptsImport(text) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsImport.path, { text })) as { added: number; skipped: number; list: SavedPrompt[] };
  },
  async promptsExport() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.promptsExport.path, {})) as { count: number; json: string };
  },
  async judgeStart(job) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.judgeStart.path, { job })) as { jobId: string };
  },
  async judgeStop(jobId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.judgeStop.path, { jobId });
  },
  async judgeActive() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.judgeActive.path, {})) as JudgeProgress[];
  },
  async judgeVerdicts(jobId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.judgeVerdicts.path, { jobId })) as JudgeVerdictEvent[];
  },
  async wbenchList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchList.path, {})) as BenchRunEntry[];
  },
  async wbenchGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchGet.path, { id })) as WritingBenchRun;
  },
  async wbenchSave(run) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchSave.path, { run })) as WritingBenchRun;
  },
  async wbenchDelete(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchDelete.path, { id });
  },
  async wbenchPrompts() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchPrompts.path, {})) as BenchPrompt[];
  },
  async visionClientConfigInstall(input: { target: string }) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.visionClientConfigInstall.path, input)) as { ok: boolean; path?: string; url?: string; error?: string };
  },
  async documentPickText() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.documentPickText.path, {})) as {
      ok: boolean;
      fileName?: string;
      text?: string;
      error?: string;
      truncated?: boolean;
    };
  },
  async wbenchSavePrompts(prompts) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchSavePrompts.path, { prompts })) as BenchPrompt[];
  },
  async wbenchStart(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchStart.path, { id })) as WritingBenchRun;
  },
  async wbenchStop(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.wbenchStop.path, { id });
  },
  async apiServerStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerStatus.path, {})) as ApiServerStatus;
  },
  async apiServerLogs() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerLogs.path, {})) as ApiRequestLog[];
  },
  async apiServerSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerSettingsGet.path, {})) as ApiServerSettings;
  },
  async apiServerSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerSettingsSave.path, { settings })) as ApiServerSettings;
  },
  async apiServerStart() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerStart.path, {})) as ApiServerStatus;
  },
  async apiServerStop() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.apiServerStop.path, {})) as ApiServerStatus;
  },
  async cloudState() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudState.path, {})) as CloudState;
  },
  async cloudSetKey(key) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudSetKey.path, { key })) as CloudState;
  },
  async cloudCheckKey() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudCheckKey.path, {})) as CloudState;
  },
  async cloudCatalog(refresh) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudCatalog.path, { refresh })) as CloudCatalog;
  },
  async cloudAddModel(slug) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudAddModel.path, { slug })) as CloudState;
  },
  async cloudUpdateModel(slug, patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudUpdateModel.path, { slug, patch })) as CloudState;
  },
  async cloudRemoveModel(slug) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudRemoveModel.path, { slug })) as CloudState;
  },
  async cloudSetOptions(patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudSetOptions.path, { patch })) as CloudState;
  },
  async cloudChat(request) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.cloudChat.path, { request })) as
      | { ok: true; value: unknown; cost: number }
      | { ok: false; error: string; kind: CloudErrorKind };
  },
  async voiceStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceStatus.path, {})) as VoiceStatus;
  },
  async voiceTranscribe(wavBase64) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceTranscribe.path, { wavBase64 })) as
      | { ok: true; text: string }
      | { ok: false; error: string };
  },
  async voiceSpeak(id, text) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceSpeak.path, { id, text })) as
      | { ok: true; parts: { part: number; wavBase64: string; last: boolean }[] }
      | { ok: false; error: string };
  },
  async voiceStopSpeaking() {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceStopSpeaking.path, {});
  },
  async voiceGet(what) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceGet.path, { what })) as
      | { ok: true }
      | { ok: false; error: string };
  },
  async voiceCancelGet() {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceCancelGet.path, {});
  },
  async voiceSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceSettingsGet.path, {})) as VoiceSettings;
  },
  async voiceSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.voiceSettingsSave.path, { settings })) as VoiceSettings;
  },
  async ragList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragList.path, {})) as RagFolder[];
  },
  async ragAdd(path) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragAdd.path, { path })) as
      | { ok: true; folder: RagFolder }
      | { ok: false; error: string };
  },
  async ragRemove(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragRemove.path, { id });
  },
  async ragReindex(id, full) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragReindex.path, { id, full: full === true });
  },
  async ragSearch(folderIds, query) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragSearch.path, { folderIds, query })) as
      | { ok: true; hits: RagHit[] }
      | { ok: false; error: string };
  },
  async ragSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragSettingsGet.path, {})) as RagSettings;
  },
  async ragSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.ragSettingsSave.path, { settings })) as RagSettings;
  },
  async readPdf(input) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.pdfRead.path, input)) as {
      text: string;
      isError: boolean;
    };
  },
  async pythonSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.pythonSettingsGet.path, {})) as PythonToolSettings;
  },
  async pythonSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.pythonSettingsSave.path, { settings })) as PythonToolSettings;
  },
  async pythonRun(code, timeoutSeconds) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.pythonRun.path, { code, timeoutSeconds })) as {
      text: string;
      isError: boolean;
    };
  },
  async phoneStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.phoneStatus.path, {})) as PhoneStatus;
  },
  async phoneSetEnabled(enabled) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.phoneSetEnabled.path, { enabled })) as PhoneStatus;
  },
  async phonePairing() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.phonePairing.path, {})) as PhonePairing;
  },
  async phoneNewToken() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.phoneNewToken.path, {})) as PhonePairing;
  },
  async phoneDisconnect(clientId) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.phoneDisconnect.path, { clientId });
  },
  async vastStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastStatus.path, {})) as VastStatus;
  },
  async vastSetKey(key) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastSetKey.path, { key })) as VastStatus;
  },
  async vastOffers(filter) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastOffers.path, { filter })) as OfferSearch;
  },
  async vastInstances() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastInstances.path, {})) as VastInstance[];
  },
  async vastInstanceAction(id, action) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastInstanceAction.path, { id, action });
  },
  async vastMachines() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastMachines.path, {})) as MachineLists;
  },
  async vastMarkMachine(kind, req) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastMarkMachine.path, { kind, req })) as MachineLists;
  },
  async vastUnmarkMachine(kind, machineId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastUnmarkMachine.path, { kind, machineId })) as MachineLists;
  },
  async vastRent(offerId, diskGb, label) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastRent.path, {
      offerId,
      diskGb,
      label,
    })) as { contractId: number };
  },
  async vastRentals() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastRentals.path, {})) as {
      app: number[];
      attached: number[];
    };
  },
  async vastAttach(instanceId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastAttach.path, { instanceId })) as {
      app: number[];
      attached: number[];
    };
  },
  async vastDetach(instanceId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.vastDetach.path, { instanceId })) as {
      app: number[];
      attached: number[];
    };
  },
  async remoteProbe(instanceId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteProbe.path, { instanceId })) as
      | {
          ok: true;
          probe: {
            gpus: { index: number; name: string; totalMiB: number; usedMiB: number; utilization: number }[];
            diskFreeGb: number;
            os: string;
            hasLlama: boolean;
          };
          note: string | null;
        }
      | { ok: false; error: string; kind?: string };
  },
  async remoteForgetHostkey(instanceId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteForgetHostkey.path, {
      instanceId,
    })) as { ok: true };
  },
  async remoteOpsStart(input) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteOpsStart.path, input)) as RemoteOpState;
  },
  async remoteOpsStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteOpsStatus.path, {})) as RemoteOpState;
  },
  async remoteTunnelOpen(instanceId, port, name) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteTunnelOpen.path, {
      instanceId,
      ...(port ? { port } : {}),
      ...(name ? { name } : {}),
    })) as RemoteTunnelInfo;
  },
  async remoteTunnelClose(key) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteTunnelClose.path, {
      key,
    })) as { ok: boolean };
  },
  async remoteTunnelList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteTunnelList.path, {})) as RemoteTunnelInfo[];
  },
  async remoteModelFiles(instanceId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.remoteModelFiles.path, {
      instanceId,
    })) as { files: { path: string; size: number; name: string }[] } | { error: string };
  },
  async writingRecordsInfo() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingRecordsInfo.path, {})) as {
      count: number;
      bytes: number;
      lastAt: number | null;
      file: string;
    };
  },
  async writingRecordsExport() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingRecordsExport.path, {})) as {
      file: string;
      count: number;
    };
  },
  async writingRecordsClear() {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingRecordsClear.path, {});
  },
  async officeRead(path) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.officeRead.path, { path })) as
      | { ok: true; text: { kind: 'docx' | 'pptx' | 'xlsx'; text: string; count?: number; cut?: boolean } }
      | { ok: false; error: string };
  },
  async writingAssist(input) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.writingAssist.path, input)) as {
      ok: true;
      options?: string[];
      cards?: { name: string; line: string }[];
    };
  },
  async reTools() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reTools.path, {})) as ReToolInfo[];
  },
  async reSessions() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSessions.path, {})) as ReSessionSummary[];
  },
  async reSessionGet(id) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSessionGet.path, { id })) as ReSession | null;
  },
  async reSessionCreate(title, modelId, clone) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSessionCreate.path, {
      ...(title !== undefined ? { title } : {}),
      ...(modelId !== undefined ? { modelId } : {}),
      ...(clone ? { clone } : {}),
    })) as ReSession;
  },
  async reSessionDelete(id) {
    await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSessionDelete.path, { id });
  },
  async reTurn(sessionId, text) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reTurn.path, { sessionId, text })) as ReChatResponse;
  },
  async reSessionUpdate(id, patch) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSessionUpdate.path, { id, patch })) as ReSession | null;
  },
  async reTraces() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reTraces.path, {})) as ReTraceInfo[];
  },
  async reOverview() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reOverview.path, {})) as ReOverview;
  },
  async reTracesExport() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reTracesExport.path, {})) as { path: string; count: number };
  },
  async reBatchStart(taskIds, lanes) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reBatchStart.path, {
      ...(taskIds ? { taskIds } : {}),
      ...(lanes ? { lanes } : {}),
    })) as ReBatchStatus;
  },
  async reBatchStop() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reBatchStop.path, {})) as ReBatchStatus;
  },
  async reBatchStatus() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reBatchStatus.path, {})) as ReBatchStatus;
  },
  async reSettingsGet() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSettingsGet.path, {})) as ReSettings;
  },
  async reSettingsSave(settings) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reSettingsSave.path, { settings })) as ReSettings;
  },
  async rePracticeList() {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.rePracticeList.path, {})) as RePracticeInfo;
  },
  async rePracticeGrade(taskId, answer) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.rePracticeGrade.path, { taskId, answer })) as RePracticeGrade;
  },
  async codingChat(input) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.codingChat.path, input)) as {
      text: string;
      sources: RagChatSource[];
    };
  },
  async reChat(input) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.reChat.path, input)) as {
      text: string;
    };
  },
  async getLoadedPreset(modelId) {
    return (await postManagementRaw(LOCAL_LLM_MANAGEMENT_ROUTES.loadedPreset.path, {
      modelId,
    })) as LocalLlmLoadPreset | null;
  },
};
