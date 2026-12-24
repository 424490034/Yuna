/**
 * 本地 LLM 管理路由处理器工厂。
 *
 * 成功直接返回最新契约快照；任何参数非法或引擎故障统一以不可用文案抛出，
 * 由既有路由错误处理返回非 2xx，底层错误文本与路径不会进入响应。
 */

import path from 'node:path';

import {
  LOCAL_LLM_KV_CACHE_TYPES,
  LOCAL_LLM_CPU_MOE_MODES,
  LOCAL_LLM_QUANTIZATION_TYPES,
  LOCAL_LLM_UNAVAILABLE_MESSAGE,
  type LocalLlmDistributionListing,
  type LocalLlmEstimateResponse,
  type LocalLlmGatewayRequestLogResponse,
  type LocalLlmDiscoverResponse,
  type LocalLlmDiscoverFilesResponse,
  type LocalLlmModelDownloadStatus,
  type LocalLlmDiscoverModel,
  type LocalLlmMonitorSampleResponse,
  type LocalLlmImportResponse,
  type LocalLlmDiagnoseFaultResponse,
  type LocalLlmDiscoverResolveResponse,
  type LocalLlmNetworkProbeResult,
  type LocalLlmNetworkOrderMode,
  type LocalLlmCleanupScan,
  type LocalLlmCleanupResult,
  type LocalLlmModelUpdateResponse,
  type LocalLlmBenchmarkResult,
  type LocalLlmQuantizeStatus,
  type LocalLlmQuantizationType,
  type LocalLlmKvCacheType,
  type LocalLlmCpuMoeMode,
  type LocalLlmImatrixStatus,
  type LocalLlmAutoGpuLayersResponse,
  type LocalLlmHfConvertStatus,
  type LocalLlmLlamaBuildResponse,
  type LocalLlmModelBuildResponse,
  type LocalLlmGpuSweepStatus,
  type LocalLlmLoraConvertStatus,
  type LocalLlmAllModeDefaults,
  type LocalLlmAppMode,
  type LocalLlmModeDefaults,
  type LocalLlmLoadRequest,
  type LocalLlmLoadPreset,
  type LocalLlmLogTailResponse,
  type LocalLlmLoadInstanceRequest,
  type LocalLlmModuleSelection,
  type LocalLlmScanRequest,
  type LocalLlmSnapshot,
  type LocalLlmUnloadInstanceRequest,
} from '../../../../../shared/localLlm/contracts';
import {
  validateLocalLlmLoadRequest,
  validateLocalLlmScanRequest,
  validateLocalLlmUnloadRequest,
} from '../../../../../shared/localLlm/validation';
import type { LocalLlmService } from '../../../localLlm/LocalLlmService';
import { getLocalGatewayRequestLog } from '../../../aiRuntime/gateway/localGateway/localGatewayRequestLog';
import {
  evaluateDiscoverFileFit,
  getHuggingFaceGgufModelFiles,
  isDiscoverFileDownloaded,
  searchHuggingFaceGgufModels,
} from '../../../localLlm/LocalLlmHubDiscover';
import { LocalLlmModelDownloadManager } from '../../../localLlm/LocalLlmModelDownloadManager';
import { checkLocalModelUpdates } from '../../../localLlm/LocalLlmModelUpdates';
import { probeNetworkSources } from '../../../localLlm/networkProbe';
import { cleanModelLeftovers, scanModelCleanup } from '../../../localLlm/storageCleanup';
import { getHfManualOrder, setHfManualOrder } from '../../../localLlm/hfMirror';
import {
  getModelScopeGgufFiles,
  searchModelScopeGgufModels,
} from '../../../localLlm/modelScopeSource';
import { importModelFolder, previewModelImport } from '../../../localLlm/modelImporter';
import type {
  VisionChatResult,
  VisionGatewayStatus,
  VisionPickedMedia,
  VisionRepoFilesInfo,
  VisionSkillActionResult,
  VisionSource,
  VisionVideoFrames,
  VisionInputImage,
} from '../../../../../shared/localLlm/vision';
import { VISION_MCP_SERVER_NAME, VISION_MCP_TOOL_SPECS } from '../../../localLlm/visionMcp';
import { startVisionMcpHttpServer } from '../../../localLlm/visionMcpHttpServer';
import { makeVisionMcpHandlers, runVisionPrompt, type VisionRuntimeService } from '../../../localLlm/visionToolRuntime';
import { discoverRemoteModels } from '../../../localLlm/remoteDiscovery';
import { readDocumentFileText } from '../../../localLlm/documentText';
import { buildWebContext } from '../../../localLlm/webContext';
import { mergeMcpServerIntoJsonText, resolveVisionMcpClientConfigPath, VISION_MCP_CLIENT_TARGETS, type VisionMcpClientTarget } from '../../../localLlm/visionMcpClientConfig';
import { addMcpServer, updateMcpServer, getMcpList } from '../../../aiRuntime/mcp/McpService';
import { syncMcpServersToOpenClaw } from '../../utils/backgroundInit';
import { getRemoteRuntime } from '../../../localLlm/remoteRuntime';
import { buildVisionSkillMarkdown, resolveStdioBridgePath } from '../../../localLlm/visionSkillPackage';
import { SkillService } from '../../../aiRuntime/skills/SkillService';
import { SKILLS_STORAGE_DIR } from '../../../aiRuntime/skills/SkillInstaller';
import {
  IMAGE_MIME_MAP,
  extractVideoFrames,
  resolveVisionFfmpegExe,
  selectVisionFilePair,
} from '../../../localLlm/visionDeploy';
import { sampleGpuMetrics } from '../../../localLlm/gpuMonitor';
import { getGpuHistorySampler } from '../../../localLlm/gpuHistorySampler';
import { diagnoseEngineFailure } from '../../../localLlm/engineDiagnostics';
import { parseRepoTargetInput } from '../../../localLlm/repoInputParser';
import { runLocalLlmBenchmark } from '../../../localLlm/LocalLlmBenchmark';
import { LocalLlmQuantizeManager } from '../../../localLlm/LocalLlmQuantizeManager';
import { LocalLlmImatrixManager } from '../../../localLlm/LocalLlmImatrixManager';
import { findAutoGpuLayers } from '../../../localLlm/LocalLlmAutoGpuLayers';
import { LocalLlmHfConvertManager } from '../../../localLlm/LocalLlmHfConvertManager';
import { LocalLlmGpuSweepManager } from '../../../localLlm/LocalLlmGpuSweepManager';
import { LocalLlmLoraConvertManager } from '../../../localLlm/LocalLlmLoraConvertManager';
import { isLocalLlmAppMode } from '../../../localLlm/LocalLlmModeConfig';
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
} from '../../../../../shared/localLlm/adventure';
import {
  ADVENTURE_STARTERS,
  exportFileName,
  exportMarkdown,
} from '../../../../../shared/localLlm/adventurePrompts';
import { AdventureStore } from '../../../localLlm/adventureStore';
import { AdventureRuns } from '../../../localLlm/adventureRuns';
import { LlamaBuildUpdater } from '../../../localLlm/llamaBuildUpdater';
import type {
  LocalLlmBuildCleanupItem,
  LocalLlmBuildCleanupResult,
  LocalLlmBuildUpdateCheck,
  LocalLlmBuildUpdateStatus,
} from '../../../../../shared/localLlm/llamaBuildUpdate';
import type {
  WritingJob,
  WritingJobKind,
  WritingOutline,
  WritingProject,
  WritingProjectState,
  WritingProjectSummary,
} from '../../../../../shared/localLlm/writing';
import type {
  WritingBibleEntry,
  WritingBibleKind,
} from '../../../../../shared/localLlm/writing';
import type { WritingStateFact } from '../../../../../shared/localLlm/writing';
import type { WritingCheckResult } from '../../../../../shared/localLlm/writing';
import type { WritingHistoryItem } from '../../../../../shared/localLlm/writing';
import type { WritingTrashItem } from '../../../../../shared/localLlm/writing';
import { WRITING_JOB_KINDS } from '../../../../../shared/localLlm/writing';
import type {
  WritingChapterProposal,
  WritingGuidedState,
  WritingSceneProposal,
} from '../../../../../shared/localLlm/writing';
import { WritingStore } from '../../../localLlm/writingStore';
import { WritingRuns } from '../../../localLlm/writingRuns';
import { WritingRecords, type WritingRecordsInfo } from '../../../localLlm/writingRecords';
import { runCodingChat } from '../../../localLlm/codingChat';
import { runReChat } from '../../../localLlm/reChat';
import { runWritingCheck } from '../../../localLlm/writingCheck';
import { checkTextHash } from '../../../../../shared/localLlm/writingChecks';
import {
  assistOptionsPrompt,
  assistSuggestPrompt,
  ASSIST_SYSTEM,
  parseAssistOptions,
  parseAssistSuggest,
} from '../../../../../shared/localLlm/writingAssist';
import { runWritingStateUpdate } from '../../../localLlm/writingStateUpdate';
import type { WritingStateChange } from '../../../../../shared/localLlm/writingState';
import { runModeChat } from '../../../localLlm/codingChat';
import {
  writingInterviewSystem,
  writingSystemMessage,
} from '../../../../../shared/localLlm/writingPrompts';
import {
  guidedChaptersPrompt,
  guidedScenesPrompt,
  guidedActsPrompt,
  parseActProposals,
  parseChapterProposals,
  parseSceneProposals,
} from '../../../../../shared/localLlm/writingGuided';
import type {
  ReClone,
  ReChatResponse,
  ReSession,
  ReSessionPatch,
  ReSessionSummary,
  ReTraceInfo,
  ReToolInfo,
} from '../../../../../shared/localLlm/re';
import { ReSessionStore } from '../../../localLlm/reSessionStore';
import { buildReOverview, reSessionTrace } from '../../../localLlm/reOverview';
import type { ReOverview } from '../../../../../shared/localLlm/re';
import { callReaTool, listReaTools } from '../../../localLlm/reTools';
import { runReChatTurn } from '../../../localLlm/reToolChat';
import type {
  RePracticeGrade,
  RePracticeInfo,
  ReSettings,
} from '../../../../../shared/localLlm/rePractice';
import { gradeTask, listPractice, readKitTasks } from '../../../localLlm/rePractice';
import { readReSettings, writeReSettings } from '../../../localLlm/reSettings';
import { exportReTraces } from '../../../localLlm/reTraceExport';
import { readWebSettings, writeWebSettings } from '../../../localLlm/webSettingsStore';
import { runWebTool, WEB_TOOL_DEFS } from '../../../localLlm/webTools';
import type { WebToolSettings } from '../../../../../shared/localLlm/web';
import {
  resolvePythonSandboxPaths,
  runPythonTool,
  PYTHON_TOOL_DEF,
  type PythonDeps,
} from '../../../localLlm/pythonSandbox';
import { readPythonSettings, writePythonSettings } from '../../../localLlm/pythonSettingsStore';
import type { PythonToolSettings } from '../../../../../shared/localLlm/python';
import { PromptStore } from '../../../localLlm/promptStore';
import type { SavedPrompt } from '../../../../../shared/localLlm/prompts';
import { JudgeService } from '../../../localLlm/judgeService';
import type {
  JudgeJob,
  JudgeProgress,
  JudgeVerdictEvent,
} from '../../../../../shared/localLlm/judge';
import { WritingBenchService } from '../../../localLlm/writingBenchService';
import type {
  BenchPrompt,
  BenchRunEntry,
  WritingBenchRun,
} from '../../../../../shared/localLlm/writingBench';
import { LocalApiServer } from '../../../localLlm/localApiServer';
import {
  readApiServerSettings,
  writeApiServerSettings,
} from '../../../localLlm/apiServerSettings';
import { readOffice, type OfficeText } from '../../../localLlm/officeText';
import fsPromises from 'node:fs/promises';
import type {
  ApiRequestLog,
  ApiServerSettings,
  ApiServerStatus,
} from '../../../../../shared/localLlm/apiServer';
import { dialog, safeStorage } from 'electron';
import { app } from 'electron';
import { hostname } from 'node:os';
import { newToken as newPhoneToken, PhoneServer } from '../../../localLlm/phoneServer';
import { readPhoneSettings, writePhoneSettings } from '../../../localLlm/phoneSettingsStore';
import { phoneListenAddresses } from '../../../localLlm/phoneNetwork';
import {
  pairingUrl,
  PHONE_INVOKE_CHANNELS,
  PHONE_PROTOCOL,
  type PhonePairing,
  type PhoneStatus,
} from '../../../../../shared/localLlm/phone';
import { SkillLibrary, bundledSkillsDir } from '../../../localLlm/reSkills';
import { SKILL_TOOL, skillsPromptSection, unknownSkillText } from '../../../../../shared/localLlm/skills';
import { cloneToolDefs, runCloneTool } from '../../../localLlm/reCloneTools';
import { clonePrompt } from '../../../../../shared/localLlm/re';
import { VastService } from '../../../localLlm/vastService';
import type { RentalsFile } from '../../../localLlm/vastService';
import { SshError, SshRunner } from '../../../localLlm/remoteSsh';
import { parseProbe, PROBE_SCRIPT } from '../../../localLlm/remoteProbe';
import {
  installScript,
  downloadScript,
  listModelsScript,
  parseModelFiles,
  RemoteOps,
  serverStartScript,
  serverStatusScript,
  serverStopScript,
} from '../../../localLlm/remoteScripts';
import type { RemoteOpKind, RemoteOpState } from '../../../../../shared/localLlm/remoteOps';
import { RemoteTunnelRegistry } from '../../../localLlm/remoteTunnels';
import type { RemoteTunnelInfo as RemoteTunnel } from '../../../../../shared/localLlm/remoteTunnels';
import { uploadInputs } from '../../../localLlm/remoteUpload';
import { bindRemoteRuntime } from '../../../localLlm/remoteRuntime';
import type { StdinSource } from '../../../../../shared/localLlm/remoteSshTypes';
import type { RemoteProbe } from '../../../../../shared/localLlm/remote';
import type {
  MachineLists,
  MarkMachineRequest,
  OfferFilter,
  OfferSearch,
  VastStatus,
} from '../../../../../shared/localLlm/remote';
import type { VastInstanceDetail } from '../../../localLlm/vastApi';
import { VoiceService } from '../../../localLlm/voiceService';
import { readVoiceSettings, writeVoiceSettings } from '../../../localLlm/voiceSettingsStore';
import {
  DEFAULT_VOICE_SETTINGS,
  type VoiceGet,
  type VoiceSettings,
  type VoiceStatus,
} from '../../../../../shared/localLlm/voice';
import { RagService } from '../../../localLlm/ragService';
import { ServerEmbedder } from '../../../localLlm/ragEmbedder';
import { resolveLlamaServer } from '../../../localLlm/LocalLlmBuildConfig';
import { readRagSettings, writeRagSettings } from '../../../localLlm/ragSettingsStore';
import { ragBlock, withinBudget } from '../../../../../shared/localLlm/rag';
import { readPdfTool } from '../../../localLlm/pdfService';
import { readPdfPages } from '../../../localLlm/pdfService';
import type {
  RagFolder,
  RagHit,
  RagChatSource,
  RagSettings,
} from '../../../../../shared/localLlm/rag';
import { OpenRouterService } from '../../../localLlm/openRouterService';
import type {
  CloudCatalog,
  CloudModelPatch,
  CloudOptions,
  CloudState,
} from '../../../../../shared/localLlm/cloud';
import { extractAnswer, ReBatchManager } from '../../../localLlm/reBatch';
import { DatasetService } from '../../../localLlm/datasetService';
import type {
  DatasetCreate,
  DatasetItem,
  DatasetRun,
  DatasetSummary,
  DatasetVerdict,
} from '../../../../../shared/localLlm/dataset';
import type { ReBatchStatus } from '../../../../../shared/localLlm/reBatch';

// 路由请求上下文的最小结构
export interface LocalLlmHandlerContext<T = unknown> {
  // Express 请求包装，请求体位于 requestBody.body
  requestBody?: { body?: T };
}

// 本地 LLM 管理处理器集合
export interface LocalLlmRouteHandlers {
  // 读取当前快照
  snapshot: (context?: LocalLlmHandlerContext<unknown>) => Promise<LocalLlmSnapshot>;
  // 选择并保存模块
  selectModule: (context?: LocalLlmHandlerContext<unknown>) => Promise<LocalLlmSnapshot>;
  // 清除模块配置
  clearModule: (context?: LocalLlmHandlerContext<unknown>) => Promise<LocalLlmSnapshot>;
  // 重新扫描模型目录
  scanModels: (context?: LocalLlmHandlerContext<LocalLlmScanRequest>) => Promise<LocalLlmSnapshot>;
  // 加载模型实例
  loadInstance: (
    context?: LocalLlmHandlerContext<LocalLlmLoadInstanceRequest>,
  ) => Promise<LocalLlmSnapshot>;
  // 按加载预设估算显存/内存占用
  estimateMemory: (
    context?: LocalLlmHandlerContext<LocalLlmLoadRequest>,
  ) => Promise<LocalLlmEstimateResponse>;
  // 卸载模型实例
  unloadInstance: (
    context?: LocalLlmHandlerContext<LocalLlmUnloadInstanceRequest>,
  ) => Promise<LocalLlmSnapshot>;
  // 读取受信分发清单中可安装的模块版本
  distributionList: (context?: LocalLlmHandlerContext<unknown>) => Promise<LocalLlmDistributionListing>;
  // 安装受信分发清单中的指定版本并返回最新快照
  installModule: (
    context?: LocalLlmHandlerContext<{ moduleId: string; moduleVersion: string }>,
  ) => Promise<LocalLlmSnapshot>;
  // 读取最近修改的模块日志尾部
  logTail: (
    context?: LocalLlmHandlerContext<{ maxLines?: number }>,
  ) => Promise<LocalLlmLogTailResponse>;
  // 读取本地网关最近请求用量
  gatewayRequestLog: () => Promise<LocalLlmGatewayRequestLogResponse>;
  // 搜索 Hugging Face 上的 GGUF 仓库
  discoverModels: (
    context?: LocalLlmHandlerContext<{ query: string; limit?: number }>,
  ) => Promise<LocalLlmDiscoverResponse>;
  // 读取 Hugging Face 仓库的 GGUF 文件详情
  discoverFiles: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<LocalLlmDiscoverFilesResponse>;
  // 开始下载 Discover 中的 GGUF 文件
  downloadDiscoverFile: (
    context?: LocalLlmHandlerContext<{
      repoId: string;
      fileName: string;
      sha256?: string | null;
      sizeBytes?: number | null;
      replace?: boolean;
      source?: 'modelscope';
    }>,
  ) => Promise<LocalLlmModelDownloadStatus>;
  modelscopeSearch: (
    context?: LocalLlmHandlerContext<{ query: string; limit?: number }>,
  ) => Promise<{ models: LocalLlmDiscoverModel[] }>;
  modelscopeFiles: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<LocalLlmDiscoverFilesResponse>;
  modelsImport: (
    context?: LocalLlmHandlerContext<{
      mode?: 'preview' | 'apply';
      dir?: string;
      strategy?: 'hardlink' | 'copy';
    }>,
  ) => Promise<LocalLlmImportResponse>;
  monitorSample: () => Promise<LocalLlmMonitorSampleResponse>;
  diagnoseLastFault: () => Promise<LocalLlmDiagnoseFaultResponse>;
  discoverResolve: (
    context?: LocalLlmHandlerContext<{ input: string }>,
  ) => Promise<LocalLlmDiscoverResolveResponse>;
  visionResolveRepo: (
    context?: LocalLlmHandlerContext<{ repoId: string; source?: VisionSource }>,
  ) => Promise<VisionRepoFilesInfo>;
  visionPickMedia: (
    context?: LocalLlmHandlerContext<{ kind: 'image' | 'video' }>,
  ) => Promise<VisionPickedMedia>;
  visionExtractFrames: (
    context?: LocalLlmHandlerContext<{ videoPath: string; frameCount?: number }>,
  ) => Promise<VisionVideoFrames>;
  visionChat: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      prompt: string;
      images: VisionInputImage[];
      maxTokens?: number;
      history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    }>,
  ) => Promise<VisionChatResult>;
  visionGatewayStatus: (
    context?: LocalLlmHandlerContext<Record<string, never>>,
  ) => Promise<VisionGatewayStatus>;
  visionGatewayStart: (
    context?: LocalLlmHandlerContext<{ port?: number }>,
  ) => Promise<VisionGatewayStatus>;
  visionGatewayStop: (
    context?: LocalLlmHandlerContext<Record<string, never>>,
  ) => Promise<VisionGatewayStatus>;
  visionSkillInstall: (
    context?: LocalLlmHandlerContext<{ action: 'export' | 'install' | 'uninstall' }>,
  ) => Promise<VisionSkillActionResult>;
  // 查询 Discover 下载任务状态
  downloadDiscoverStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmModelDownloadStatus>;
  // 网络源体检
  networkProbe: () => Promise<LocalLlmNetworkProbeResult>;
  // 读取或设置模型源优先顺序
  networkOrder: (
    context?: LocalLlmHandlerContext<{ order?: LocalLlmNetworkOrderMode }>,
  ) => Promise<{ order: LocalLlmNetworkOrderMode }>;
  // 扫描模型目录残留
  cacheScan: () => Promise<LocalLlmCleanupScan>;
  // 清理确认的残留文件
  cacheClean: (
    context?: LocalLlmHandlerContext<{ paths: string[] }>,
  ) => Promise<LocalLlmCleanupResult>;
  // 取消 Discover 下载任务
  cancelDiscoverDownload: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmModelDownloadStatus>;
  downloadsList: () => Promise<{ tasks: LocalLlmModelDownloadStatus[] }>;
  downloadsPause: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmModelDownloadStatus>;
  downloadsResume: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmModelDownloadStatus>;
  // 检查已下载模型是否有远端更新
  checkModelUpdates: () => Promise<LocalLlmModelUpdateResponse>;
  // 对已加载本地模型跑一次简短速度测试
  benchmark: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      prompt?: string;
      maxTokens?: number;
      runs?: number;
    }>,
  ) => Promise<LocalLlmBenchmarkResult>;
  // 自动查找当前预算下可放下的最大 GPU 层数
  autoGpuLayers: (context?: LocalLlmHandlerContext<unknown>) => Promise<LocalLlmAutoGpuLayersResponse>;
  // 开始 GGUF 量化任务
  quantizeModel: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      type: string;
      allowRequantize?: boolean;
      imatrixPath?: string;
      threads?: number;
    }>,
  ) => Promise<LocalLlmQuantizeStatus>;
  // 查询 GGUF 量化任务状态
  quantizeStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmQuantizeStatus>;
  // 取消 GGUF 量化任务
  cancelQuantize: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmQuantizeStatus>;
  // 从文本生成 imatrix
  generateImatrix: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      textPath: string;
      threads?: number;
      chunks?: number;
    }>,
  ) => Promise<LocalLlmImatrixStatus>;
  // 查询 imatrix 生成任务状态
  imatrixStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmImatrixStatus>;
  // 取消 imatrix 生成任务
  cancelImatrix: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmImatrixStatus>;
  // 把 HF 模型目录转换为 GGUF
  convertHfToGguf: (
    context?: LocalLlmHandlerContext<{
      inputDir: string;
      scriptPath?: string;
      outType?: string;
    }>,
  ) => Promise<LocalLlmHfConvertStatus>;
  // 查询 HF 转 GGUF 任务状态
  convertHfStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmHfConvertStatus>;
  // 取消 HF 转 GGUF 任务
  cancelHfConvert: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmHfConvertStatus>;
  // 读取自定义 llama.cpp 构建目录
  getLlamaBuild: () => Promise<LocalLlmLlamaBuildResponse>;
  // 设置或清除自定义 llama.cpp 构建目录
  setLlamaBuild: (
    context?: LocalLlmHandlerContext<{ directory: string | null }>,
  ) => Promise<LocalLlmLlamaBuildResponse>;
  // 读取某个模型固定的 llama.cpp 构建目录
  getModelBuild: (
    context?: LocalLlmHandlerContext<{ modelId: string }>,
  ) => Promise<LocalLlmModelBuildResponse>;
  // 设置或清除某个模型固定的 llama.cpp 构建目录
  setModelBuild: (
    context?: LocalLlmHandlerContext<{ modelId: string; directory: string | null }>,
  ) => Promise<LocalLlmModelBuildResponse>;
  // 开始 GPU 层数加载参数扫描
  gpuSweep: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      preset: unknown;
      candidates: unknown;
      kvCacheTypes?: unknown;
      batchSizes?: unknown;
      cpuMoeModes?: unknown;
      prompt?: unknown;
      maxTokens?: unknown;
    }>,
  ) => Promise<LocalLlmGpuSweepStatus>;
  // 查询 GPU 层数扫描状态
  gpuSweepStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmGpuSweepStatus>;
  // 把 PEFT LoRA 目录转换为 GGUF 适配器
  convertLoraToGguf: (
    context?: LocalLlmHandlerContext<{
      peftDir: string;
      baseDir: string;
      scriptPath?: string;
      outType?: string;
    }>,
  ) => Promise<LocalLlmLoraConvertStatus>;
  // 查询 PEFT LoRA 转换任务状态
  convertLoraStatus: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmLoraConvertStatus>;
  // 取消 PEFT LoRA 转换任务
  cancelLoraConvert: (
    context?: LocalLlmHandlerContext<{ taskId: string }>,
  ) => Promise<LocalLlmLoraConvertStatus>;
  // 读取全部模型的按模式覆盖设置
  getModeDefaults: () => Promise<LocalLlmAllModeDefaults>;
  // 设置或清除某模型某模式的覆盖设置
  setModeDefaults: (
    context?: LocalLlmHandlerContext<{
      modelId: string;
      mode: string;
      defaults: unknown;
    }>,
  ) => Promise<LocalLlmModeDefaults | null>;
  // 列出全部冒险
  adventureList: () => Promise<AdventureMeta[]>;
  // 读取单个冒险
  adventureGet: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<Adventure>;
  // 创建冒险
  adventureCreate: (
    context?: LocalLlmHandlerContext<{ setup: Partial<AdventureSetup> }>,
  ) => Promise<Adventure>;
  // 更新冒险设置
  adventureUpdateSetup: (
    context?: LocalLlmHandlerContext<{ id: string; patch: Partial<AdventureSetup> }>,
  ) => Promise<AdventureChange>;
  // 设置重新打开的位置
  adventureSetCurrent: (
    context?: LocalLlmHandlerContext<{ id: string; nodeId: string }>,
  ) => Promise<AdventureChange>;
  // 手工编辑一个段落
  adventureEdit: (context?: LocalLlmHandlerContext<AdventureEdit>) => Promise<AdventureChange>;
  // 删除一个冒险
  adventureDelete: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  // 删除段落分支
  adventureDeleteBranch: (
    context?: LocalLlmHandlerContext<{ id: string; nodeId: string; rev: number }>,
  ) => Promise<AdventureChange>;
  // 开始写新段落
  adventurePlay: (context?: LocalLlmHandlerContext<PlayRequest>) => Promise<AdventureJob>;
  // 重试段落或选项
  adventureRetry: (context?: LocalLlmHandlerContext<RetryRequest>) => Promise<AdventureJob>;
  // 列出冒险任务
  adventureJobs: (
    context?: LocalLlmHandlerContext<{ adventureId: string }>,
  ) => Promise<AdventureJob[]>;
  // 中止任务
  adventureAbort: (context?: LocalLlmHandlerContext<{ jobId: string }>) => Promise<{ ok: true }>;
  // 忘掉任务
  adventureDismiss: (context?: LocalLlmHandlerContext<{ jobId: string }>) => Promise<{ ok: true }>;
  // 读取预设开局
  adventureStarters: () => Promise<AdventureStarter[]>;
  // 读取可用模型列表
  adventureModels: (
    context?: LocalLlmHandlerContext<{ includeRemote?: boolean }>,
  ) => Promise<{ id: string; name: string; loaded: boolean }[]>;
  // 导出 Markdown
  adventureExport: (
    context?: LocalLlmHandlerContext<{ id: string; nodeId?: string | null }>,
  ) => Promise<{ markdown: string; fileName: string }>;
  // 检查 llama.cpp 构建更新
  buildUpdateCheck: () => Promise<LocalLlmBuildUpdateCheck>;
  // 查询构建更新状态
  buildUpdateStatus: () => Promise<LocalLlmBuildUpdateStatus>;
  // 开始构建更新
  buildUpdateStart: (context?: LocalLlmHandlerContext<{ build: number }>) => Promise<LocalLlmBuildUpdateStatus>;
  // 取消构建更新
  buildUpdateCancel: () => Promise<{ ok: true }>;
  // 切换到已就绪的构建
  buildUpdateSwitch: (
    context?: LocalLlmHandlerContext<{ dir: string }>,
  ) => Promise<{ ok: boolean; error?: string }>;
  // 列出可清理的旧构建
  buildUpdateCleanupList: () => Promise<LocalLlmBuildCleanupItem[]>;
  // 清理旧构建
  buildUpdateCleanup: (
    context?: LocalLlmHandlerContext<{ dirs: string[] }>,
  ) => Promise<LocalLlmBuildCleanupResult>;
  // 列出写作项目
  writingList: () => Promise<WritingProjectSummary[]>;
  // 读取写作项目
  writingGet: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<WritingProjectState>;
  // 创建写作项目
  writingCreate: (context?: LocalLlmHandlerContext<{ title: string }>) => Promise<WritingProject>;
  // 更新写作项目
  writingUpdate: (
    context?: LocalLlmHandlerContext<{ id: string; patch: { title?: string; modelId?: string | null } }>,
  ) => Promise<WritingProject>;
  // 保存写作大纲
  writingSaveOutline: (
    context?: LocalLlmHandlerContext<{ id: string; outline: WritingOutline }>,
  ) => Promise<WritingOutline>;
  // 保存场景正文
  writingSaveScene: (
    context?: LocalLlmHandlerContext<{
      projectId: string;
      sceneId: string;
      text: string;
      baseHash?: string;
    }>,
  ) => Promise<{ ok: boolean; saved: boolean }>;
  // 删除写作项目
  writingDelete: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  // 开始写作生成
  writingStart: (
    context?: LocalLlmHandlerContext<{ projectId: string; sceneId: string; kind: WritingJobKind; webSearch?: boolean }>,
  ) => Promise<WritingJob>;
  // 列出写作任务
  writingJobs: (
    context?: LocalLlmHandlerContext<{ projectId: string }>,
  ) => Promise<WritingJob[]>;
  // 中止写作任务
  writingAbort: (context?: LocalLlmHandlerContext<{ jobId: string }>) => Promise<{ ok: true }>;
  // 忘掉写作任务
  writingDismiss: (context?: LocalLlmHandlerContext<{ jobId: string }>) => Promise<{ ok: true }>;
  // 列出写作设定集条目
  writingBibleList: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<WritingBibleEntry[]>;
  // 新建写作设定集条目
  writingBibleCreate: (
    context?: LocalLlmHandlerContext<{ id: string; name: string; kind: string }>,
  ) => Promise<WritingBibleEntry>;
  // 保存写作设定集条目
  writingBibleSave: (
    context?: LocalLlmHandlerContext<{ id: string; entry: WritingBibleEntry }>,
  ) => Promise<WritingBibleEntry>;
  // 删除写作设定集条目
  writingBibleDelete: (
    context?: LocalLlmHandlerContext<{ id: string; entryId: string }>,
  ) => Promise<{ ok: true }>;
  // 列出写作状态事实
  writingStateList: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<WritingStateFact[]>;
  // 新增写作状态事实
  writingStateAdd: (
    context?: LocalLlmHandlerContext<{ id: string; fact: Omit<WritingStateFact, 'id'> }>,
  ) => Promise<WritingStateFact>;
  // 结束一条写作状态事实
  writingStateEnd: (
    context?: LocalLlmHandlerContext<{ id: string; factId: string; until: string }>,
  ) => Promise<{ ok: true }>;
  // 删除写作状态事实
  writingStateDelete: (
    context?: LocalLlmHandlerContext<{ id: string; factId: string }>,
  ) => Promise<{ ok: true }>;
  // 从场景提取状态更新建议
  writingStateUpdateSuggest: (
    context?: LocalLlmHandlerContext<{ id: string; sceneId: string }>,
  ) => Promise<WritingStateChange[]>;
  // 检查一个写作场景
  writingCheck: (
    context?: LocalLlmHandlerContext<{ id: string; sceneId: string }>,
  ) => Promise<WritingCheckResult>;
  // 读取写作检查结果
  writingChecks: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<Record<string, WritingCheckResult>>;
  // 忽略写作检查的一条发现
  writingCheckDismiss: (
    context?: LocalLlmHandlerContext<{ id: string; sceneId: string; index: number }>,
  ) => Promise<WritingCheckResult | null>;
  // 列出写作场景历史快照
  writingHistoryList: (
    context?: LocalLlmHandlerContext<{ id: string; sceneId: string }>,
  ) => Promise<WritingHistoryItem[]>;
  // 读取写作历史快照
  writingHistoryRead: (
    context?: LocalLlmHandlerContext<{ id: string; snapshot: string }>,
  ) => Promise<{ text: string }>;
  // 恢复写作历史快照
  writingHistoryRestore: (
    context?: LocalLlmHandlerContext<{ id: string; sceneId: string; snapshot: string }>,
  ) => Promise<{ text: string }>;
  // 读取写作 guided 状态
  writingGuidedGet: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<WritingGuidedState>;
  // 保存写作 guided 状态
  writingGuidedSave: (
    context?: LocalLlmHandlerContext<{ id: string; guided: WritingGuidedState }>,
  ) => Promise<WritingGuidedState>;
  // guided 规划章节
  writingGuidedPlanChapters: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<WritingChapterProposal[]>;
  // 幕规划
  writingGuidedPlanActs: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<{ title: string; intent: string }[]>;
  // guided 规划场景
  writingGuidedPlanScenes: (
    context?: LocalLlmHandlerContext<{ id: string; chapterId: string }>,
  ) => Promise<WritingSceneProposal[]>;
  // 列出写作回收站
  writingTrashList: () => Promise<WritingTrashItem[]>;
  // 从回收站恢复写作项目
  writingTrashRestore: (
    context?: LocalLlmHandlerContext<{ trashId: string }>,
  ) => Promise<WritingProject>;
  // 彻底删除回收站项目
  writingTrashPurge: (
    context?: LocalLlmHandlerContext<{ trashId: string }>,
  ) => Promise<{ ok: true }>;
  // 保存写作风格说明
  writingStyleSave: (
    context?: LocalLlmHandlerContext<{ id: string; text: string }>,
  ) => Promise<{ text: string }>;
  // 写作角色访谈
  writingInterview: (
    context?: LocalLlmHandlerContext<{
      id: string;
      entryId: string;
      messages: { role: 'user' | 'assistant'; content: string }[];
    }>,
  ) => Promise<{ text: string }>;
  // 导出写作全书
  writingExport: (
    context?: LocalLlmHandlerContext<{ id: string; format: 'markdown' | 'text' }>,
  ) => Promise<{ path: string; words: number }>;
  // 数据集
  datasetList: () => Promise<DatasetSummary[]>;
  datasetGet: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<DatasetRun>;
  datasetCreate: (
    context?: LocalLlmHandlerContext<DatasetCreate>,
  ) => Promise<DatasetRun>;
  datasetStart: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<DatasetRun>;
  datasetStop: (
    context?: LocalLlmHandlerContext<{ id: string; now: boolean }>,
  ) => Promise<{ ok: true }>;
  datasetMark: (
    context?: LocalLlmHandlerContext<{
      id: string;
      itemId: string;
      patch: { verdict?: DatasetVerdict; edited?: string | null };
    }>,
  ) => Promise<DatasetItem>;
  datasetRetry: (
    context?: LocalLlmHandlerContext<{ id: string; itemIds: string[] }>,
  ) => Promise<DatasetRun>;
  datasetDelete: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<{ ok: true }>;
  datasetExport: (
    context?: LocalLlmHandlerContext<{ id: string; undecided: boolean }>,
  ) => Promise<{ outDir: string; train: number; pairs: number; dropped: Record<string, number> }>;
  // 网页工具设置
  webSettingsGet: () => Promise<WebToolSettings>;
  webSettingsSave: (
    context?: LocalLlmHandlerContext<{ settings: WebToolSettings }>,
  ) => Promise<WebToolSettings>;
  // Python 沙箱工具
  pythonSettingsGet: () => Promise<PythonToolSettings>;
  pythonSettingsSave: (
    context?: LocalLlmHandlerContext<{ settings: PythonToolSettings }>,
  ) => Promise<PythonToolSettings>;
  pythonRun: (
    context?: LocalLlmHandlerContext<{ code: string; timeoutSeconds?: number }>,
  ) => Promise<{ text: string; isError: boolean }>;
  // 提示词库
  promptsList: () => Promise<SavedPrompt[]>;
  promptsSave: (
    context?: LocalLlmHandlerContext<{ prompt: { id?: string; title: string; text: string } }>,
  ) => Promise<SavedPrompt[]>;
  promptsDelete: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<SavedPrompt[]>;
  promptsUsed: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  promptsImport: (
    context?: LocalLlmHandlerContext<{ text: string }>,
  ) => Promise<{ added: number; skipped: number; list: SavedPrompt[] }>;
  promptsExport: () => Promise<{ count: number; json: string }>;
  // 评审模型
  judgeStart: (context?: LocalLlmHandlerContext<{ job: JudgeJob }>) => Promise<{ jobId: string }>;
  judgeStop: (context?: LocalLlmHandlerContext<{ jobId: string }>) => Promise<{ ok: true }>;
  judgeActive: () => Promise<JudgeProgress[]>;
  judgeVerdicts: (
    context?: LocalLlmHandlerContext<{ jobId: string }>,
  ) => Promise<JudgeVerdictEvent[]>;
  // 写作基准
  wbenchList: () => Promise<BenchRunEntry[]>;
  wbenchGet: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<WritingBenchRun>;
  wbenchSave: (context?: LocalLlmHandlerContext<{ run: WritingBenchRun }>) => Promise<WritingBenchRun>;
  wbenchDelete: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  wbenchPrompts: () => Promise<BenchPrompt[]>;
  wbenchSavePrompts: (
    context?: LocalLlmHandlerContext<{ prompts: BenchPrompt[] }>,
  ) => Promise<BenchPrompt[]>;
  wbenchStart: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<WritingBenchRun>;
  wbenchStop: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  // 本地 API 服务器
  apiServerStatus: () => Promise<ApiServerStatus>;
  apiServerLogs: () => Promise<ApiRequestLog[]>;
  apiServerSettingsGet: () => Promise<ApiServerSettings>;
  apiServerSettingsSave: (
    context?: LocalLlmHandlerContext<{ settings: ApiServerSettings }>,
  ) => Promise<ApiServerSettings>;
  apiServerStart: () => Promise<ApiServerStatus>;
  apiServerStop: () => Promise<ApiServerStatus>;
  // OpenRouter 云模型
  cloudState: () => Promise<CloudState>;
  cloudSetKey: (context?: LocalLlmHandlerContext<{ key: string }>) => Promise<CloudState>;
  cloudCheckKey: () => Promise<CloudState>;
  cloudCatalog: (context?: LocalLlmHandlerContext<{ refresh: boolean }>) => Promise<CloudCatalog>;
  cloudAddModel: (context?: LocalLlmHandlerContext<{ slug: string }>) => Promise<CloudState>;
  cloudUpdateModel: (
    context?: LocalLlmHandlerContext<{ slug: string; patch: CloudModelPatch }>,
  ) => Promise<CloudState>;
  cloudRemoveModel: (context?: LocalLlmHandlerContext<{ slug: string }>) => Promise<CloudState>;
  cloudSetOptions: (
    context?: LocalLlmHandlerContext<{ patch: Partial<CloudOptions> }>,
  ) => Promise<CloudState>;
  cloudChat: (
    context?: LocalLlmHandlerContext<{ request: Record<string, unknown> }>,
  ) => Promise<
    | { ok: true; value: unknown; cost: number }
    | { ok: false; error: string; kind: import('../../../../../shared/localLlm/cloud').CloudErrorKind }
  >;
  // 语音
  voiceStatus: () => Promise<VoiceStatus>;
  voiceTranscribe: (
    context?: LocalLlmHandlerContext<{ wavBase64: string }>,
  ) => Promise<{ ok: true; text: string } | { ok: false; error: string }>;
  voiceSpeak: (
    context?: LocalLlmHandlerContext<{ id: string; text: string }>,
  ) => Promise<
    | { ok: true; parts: { part: number; wavBase64: string; last: boolean }[] }
    | { ok: false; error: string }
  >;
  voiceStopSpeaking: () => Promise<{ ok: true }>;
  voiceGet: (
    context?: LocalLlmHandlerContext<{ what: VoiceGet }>,
  ) => Promise<{ ok: true } | { ok: false; error: string }>;
  voiceCancelGet: () => Promise<{ ok: true }>;
  voiceSettingsGet: () => Promise<VoiceSettings>;
  voiceSettingsSave: (
    context?: LocalLlmHandlerContext<{ settings: VoiceSettings }>,
  ) => Promise<VoiceSettings>;
  // 文档 RAG
  ragList: () => Promise<RagFolder[]>;
  ragAdd: (
    context?: LocalLlmHandlerContext<{ path: string }>,
  ) => Promise<{ ok: true; folder: RagFolder } | { ok: false; error: string }>;
  ragRemove: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<{ ok: true }>;
  ragReindex: (
    context?: LocalLlmHandlerContext<{ id: string; full?: boolean }>,
  ) => Promise<{ ok: true }>;
  ragSearch: (
    context?: LocalLlmHandlerContext<{ folderIds: string[]; query: string }>,
  ) => Promise<{ ok: true; hits: RagHit[] } | { ok: false; error: string }>;
  ragSettingsGet: () => Promise<RagSettings>;
  ragSettingsSave: (
    context?: LocalLlmHandlerContext<{ settings: RagSettings }>,
  ) => Promise<RagSettings>;
  // PDF 读取
  pdfRead: (
    context?: LocalLlmHandlerContext<{
      path: string;
      pages?: string | null;
      query?: string;
      offset?: number;
    }>,
  ) => Promise<{ text: string; isError: boolean }>;
  // 手机访问
  phoneStatus: () => Promise<PhoneStatus>;
  phoneSetEnabled: (
    context?: LocalLlmHandlerContext<{ enabled: boolean }>,
  ) => Promise<PhoneStatus>;
  phonePairing: () => Promise<PhonePairing>;
  phoneNewToken: () => Promise<PhonePairing>;
  phoneDisconnect: (
    context?: LocalLlmHandlerContext<{ clientId: string }>,
  ) => Promise<{ ok: true }>;
  // vast.ai 租用
  vastStatus: () => Promise<VastStatus>;
  vastSetKey: (context?: LocalLlmHandlerContext<{ key: string }>) => Promise<VastStatus>;
  vastOffers: (
    context?: LocalLlmHandlerContext<{ filter: OfferFilter }>,
  ) => Promise<OfferSearch>;
  vastInstances: () => Promise<VastInstanceDetail[]>;
  vastInstanceAction: (
    context?: LocalLlmHandlerContext<{ id: number; action: 'start' | 'stop' | 'destroy' }>,
  ) => Promise<{ ok: true }>;
  vastMachines: () => Promise<MachineLists>;
  vastMarkMachine: (
    context?: LocalLlmHandlerContext<{ kind: 'ignore' | 'favorite'; req: MarkMachineRequest }>,
  ) => Promise<MachineLists>;
  vastUnmarkMachine: (
    context?: LocalLlmHandlerContext<{ kind: 'ignore' | 'favorite'; machineId: number }>,
  ) => Promise<MachineLists>;
  // vast.ai 租用
  vastRent: (
    context?: LocalLlmHandlerContext<{ offerId: number; diskGb: number; label: string }>,
  ) => Promise<{ contractId: number }>;
  vastRentals: () => Promise<RentalsFile>;
  vastAttach: (context?: LocalLlmHandlerContext<{ instanceId: number }>) => Promise<RentalsFile>;
  vastDetach: (context?: LocalLlmHandlerContext<{ instanceId: number }>) => Promise<RentalsFile>;
  // 租用实例 ssh 探测
  remoteProbe: (
    context?: LocalLlmHandlerContext<{ instanceId: number }>,
  ) => Promise<
    | { ok: true; probe: RemoteProbe; note: string | null }
    | { ok: false; error: string; kind?: string }
  >;
  // 忘掉实例主机密钥
  remoteForgetHostkey: (
    context?: LocalLlmHandlerContext<{ instanceId: number }>,
  ) => Promise<{ ok: true }>;
  // 启动租用实例后台操作（安装 / 启动 / 查询 / 停止）
  remoteOpsStart: (
    context?: LocalLlmHandlerContext<{
      kind: RemoteOpKind;
      instanceId: number;
        modelPath?: string;
        name?: string;
        port?: number;
        ctxSize?: number;
        mmprojPath?: string;
      repo?: string;
      folder?: string;
      localPath?: string;
    }>,
  ) => Promise<RemoteOpState>;
  // 查询后台操作状态
  remoteOpsStatus: () => Promise<RemoteOpState>;
  // 打开隧道
  remoteTunnelOpen: (
    context?: LocalLlmHandlerContext<{ instanceId: number; port?: number; name?: string }>,
  ) => Promise<RemoteTunnel>;
  // 关闭隧道
  remoteTunnelClose: (context?: LocalLlmHandlerContext<{ key: string }>) => Promise<{ ok: boolean }>;
  // 列出隧道
  remoteTunnelList: () => Promise<RemoteTunnel[]>;
  // 实例上的模型文件
  remoteModelFiles: (
    context?: LocalLlmHandlerContext<{ instanceId: number }>,
  ) => Promise<{ files: { path: string; size: number; name: string }[] } | { error: string }>;
  // 写作训练记录
  writingRecordsInfo: () => Promise<WritingRecordsInfo>;
  writingRecordsExport: () => Promise<{ file: string; count: number }>;
  writingRecordsClear: () => Promise<{ ok: true }>;
  // Office 文本读取
  visionClientConfigInstall: (
    context?: LocalLlmHandlerContext<{ target: string; targetPath?: string }>,
  ) => Promise<{ ok: boolean; path?: string; url?: string; error?: string }>;
  documentPickText: () => Promise<{
    ok: boolean;
    fileName?: string;
    text?: string;
    error?: string;
    truncated?: boolean;
  }>;
  officeRead: (
    context?: LocalLlmHandlerContext<{ path: string }>,
  ) => Promise<{ ok: true; text: OfficeText } | { ok: false; error: string }>;
  // 列出 REA MCP 工具
  reTools: () => Promise<ReToolInfo[]>;
  // 设定条目辅助
  writingAssist: (
    context?: LocalLlmHandlerContext<{
      projectId: string;
      kind: 'options' | 'suggest';
      entryId?: string;
      entryKind?: string;
    }>,
  ) => Promise<{
    ok: true;
    options?: string[];
    cards?: { name: string; line: string }[];
  }>;
  // 列出 RE 会话
  reSessions: () => Promise<ReSessionSummary[]>;
  // 读取 RE 会话
  reSessionGet: (context?: LocalLlmHandlerContext<{ id: string }>) => Promise<ReSession | null>;
  // 新建 RE 会话
  reSessionCreate: (
    context?: LocalLlmHandlerContext<{
      title?: string;
      modelId?: string | null;
      clone?: ReClone | null;
    }>,
  ) => Promise<ReSession>;
  // 删除 RE 会话
  reSessionDelete: (
    context?: LocalLlmHandlerContext<{ id: string }>,
  ) => Promise<{ ok: true }>;
  // RE 会话发送消息（工具循环）
  reTurn: (
    context?: LocalLlmHandlerContext<{ sessionId: string; text: string }>,
  ) => Promise<ReChatResponse>;
  // 更新 RE 会话字段
  reSessionUpdate: (
    context?: LocalLlmHandlerContext<{ id: string; patch: ReSessionPatch }>,
  ) => Promise<ReSession | null>;
  // 读取 RE 会话轨迹摘要
  reTraces: () => Promise<ReTraceInfo[]>;
  // RE 总览
  reOverview: () => Promise<ReOverview>;
  // 导出 RE 轨迹
  reTracesExport: () => Promise<{ path: string; count: number }>;
  // 开始 RE 批量运行
  reBatchStart: (
    context?: LocalLlmHandlerContext<{ taskIds?: string[]; lanes?: number }>,
  ) => Promise<ReBatchStatus>;
  // 停止 RE 批量运行
  reBatchStop: () => Promise<ReBatchStatus>;
  // 查询 RE 批量运行状态
  reBatchStatus: () => Promise<ReBatchStatus>;
  // 读取 RE 设置
  reSettingsGet: () => Promise<ReSettings>;
  // 保存 RE 设置
  reSettingsSave: (context?: LocalLlmHandlerContext<{ settings: ReSettings }>) => Promise<ReSettings>;
  // 列出 RE 练习
  rePracticeList: () => Promise<RePracticeInfo>;
  // 评分 RE 练习答案
  rePracticeGrade: (
    context?: LocalLlmHandlerContext<{ taskId: string; answer: string }>,
  ) => Promise<RePracticeGrade>;
  // Coding 模式对话
  codingChat: (
    context?: LocalLlmHandlerContext<{
      modelId?: string | null;
      messages: { role: 'user' | 'assistant'; content: string }[];
      folderIds?: string[];
      webSearch?: boolean;
    }>,
  ) => Promise<{ text: string; sources: RagChatSource[]; webSources?: Array<{ title: string; url: string }> }>;
  // Reverse engineering 模式对话
  reChat: (
    context?: LocalLlmHandlerContext<{
      modelId?: string | null;
      messages: { role: 'user' | 'assistant'; content: string }[];
    }>,
  ) => Promise<{ text: string }>;
  // 读取模型最近一次加载使用的预设
  loadedPreset: (
    context?: LocalLlmHandlerContext<{ modelId: string }>,
  ) => Promise<LocalLlmLoadPreset | null>;
}

// 构造统一不可用错误
function unavailable(): Error {
  return new Error(LOCAL_LLM_UNAVAILABLE_MESSAGE);
}

// 读取服务，缺失时抛出统一错误
function requireService(getService: () => LocalLlmService | null): LocalLlmService {
  const service = getService();
  if (!service) {
    throw unavailable();
  }
  return service;
}

// 判断运行时值是否为普通对象
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 读取请求体中的选择对象
function readSelection(body: unknown): LocalLlmModuleSelection {
  if (!isRecord(body) || !isRecord(body.selection)) {
    throw unavailable();
  }
  const selection = body.selection;
  if (
    (selection.kind !== 'folder' && selection.kind !== 'file' && selection.kind !== 'manifest') ||
    typeof selection.path !== 'string'
  ) {
    throw unavailable();
  }
  return { kind: selection.kind, path: selection.path };
}

// 当前运行中的对外视觉 MCP 句柄
let activeVisionMcp: { port: number; url: string; stop: () => Promise<void> } | null = null;

// 将 LocalLlmService 适配为窄视觉运行时接口
function toVisionRuntimeService(service: LocalLlmService): VisionRuntimeService {
  return {
    getSnapshot: () => service.getSnapshot(),
    loadInstance: (req) => service.loadInstance(req),
    refreshInstances: () => service.refreshInstances(),
    getChatClient: () => service.getSupervisor().getHttpClient(),
    remoteChat: (name, body) => {
      const runtime = getRemoteRuntime(service);
      if (!runtime) return Promise.resolve({ ok: false as const, error: '租用运行时未就绪' });
      return runtime.chat(name, body);
    },
    listRemoteOptions: () => discoverRemoteModels(service, { autoConnect: true }),
  };
}

// 组装对外网关状态与 HTTP / stdio 接入配置 JSON 文本
async function readVisionGatewayStatus(): Promise<VisionGatewayStatus> {
  const running = activeVisionMcp !== null;
  const port = activeVisionMcp?.port ?? null;
  const url = activeVisionMcp?.url ?? null;
  const stdioScriptPath = resolveStdioBridgePath(app.getAppPath(), app.isPackaged, process.resourcesPath);
  const sampleUrl = url || 'http://127.0.0.1:19321/mcp';
  const httpConfig = JSON.stringify({
    mcpServers: { [VISION_MCP_SERVER_NAME]: { type: 'http', url: sampleUrl } },
  }, null, 2);
  const stdioConfig = JSON.stringify({
    mcpServers: {
      [VISION_MCP_SERVER_NAME]: {
        command: process.execPath,
        args: [stdioScriptPath],
        env: { VISION_MCP_URL: sampleUrl, ELECTRON_RUN_AS_NODE: '1' },
      },
    },
  }, null, 2);
  const installed = await SkillService.getByFolderName('local-llm-vision').catch(() => null);
  return {
    running,
    port,
    url,
    stdioScriptPath,
    httpConfig,
    stdioConfig,
    skillInstalled: Boolean(installed),
    tools: VISION_MCP_TOOL_SPECS.map((t) => ({ name: t.name, description: t.description })),
  };
}

// 创建本地 LLM 管理处理器
// 确保对外视觉 MCP HTTP 服务正在运行（供一键写配置与 Skill 安装自动关联复用）
async function ensureVisionMcpRunning(service: LocalLlmService) {
  if (activeVisionMcp) return activeVisionMcp;
  const handle = await startVisionMcpHttpServer(
    makeVisionMcpHandlers(toVisionRuntimeService(service)),
    0,
  );
  activeVisionMcp = handle;
  return handle;
}

export function createLocalLlmHandlers(
  getService: () => LocalLlmService | null,
): LocalLlmRouteHandlers {
  const modelDownloads = new LocalLlmModelDownloadManager();
  const quantizeManager = new LocalLlmQuantizeManager();
  const imatrixManager = new LocalLlmImatrixManager();
  const hfConvertManager = new LocalLlmHfConvertManager();
  let gpuSweepManager: LocalLlmGpuSweepManager | null = null;
  const loraConvertManager = new LocalLlmLoraConvertManager();
  let adventureStore: AdventureStore | null = null;
  let adventureRuns: AdventureRuns | null = null;
  let buildUpdater: LlamaBuildUpdater | null = null;
  let reStore: ReSessionStore | null = null;
  let reBatchManager: ReBatchManager | null = null;
  let datasetService: DatasetService | null = null;
  let promptStore: PromptStore | null = null;
  let judgeService: JudgeService | null = null;
  let wbenchService: WritingBenchService | null = null;
  let apiServer: LocalApiServer | null = null;
  let apiAutoStarted = false;
  // 按设置的 autoStart 自动启动一次
  const maybeAutoStartApi = async (service: LocalLlmService): Promise<void> => {
    if (apiAutoStarted) return;
    apiAutoStarted = true;
    try {
      const settings = await readApiServerSettings(path.dirname(service.getConfigFilePath()));
      if (!settings.autoStart) return;
      const server = getApiServer(service);
      if (!server.status().running) await server.start(settings);
    } catch {
      // 启动失败时状态查询会显示未运行
    }
  };
  let phoneServer: PhoneServer | null = null;
  // 向手机推送事件（未监听时无操作）
  const phoneEmit = (channel: string, payload: unknown): void => {
    phoneServer?.send(channel, payload);
  };
  let vastService: VastService | null = null;
  // 延迟创建 ssh 运行器（复用 vast 服务的实例目录）
  let remoteSshRunner: SshRunner | null = null;
  // 延迟创建 vast.ai 服务
  const getVast = (service: LocalLlmService): VastService => {
    if (!vastService) {
      vastService = new VastService({
        dir: path.join(path.dirname(service.getConfigFilePath()), 'vast'),
        safeStorage,
      });
    }
    return vastService;
  };
  // 延迟创建实例 ssh 运行器
  const getRemoteSsh = (service: LocalLlmService): SshRunner => {
    if (!remoteSshRunner) {
      remoteSshRunner = new SshRunner({
        directory: getVast(service).rentalDirectory(),
        knownHostsDir: path.join(path.dirname(service.getConfigFilePath()), 'vast'),
      });
    }
    return remoteSshRunner;
  };
  // 延迟创建后台操作管理器
  let remoteOps: RemoteOps | null = null;
  const getRemoteOps = (service: LocalLlmService): RemoteOps => {
    if (!remoteOps) remoteOps = new RemoteOps({ runner: getRemoteSsh(service) });
    return remoteOps;
  };
  // 延迟创建隧道登记表
  let remoteTunnels: RemoteTunnelRegistry | null = null;
  const getRemoteTunnels = (service: LocalLlmService): RemoteTunnelRegistry => {
    if (!remoteTunnels) remoteTunnels = new RemoteTunnelRegistry({ runner: getRemoteSsh(service) });
    return remoteTunnels;
  };
  // 租用运行时：隧道非流 / 流式调用（API 服务器与各模式共用）
  const remoteChat = async (
    service: LocalLlmService,
    name: string,
    body: Record<string, unknown>,
  ): Promise<{ ok: true; value: unknown } | { ok: false; error: string }> => {
    const tunnel = getRemoteTunnels(service).find(name);
    if (!tunnel) return { ok: false, error: '该实例的隧道未就绪。' };
    try {
      const res = await fetch(`http://127.0.0.1:${tunnel.localPort}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, model: name }),
      });
      if (!res.ok) return { ok: false, error: `HTTP ${res.status}` };
      return { ok: true, value: await res.json() };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  const remoteChatStream = async (
    service: LocalLlmService,
    name: string,
    body: Record<string, unknown>,
    onChunk: (chunk: Uint8Array) => void,
  ): Promise<{ ok: boolean; error?: string }> => {
    const tunnel = getRemoteTunnels(service).find(name);
    if (!tunnel) return { ok: false, error: '该实例的隧道未就绪。' };
    try {
      const res = await fetch(`http://127.0.0.1:${tunnel.localPort}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
        body: JSON.stringify({ ...body, model: name, stream: true }),
      });
      if (!res.ok || !res.body) return { ok: false, error: `HTTP ${res.status}` };
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        onChunk(value);
      }
      return { ok: true };
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
  };
  // 把本工厂的单例绑定为全局租用运行时
  bindRemoteRuntime((service) =>
    typeof (service as LocalLlmService).getConfigFilePath === 'function'
      ? {
          vast: getVast(service as LocalLlmService),
          ssh: getRemoteSsh(service as LocalLlmService),
          tunnels: getRemoteTunnels(service as LocalLlmService),
          chat: (name, body) => remoteChat(service as LocalLlmService, name, body),
          chatStream: (name, body, onChunk) =>
            remoteChatStream(service as LocalLlmService, name, body, onChunk),
        }
      : null,
  );
  let phoneState: PhoneStatus['state'] = 'off';
  let phoneError: string | null = null;
  let phoneAddresses: string[] = [];
  // 手机可调用的通道集合
  const phoneChannels = new Set<string>(PHONE_INVOKE_CHANNELS);
  // 应答一次手机调用
  const invokePhone = async (
    service: LocalLlmService,
    channel: string,
    args: unknown[],
  ): Promise<unknown> => {
    if (!phoneChannels.has(channel)) throw new Error('That is not available from the phone.');
    switch (channel) {
      case 'app:ping':
        return { ok: true, protocol: PHONE_PROTOCOL };
      case 'models:list': {
        const snapshot = service.getSnapshot();
        const loaded = new Set(
          snapshot.instances
            .filter((i) => i.state === 'ready' || i.state === 'busy' || i.state === 'idle')
            .map((i) => i.modelId),
        );
        return snapshot.models.map((model) => ({
          id: model.id,
          name: model.displayName,
          loaded: loaded.has(model.id),
        }));
      }
      case 'writing:list':
        return getWriting(service).store.list();
      case 'writing:state': {
        const id = typeof args[0] === 'string' ? args[0] : '';
        if (!id) throw new Error('Project id is required.');
        return getWriting(service).store.get(id);
      }
      case 'writing:save-scene': {
        const projectId = typeof args[0] === 'string' ? args[0] : '';
        const sceneId = typeof args[1] === 'string' ? args[1] : '';
        const text = typeof args[2] === 'string' ? args[2] : '';
        if (!projectId || !sceneId) throw new Error('Project and scene id are required.');
        await getWriting(service).store.saveSceneText(projectId, sceneId, text);
        return { ok: true };
      }
      case 'adventure:list':
        return getAdventure(service).store.list();
      case 'prompts:list':
        return getPrompts(service).all();
      case 'prompts:save': {
        const raw = (args[0] ?? {}) as Record<string, unknown>;
        return getPrompts(service).save(raw);
      }
      case 'prompts:delete': {
        const id = typeof args[0] === 'string' ? args[0] : '';
        if (!id) throw new Error('Prompt id is required.');
        return getPrompts(service).remove(id);
      }
      default:
        throw new Error('That is not available from the phone.');
    }
  };
  // 手机设置文件目录
  const phoneDir = (service: LocalLlmService): string => path.dirname(service.getConfigFilePath());
  // 按设置启动 / 重启监听
  const applyPhone = async (service: LocalLlmService): Promise<void> => {
    const settings = await readPhoneSettings(phoneDir(service));
    if (!settings.enabled) {
      if (phoneServer) await phoneServer.close().catch(() => undefined);
      phoneServer = null;
      phoneState = 'off';
      phoneError = null;
      phoneAddresses = [];
      return;
    }
    const addresses = phoneListenAddresses();
    if (addresses.length === 0) {
      if (phoneServer) await phoneServer.close().catch(() => undefined);
      phoneServer = null;
      phoneState = 'error';
      phoneError = 'This computer has no Tailscale or LAN address to listen on.';
      return;
    }
    const server = new PhoneServer(
      {
        invoke: async (_owner, channel, args) => invokePhone(service, channel, args),
        version: app.getVersion(),
        name: hostname(),
      },
      () => undefined,
    );
    try {
      await server.listen(addresses, settings.port, settings.token);
    } catch (error) {
      phoneState = 'error';
      phoneError = error instanceof Error ? error.message : String(error);
      return;
    }
    if (phoneServer) await phoneServer.close().catch(() => undefined);
    phoneServer = server;
    phoneState = 'on';
    phoneError = null;
    phoneAddresses = addresses;
  };
  // 组装状态
  const phoneStatusOf = (enabled: boolean): PhoneStatus => {
    return {
      enabled,
      state: phoneState,
      port: phoneServer?.port ?? 0,
      addresses: phoneAddresses,
      clients: phoneServer?.clients() ?? [],
      ...(phoneError ? { error: phoneError } : {}),
    };
  };
  let openRouterService: OpenRouterService | null = null;
  let voiceService: VoiceService | null = null;
  let voiceSettingsCache: VoiceSettings | null = null;
  let voiceAudioSink: { part: number; wav: Uint8Array; last: boolean }[] | null = null;
  let ragService: RagService | null = null;
  let ragEmbedder: ServerEmbedder | null = null;
  let ragSettingsCache: RagSettings | null = null;
  // 延迟创建 RAG 服务
  const getRag = (service: LocalLlmService): RagService => {
    if (!ragService) {
      ragEmbedder = new ServerEmbedder({
        resolveExe: async () => {
          const dir = service.getLlamaBuildDirectory?.() ?? null;
          const exe = dir ? resolveLlamaServer(dir) : null;
          if (exe) return exe;
          const envServer = process.env.YUNA_LOCAL_LLM_LLAMA_SERVER;
          if (envServer) return envServer;
          throw new Error('llama-server path is unknown.');
        },
        model: () => {
          const id = ragSettingsCache?.embeddingModelId;
          if (!id) return null;
          const p = service.getModelSourcePath(id);
          return p ? { path: p, gpuLayers: ragSettingsCache?.gpuLayers ?? 0 } : null;
        },
      });
      ragService = new RagService({
        dataDir: path.join(path.dirname(service.getConfigFilePath()), 'rag'),
        embedder: ragEmbedder,
        readPdf: (target, signal) => readPdfPages(target, signal),
        readOfficeText: async (target) => {
          const bytes = await fsPromises.readFile(target);
          return readOffice(new Uint8Array(bytes)).text;
        },
        onChange: () => undefined,
      });
    }
    return ragService;
  };
  // 读取并缓存 RAG 设置
  const loadRagSettings = async (service: LocalLlmService): Promise<RagSettings> => {
    ragSettingsCache = await readRagSettings(path.join(path.dirname(service.getConfigFilePath()), 'rag'));
    return ragSettingsCache;
  };
  // 延迟创建语音服务
  const getVoice = (service: LocalLlmService): VoiceService => {
    if (!voiceService) {
      voiceService = new VoiceService({
        dataDir: path.join(path.dirname(service.getConfigFilePath()), 'voice'),
        settings: () => voiceSettingsCache ?? DEFAULT_VOICE_SETTINGS,
        resolveEngineExe: async () => {
          const custom = process.env.YUNA_LOCAL_LLM_LLAMA_SERVER;
          if (custom) return custom;
          throw new Error('llama-server path is unknown.');
        },
        onAudio: (event) => {
          voiceAudioSink?.push({ part: event.part, wav: event.wav, last: event.last });
        },
        onDownload: () => undefined,
      });
    }
    return voiceService;
  };
  // 读取并缓存语音设置
  const loadVoiceSettings = async (service: LocalLlmService): Promise<VoiceSettings> => {
    voiceSettingsCache = await readVoiceSettings(path.join(path.dirname(service.getConfigFilePath()), 'voice'));
    return voiceSettingsCache;
  };
  // 延迟创建 OpenRouter 服务
  const getOpenRouter = (service: LocalLlmService): OpenRouterService => {
    if (!openRouterService) {
      openRouterService = new OpenRouterService({
        dir: path.join(path.dirname(service.getConfigFilePath()), 'openrouter'),
        safeStorage,
      });
    }
    return openRouterService;
  };
  // 延迟创建本地 API 服务器
  const getApiServer = (service: LocalLlmService): LocalApiServer => {
    if (!apiServer) {
      apiServer = new LocalApiServer({
        service,
        // openrouter/ 模型经云网关
        cloud: {
          listModels: async () => {
            const state = await getOpenRouter(service).getState();
            return state.models
              .filter((model) => model.allowApps)
              .map((model) => ({ id: `openrouter/${model.slug}` }));
          },
          chat: async (body) => {
            const slug = typeof body.model === 'string' ? body.model : '';
            const st = await getOpenRouter(service).getState();
            const def = st.models.find((m) => m.slug === slug);
            if (def && !def.allowApps) return { ok: false, error: '该模型未开启允许其他程序调用' };
            const result = await getOpenRouter(service).chat(body);
            return result.ok ? { ok: true, value: result.value } : { ok: false, error: result.error };
          },
          chatStream: async (body, onChunk) => {
            const slug = typeof body.model === 'string' ? body.model : '';
            const st = await getOpenRouter(service).getState();
            const def = st.models.find((m) => m.slug === slug);
            if (def && !def.allowApps) return { ok: false, error: '该模型未开启允许其他程序调用' };
            const result = await getOpenRouter(service).chatStream(body, onChunk);
            return result.ok ? { ok: true } : { ok: false, error: result.error };
          },
        },
        // vast/ 模型经 ssh 隧道访问租用实例上的 llama-server
        remote: {
          listModels: async () =>
            (await discoverRemoteModels(service, { autoConnect: true })).map((item) => ({ id: item.id })),
          chat: (name, body) => remoteChat(service, name, body),
          chatStream: (name, body, onChunk) => remoteChatStream(service, name, body, onChunk),
        },
      });
    }
    return apiServer;
  };
  // 延迟创建写作基准服务
  const getWbench = (service: LocalLlmService): WritingBenchService => {
    if (!wbenchService) {
      wbenchService = new WritingBenchService({
        dir: path.join(path.dirname(service.getConfigFilePath()), 'wbench'),
        service,
        modeDefaults: (modelId) => service.getModeDefaults()[modelId],
      });
    }
    return wbenchService;
  };
  // 延迟创建评审服务
  const getJudge = (service: LocalLlmService): JudgeService => {
    if (!judgeService) {
      judgeService = new JudgeService({
        service,
        modeDefaults: (modelId) => service.getModeDefaults()[modelId],
      });
    }
    return judgeService;
  };
  // 延迟创建提示词库
  const getPrompts = (service: LocalLlmService): PromptStore => {
    if (!promptStore) {
      promptStore = new PromptStore(
        path.join(path.dirname(service.getConfigFilePath()), 'prompts.json'),
      );
    }
    return promptStore;
  };
  // 延迟创建数据集服务
  const getDataset = (service: LocalLlmService): DatasetService => {
    if (!datasetService) {
      datasetService = new DatasetService({
        dir: path.join(path.dirname(service.getConfigFilePath()), 'datasets'),
        service,
        emit: (event) => phoneEmit('dataset:item', event),
        modeDefaults: (modelId) => service.getModeDefaults()[modelId],
      });
    }
    return datasetService;
  };
  // 延迟创建 RE 批量运行管理器
  const getReBatch = (service: LocalLlmService): ReBatchManager => {
    if (!reBatchManager) {
      reBatchManager = new ReBatchManager({
        getTasks: async () => {
          const dir = path.join(path.dirname(service.getConfigFilePath()), 're');
          const settings = await readReSettings(dir);
          return { kitDir: settings.kitDir, tasks: await readKitTasks(settings.kitDir) };
        },
        // 池模型：设置里的 poolModelIds 按车道轮换
        getModels: async () => {
          const dir = path.join(path.dirname(service.getConfigFilePath()), 're');
          const settings = await readReSettings(dir);
          return settings.poolModelIds && settings.poolModelIds.length
            ? settings.poolModelIds
            : [];
        },
        runTask: async (task, kitDir, modelId) => {
          const exe = path.join(
            task.setDir ?? path.join(kitDir, 'build'),
            'bin',
            task.id,
            task.binary,
          );
          const session: ReSession = {
            id: `batch-${task.id}-${Date.now()}`,
            title: task.id,
            createdAt: Date.now(),
            updatedAt: Date.now(),
            modelId: modelId || null,
            messages: [],
            target: exe,
            goal: task.prompt,
            outcome: 'unrated',
            notes: '',
          };
          const result = await runReChatTurn(
            {
              service,
              modeDefaults: (modelId) => service.getModeDefaults()[modelId],
              listTools: listReaTools,
              callTool: callReaTool,
            },
            session,
            `Task: ${task.prompt}\nTarget: ${exe}\nWhen you have the answer, end with a final line: ANSWER: <value>`,
          );
          const answer = extractAnswer(result.reply);
          const grade = await gradeTask(kitDir, task, answer);
          return {
            taskId: task.id,
            prompt: task.prompt,
            answer,
            expected: grade.expected,
            passed: grade.passed,
            error: null,
          };
        },
      });
    }
    return reBatchManager;
  };
  // 延迟创建 RE 会话存储
  const getReStore = (service: LocalLlmService): ReSessionStore => {
    if (!reStore) {
      reStore = new ReSessionStore(path.join(path.dirname(service.getConfigFilePath()), 're'));
    }
    return reStore;
  };
  let writingStore: WritingStore | null = null;
  let writingRuns: WritingRuns | null = null;
  let writingRecords: WritingRecords | null = null;
  // 延迟创建写作存储与任务管理
  const getWriting = (
    service: LocalLlmService,
  ): { store: WritingStore; runs: WritingRuns } => {
    if (!writingStore || !writingRuns) {
      writingStore = new WritingStore(path.join(path.dirname(service.getConfigFilePath()), 'writing'));
      writingRecords = new WritingRecords(
        path.join(path.dirname(service.getConfigFilePath()), 'writing', 'records.json'),
      );
      writingRuns = new WritingRuns({
        store: writingStore,
        service,
        emit: (job) => phoneEmit('writing:job', job),
        modeDefaults: (modelId) => service.getModeDefaults()[modelId],
        // 成功写作请求记入训练记录
        onFinished: (job, prompt) => {
          const records = writingRecords;
          if (!records) return;
          void records
            .append({
              at: Date.now(),
              projectId: job.projectId,
              sceneId: job.sceneId,
              kind: job.kind,
              modelId: prompt.modelId,
              system: prompt.system,
              user: prompt.user,
              text: job.text,
              ms: job.endedAt !== null ? job.endedAt - job.startedAt : 0,
            })
            .catch(() => undefined);
          // 请求流水：成败都记一行
          void records
            .appendJournal({
              kind: job.kind,
              modelId: prompt.modelId,
              ok: job.error === null,
              chars: job.text.length,
              ms: job.endedAt !== null ? job.endedAt - job.startedAt : 0,
              error: job.error,
            })
            .catch(() => undefined);
        },
      });
    }
    return { store: writingStore, runs: writingRuns };
  };
  // 取写作记录存储（随 getWriting 创建）
  const getWritingRecords = (service: LocalLlmService): WritingRecords => {
    getWriting(service);
    return writingRecords as WritingRecords;
  };
  // 延迟创建构建更新器
  const getBuildUpdater = (service: LocalLlmService): LlamaBuildUpdater => {
    if (!buildUpdater) {
      buildUpdater = new LlamaBuildUpdater({
        configDir: path.dirname(service.getConfigFilePath()),
        getCurrentBuildDirectory: () => service.getLlamaBuildDirectory(),
        getPinnedBuildDirectories: () =>
          service
            .getSnapshot()
            .models.map((model) => service.getModelBuildDirectory(model.id))
            .filter((dir): dir is string => typeof dir === 'string'),
        setBuildDirectory: (directory) => service.setLlamaBuildDirectory(directory),
      });
      void buildUpdater.init();
    }
    return buildUpdater;
  };
  // 延迟创建冒险存储与任务管理
  const getAdventure = (
    service: LocalLlmService,
  ): { store: AdventureStore; runs: AdventureRuns } => {
    if (!adventureStore || !adventureRuns) {
      adventureStore = new AdventureStore({
        dir: path.join(path.dirname(service.getConfigFilePath()), 'adventures'),
      });
      adventureRuns = new AdventureRuns({
        store: adventureStore,
        service,
        emit: (job) => phoneEmit('adventure:job', job),
        modeDefaults: (modelId) => service.getModeDefaults()[modelId],
      });
    }
    return { store: adventureStore, runs: adventureRuns };
  };
  return {
    async snapshot(context) {
      // 快照读取不依赖请求体
      void context;
      const service = requireService(getService);
      // 未就绪时没有可刷新的引擎状态，直接返回快照
      if (service.getSnapshot().managerState !== 'ready') {
        return service.getSnapshot();
      }
      const result = await service.refreshInstances();
      return result.snapshot;
    },
    async selectModule(context) {
      const service = requireService(getService);
      const selection = readSelection(context?.requestBody?.body);
      const result = await service.selectModule(selection);
      if (result.fault) {
        throw unavailable();
      }
      return result.snapshot;
    },
    async clearModule(context) {
      // 清除操作不依赖请求体
      void context;
      const result = await requireService(getService).clearModule();
      if (result.fault) {
        throw unavailable();
      }
      return result.snapshot;
    },
    async scanModels(context) {
      const service = requireService(getService);
      const validated = validateLocalLlmScanRequest(context?.requestBody?.body ?? {});
      if (!validated.ok) {
        throw unavailable();
      }
      const result = await service.scanModels(validated.value);
      if (result.fault) {
        throw unavailable();
      }
      return result.snapshot;
    },
    async loadInstance(context) {
      const service = requireService(getService);
      const validated = validateLocalLlmLoadRequest(context?.requestBody?.body);
      if (!validated.ok) {
        throw unavailable();
      }
      const result = await service.loadInstance(validated.value);
      if (result.fault) {
        throw unavailable();
      }
      return result.snapshot;
    },
    async estimateMemory(context) {
      const service = requireService(getService);
      const validated = validateLocalLlmLoadRequest(context?.requestBody?.body);
      if (!validated.ok) {
        throw unavailable();
      }
      const result = await service.estimateMemory(validated.value);
      if (!result.ok) {
        throw unavailable();
      }
      return result.value;
    },
    async autoGpuLayers(context) {
      const service = requireService(getService);
      const validated = validateLocalLlmLoadRequest(context?.requestBody?.body);
      if (!validated.ok) {
        throw unavailable();
      }
      try {
        return await findAutoGpuLayers(validated.value, (request) =>
          service.estimateMemory(request),
        );
      } catch {
        throw unavailable();
      }
    },
    async unloadInstance(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'string' || body.instanceId.length === 0) {
        throw unavailable();
      }
      const validated = validateLocalLlmUnloadRequest({
        ...(body.force !== undefined ? { force: body.force } : {}),
      });
      if (!validated.ok) {
        throw unavailable();
      }
      const result = await service.unloadInstance({
        instanceId: body.instanceId,
        ...(validated.value.force !== undefined ? { force: validated.value.force } : {}),
      });
      if (result.fault) {
        throw unavailable();
      }
      return result.snapshot;
    },
    async distributionList(context) {
      // 列表读取不依赖请求体
      void context;
      return requireService(getService).getDistributionListing();
    },
    async installModule(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.moduleId !== 'string' ||
        body.moduleId.length === 0 ||
        typeof body.moduleVersion !== 'string' ||
        body.moduleVersion.length === 0
      ) {
        throw unavailable();
      }
      const result = await service.installDistributionModule({
        moduleId: body.moduleId,
        moduleVersion: body.moduleVersion,
      });
      if (!result.ok) {
        throw unavailable();
      }
      return service.getSnapshot();
    },
    async logTail(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      let maxLines = 200;
      if (isRecord(body) && body.maxLines !== undefined) {
        if (
          typeof body.maxLines !== 'number' ||
          !Number.isInteger(body.maxLines) ||
          body.maxLines < 1 ||
          body.maxLines > 500
        ) {
          throw unavailable();
        }
        maxLines = body.maxLines;
      }
      return service.getLogTail(maxLines);
    },
    async gatewayRequestLog() {
      return { entries: getLocalGatewayRequestLog(50) };
    },
    async discoverModels(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.query !== 'string' || !body.query.trim()) {
        throw unavailable();
      }
      let limit = 20;
      if (body.limit !== undefined) {
        if (
          typeof body.limit !== 'number' ||
          !Number.isInteger(body.limit) ||
          body.limit < 1 ||
          body.limit > 50
        ) {
          throw unavailable();
        }
        limit = body.limit;
      }
      try {
        return { models: await searchHuggingFaceGgufModels({ query: body.query, limit }) };
      } catch {
        throw unavailable();
      }
    },
    async discoverFiles(context) {
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(body.id)
      ) {
        throw unavailable();
      }
      try {
        const files = await getHuggingFaceGgufModelFiles({ id: body.id });
        const service = getService();
        const capabilities = service?.getSnapshot().capabilities ?? null;
        const modelsDir = service?.getModelsDirectory() ?? null;
        return {
          files: files.map((file) => ({
            ...file,
            fit: evaluateDiscoverFileFit(file.sizeBytes, capabilities),
            downloaded: isDiscoverFileDownloaded(modelsDir, body.id, file.name),
          })),
        };
      } catch {
        throw unavailable();
      }
    },
    async modelsImport(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        body !== undefined &&
        (!isRecord(body) ||
          (body.mode !== undefined && body.mode !== 'preview' && body.mode !== 'apply') ||
          (body.dir !== undefined && typeof body.dir !== 'string') ||
          (body.strategy !== undefined && body.strategy !== 'hardlink' && body.strategy !== 'copy'))
      ) {
        throw unavailable();
      }
      let dir = body?.dir?.trim() ?? '';
      if (!dir) {
        try {
          const picked = await dialog.showOpenDialog({
            properties: ['openDirectory'],
            title: '选择包含 GGUF 文件的模型文件夹',
          });
          if (picked.canceled || picked.filePaths.length === 0) {
            return { canceled: true };
          }
          dir = picked.filePaths[0];
        } catch {
          throw unavailable();
        }
      }
      const modelsDir = service.getModelsDirectory();
      try {
        if (body?.mode === 'apply') {
          const result = await importModelFolder(dir, modelsDir, body.strategy ?? 'hardlink');
          await service.scanModels({ force: true }).catch(() => undefined);
          return { canceled: false, applied: result };
        }
        const preview = await previewModelImport(dir, modelsDir);
        return { canceled: false, preview };
      } catch {
        throw unavailable();
      }
    },
    async monitorSample() {
      const service = getService();
      const gpu = await sampleGpuMetrics();
      const snapshot = service?.getSnapshot() ?? null;
      const logs = apiServer ? apiServer.getLogs().slice(0, 20) : [];
      const instances = snapshot?.instances ?? [];
      const running = instances.filter((i) => i.state !== 'unloaded');
      // 上下文预算取运行模型的加载预设
      const firstModel = running[0]?.modelId ?? null;
      const preset = firstModel
        ? await Promise.resolve(service?.getLoadedPreset(firstModel)).catch(() => null)
        : null;
      const ttftValues = logs.map((l) => l.ttftMs).filter((v): v is number => typeof v === 'number' && v > 0);
      // 历史采样器：首次冷启动写入当前采样点，后续点由常驻流式进程每秒补齐
      const sampler = getGpuHistorySampler();
      if (gpu.available && gpu.gpus[0] && sampler.getHistory(0, 1).length === 0) {
        const g0 = gpu.gpus[0];
        sampler.pushPoint({
          at: Date.now(),
          index: 0,
          usedMiB: g0.usedMiB,
          totalMiB: g0.totalMiB,
          utilPercent: g0.utilPercent,
          tempC: g0.tempC,
          powerW: g0.powerW,
        });
      }
      const gpuHistory = sampler.getHistory(0, 60).map(({ at, usedMiB, totalMiB, utilPercent, tempC, powerW }) => ({
        at,
        usedMiB,
        totalMiB,
        utilPercent,
        tempC,
        powerW,
      }));
      return {
        sampledAt: Date.now(),
        contextBudgetTokens: preset?.contextSize ?? null,
        gpuHistory,
        ttftStats: {
          avgMs: ttftValues.length ? Math.round(ttftValues.reduce((a, b) => a + b, 0) / ttftValues.length) : 0,
          samples: ttftValues.length,
        },
        gpu,
        instances: running.map((i) => ({
          id: i.id,
          modelId: i.modelId,
          state: i.state,
          activeRequests: i.activeRequests ?? 0,
        })),
        recentRequests: logs.map((l) => ({
          at: l.at,
          model: l.model ?? l.requestedModel ?? '',
          status: l.status ?? 0,
          durationMs: l.durationMs ?? 0,
          tokensPerSecond:
            l.tokensPerSecond ??
            (l.completionTokens && l.durationMs ? Math.round((l.completionTokens / Math.max(0.05, l.durationMs / 1000)) * 10) / 10 : null),
        })),
      };
    },
    async visionResolveRepo(context) {
      const body = context?.requestBody?.body;
      const repoId = isRecord(body) && typeof body.repoId === 'string' ? body.repoId.trim() : '';
      const source: VisionSource = isRecord(body) && body.source === 'huggingface' ? 'huggingface' : 'modelscope';
      if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoId)) {
        throw unavailable();
      }
      const service = getService();
      const modelsDir = service?.getModelsDirectory() ?? null;
      try {
        const files =
          source === 'modelscope'
            ? await getModelScopeGgufFiles({ id: repoId })
            : await getHuggingFaceGgufModelFiles({ id: repoId });
        const pair = selectVisionFilePair(files);
        const enrich = (f: (typeof files)[number] | null) =>
          f
            ? {
                name: f.name,
                sizeBytes: f.sizeBytes,
                sha256: f.sha256,
                downloaded: isDiscoverFileDownloaded(modelsDir, repoId, f.name),
              }
            : null;
        return {
          repoId,
          source,
          mainFile: enrich(pair.main),
          mmprojFile: enrich(pair.mmproj),
          ...(!pair.mmproj ? { message: '该仓库未找到 mmproj 视觉投影文件，请选择带 mmproj 的 GGUF 仓库。' } : {}),
        };
      } catch {
        throw unavailable();
      }
    },
    async visionPickMedia(context) {
      const body = context?.requestBody?.body;
      const kind = isRecord(body) && body.kind === 'video' ? 'video' : 'image';
      try {
        const picked = await dialog.showOpenDialog(
          kind === 'image'
            ? {
                title: '选择图片',
                properties: ['openFile', 'multiSelections'],
                filters: [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
              }
            : {
                title: '选择视频',
                properties: ['openFile'],
                filters: [{ name: '视频', extensions: ['mp4', 'mkv', 'mov', 'avi', 'webm', 'flv', 'wmv', 'm4v'] }],
              },
        );
        if (picked.canceled || picked.filePaths.length === 0) {
          return { canceled: true };
        }
        if (kind === 'video') {
          return { canceled: false, videoPath: picked.filePaths[0] };
        }
        const images: string[] = [];
        let totalChars = 0;
        let skippedBig = false;
        for (const fp of picked.filePaths.slice(0, 8)) {
          const ext = path.extname(fp).toLowerCase();
          const mime = IMAGE_MIME_MAP[ext] ?? 'image/jpeg';
          const buf = await fsPromises.readFile(fp);
          if (buf.length > 8 * 1024 * 1024) {
            skippedBig = true;
            continue;
          }
          const dataUrl = `data:${mime};base64,${buf.toString('base64')}`;
          if (totalChars + dataUrl.length > 35_000_000) {
            skippedBig = true;
            break;
          }
          totalChars += dataUrl.length;
          images.push(dataUrl);
        }
        return {
          canceled: false,
          images,
          ...(skippedBig ? { message: '部分图片因超过 8MB 或总量超限已跳过，请压缩后再试。' } : {}),
        };
      } catch {
        throw unavailable();
      }
    },
    async visionExtractFrames(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.videoPath !== 'string') {
        throw unavailable();
      }
      const frameCount = body.frameCount === undefined ? 8 : Number(body.frameCount);
      if (!Number.isFinite(frameCount) || frameCount < 1 || frameCount > 32) {
        throw unavailable();
      }
      try {
        const resolvedExe = resolveVisionFfmpegExe();
        if (!resolvedExe) {
          return {
            videoPath: body.videoPath,
            videoName: path.basename(body.videoPath),
            durationSec: 0,
            frames: [],
            error: '未在系统中找到可用的 ffmpeg，请安装 ffmpeg 或设置 YUNA_FFMPEG_PATH 环境变量',
          };
        }
        const result = await extractVideoFrames({
          videoPath: body.videoPath,
          frameCount: Math.floor(frameCount),
          ffmpegPath: resolvedExe,
        });
        return {
          videoPath: body.videoPath,
          videoName: path.basename(body.videoPath),
          durationSec: result.durationSec,
          frames: result.frames,
        };
      } catch (err) {
        return {
          videoPath: body.videoPath,
          videoName: path.basename(body.videoPath),
          durationSec: 0,
          frames: [],
          error: err instanceof Error ? `${err.message} (code=${(err as NodeJS.ErrnoException).code ?? 'none'})` : String(err),
        };
      }
    },
    async visionChat(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        !body.modelId.trim() ||
        typeof body.prompt !== 'string' ||
        !body.prompt.trim() ||
        !Array.isArray(body.images)
      ) {
        throw unavailable();
      }
      if (body.images.length > 16) {
        throw unavailable();
      }
      let totalChars = 0;
      const imgs: VisionInputImage[] = [];
      for (const raw of body.images) {
        if (!isRecord(raw) || typeof raw.dataUrl !== 'string' || !raw.dataUrl.startsWith('data:image/')) {
          throw unavailable();
        }
        if (raw.dataUrl.length > 12_000_000) {
          return { ok: false, error: '单张图片过大（超过 9MB），请压缩图片后再试。' };
        }
        totalChars += raw.dataUrl.length;
        if (totalChars > 35_000_000) {
          return { ok: false, error: '本次图片总大小超过单次上限（约 25MB），请减少图片数量或压缩后再试。' };
        }
        imgs.push({ dataUrl: raw.dataUrl, label: typeof raw.label === 'string' ? raw.label.slice(0, 40) : undefined });
      }
      const history: Array<{ role: 'user' | 'assistant'; content: string }> = [];
      if (Array.isArray(body.history)) {
        for (const h of body.history.slice(-8)) {
          if (h && (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string' && h.text.trim()) {
            history.push({ role: h.role, content: h.text.slice(0, 4000) });
          }
        }
      }
      const maxTokens =
        typeof body.maxTokens === 'number' && body.maxTokens >= 32 && body.maxTokens <= 8192
          ? Math.floor(body.maxTokens)
          : 1024;
      try {
        const out = await runVisionPrompt(toVisionRuntimeService(service), {
          modelId: body.modelId,
          prompt: body.prompt,
          images: imgs,
          history,
          maxTokens,
        });
        return { ok: true, text: out.text, durationMs: out.durationMs };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : '视觉模型请求失败' };
      }
    },
    async visionGatewayStatus(context) {
      void context;
      return readVisionGatewayStatus();
    },
    async visionGatewayStart(context) {
      requireService(getService);
      const body = context?.requestBody?.body ?? {};
      const rawPort = isRecord(body) && typeof body.port === 'number' ? body.port : 0;
      if (!Number.isFinite(rawPort) || rawPort < 0 || rawPort > 65535 || !Number.isInteger(rawPort)) {
        throw unavailable();
      }
      try {
        if (activeVisionMcp) {
          if (rawPort === 0 || rawPort === activeVisionMcp.port) {
            return await readVisionGatewayStatus();
          }
          await activeVisionMcp.stop();
          activeVisionMcp = null;
        }
        const handle = await startVisionMcpHttpServer(makeVisionMcpHandlers(toVisionRuntimeService(requireService(getService))), rawPort);
        activeVisionMcp = handle;
      } catch (err) {
        throw new Error(`启动对外视觉 MCP 失败（端口可能已被占用）：${err instanceof Error ? err.message : String(err)}`);
      }
      return readVisionGatewayStatus();
    },
    async visionGatewayStop(context) {
      void context;
      if (activeVisionMcp) {
        await activeVisionMcp.stop();
        activeVisionMcp = null;
      }
      return readVisionGatewayStatus();
    },
    async visionSkillInstall(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      const action = isRecord(body) && (body.action === 'export' || body.action === 'install' || body.action === 'uninstall')
        ? body.action
        : null;
      if (!action) throw unavailable();
      const status = await readVisionGatewayStatus();
      const installUrl = action === 'install' ? (await ensureVisionMcpRunning(service)).url : status.url;
      const skillText = buildVisionSkillMarkdown(installUrl, status.stdioScriptPath, process.execPath);
      try {
        if (action === 'export') {
          const picked = await dialog.showOpenDialog({
            title: '选择导出 Skill 文件夹的目标位置',
            properties: ['openDirectory', 'createDirectory'],
          });
          if (picked.canceled || !picked.filePaths.length) {
            return { ok: true, action, canceled: true };
          }
          const targetDir = path.join(picked.filePaths[0], 'local-llm-vision');
          await fsPromises.mkdir(targetDir, { recursive: true });
          const filePath = path.join(targetDir, 'SKILL.md');
          await fsPromises.writeFile(filePath, skillText, 'utf8');
          return { ok: true, action, path: filePath, message: 'SKILL.md 已导出到该目录' };
        }
        if (action === 'uninstall') {
          const existing = await SkillService.getByFolderName('local-llm-vision');
          if (existing) await SkillService.uninstall(existing.id);
          return { ok: true, action, message: '已从本应用 Skills 库卸载' };
        }
        // install：先生成标准技能源目录，再走宿主官方目录安装接口注册
        const stageDir = path.join(path.dirname(service.getConfigFilePath()), 'vision-skill-package', 'local-llm-vision');
        await fsPromises.mkdir(stageDir, { recursive: true });
        await fsPromises.writeFile(path.join(stageDir, 'SKILL.md'), skillText, 'utf8');
        const existing = await SkillService.getByFolderName('local-llm-vision');
        if (existing) {
          await SkillService.uninstall(existing.id);
        }
        await SkillService.install({
          source: 'directory',
          identifier: stageDir,
          folderName: 'local-llm-vision',
          approveScripts: false,
        });
        // 同步把视觉 MCP 注册进本应用 MCP 服务列表（避免 Skill 提示调用工具但本应用没有该 MCP 工具）
        let mcpNote = '';
        try {
          if (!installUrl) throw new Error('视觉 MCP 地址为空');
          const listed = await getMcpList();
          const exist = (listed.servers ?? []).find((s) => s.name === VISION_MCP_SERVER_NAME && !s.isBuiltin);
          if (exist) {
            await updateMcpServer(exist.id, {
              transport: 'streamableHttp',
              baseUrl: installUrl,
              autoStart: true,
              isActive: true,
            });
          } else {
            await addMcpServer({
              name: VISION_MCP_SERVER_NAME,
              transport: 'streamableHttp',
              baseUrl: installUrl,
              autoStart: true,
              autoApproveTools: [],
              disabledTools: [],
              disabledAutoApproveTools: [],
              isTrusted: true,
              sortOrder: 0,
              isActive: true,
              shareWithOpenclaw: true,
              timeout: 60000,
              source: 'imported',
            });
          }
          void syncMcpServersToOpenClaw().catch(() => undefined);
          mcpNote = '，并已注册到本应用 MCP 服务';
        } catch {
          mcpNote = '（自动注册本应用 MCP 未完成，可手动复制面板 HTTP 配置）';
        }
        const installedPath = path.join(SKILLS_STORAGE_DIR, 'local-llm-vision', 'SKILL.md');
        return { ok: true, action, path: installedPath, message: `已安装到本应用 Skills 库${mcpNote}` };
      } catch (err) {
        return { ok: false, action, error: err instanceof Error ? err.message : String(err) };
      }
    },
    async downloadsList() {
      return { tasks: modelDownloads.list() };
    },
    async downloadsPause(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = modelDownloads.pause(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async downloadsResume(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = modelDownloads.resume(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async diagnoseLastFault() {
      const service = getService();
      const supervisor = service?.getSupervisor() as
        | { getLastFault?: () => { code: string; detail?: unknown } | null }
        | undefined;
      const fault = supervisor && typeof supervisor.getLastFault === 'function' ? supervisor.getLastFault() : null;
      return {
        hasFault: Boolean(fault),
        faultCode: fault?.code ?? null,
        diagnosis: fault ? diagnoseEngineFailure(fault) : null,
      };
    },
    async discoverResolve(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.input !== 'string' || !body.input.trim()) {
        throw unavailable();
      }
      const target = parseRepoTargetInput(body.input);
      if (!target) {
        throw unavailable();
      }
      const service = getService();
      const capabilities = service?.getSnapshot().capabilities ?? null;
      const modelsDir = service?.getModelsDirectory() ?? null;
      try {
        const rawFiles =
          target.source === 'modelscope'
            ? await getModelScopeGgufFiles({ id: target.repoId })
            : await getHuggingFaceGgufModelFiles({ id: target.repoId });
        return {
          resolved: true,
          source: target.source,
          repoId: target.repoId,
          files: rawFiles.map((file) => ({
            ...file,
            fit: evaluateDiscoverFileFit(file.sizeBytes, capabilities),
            downloaded: isDiscoverFileDownloaded(modelsDir, target.repoId, file.name),
          })),
        };
      } catch {
        return { resolved: false };
      }
    },
    async modelscopeSearch(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.query !== 'string' || !body.query.trim()) {
        throw unavailable();
      }
      const limit = typeof body.limit === 'number' && Number.isInteger(body.limit) ? body.limit : 20;
      if (limit < 1 || limit > 50) {
        throw unavailable();
      }
      try {
        return { models: await searchModelScopeGgufModels({ query: body.query, limit }) };
      } catch {
        throw unavailable();
      }
    },
    async modelscopeFiles(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') {
        throw unavailable();
      }
      try {
        const files = await getModelScopeGgufFiles({ id: body.id });
        const service = getService();
        const capabilities = service?.getSnapshot().capabilities ?? null;
        const modelsDir = service?.getModelsDirectory() ?? null;
        return {
          files: files.map((file) => ({
            ...file,
            fit: evaluateDiscoverFileFit(file.sizeBytes, capabilities),
            downloaded: isDiscoverFileDownloaded(modelsDir, body.id, file.name),
          })),
        };
      } catch {
        throw unavailable();
      }
    },
    async downloadDiscoverFile(context) {
      const service = requireService(getService);
      const modelsDir = service.getModelsDirectory();
      const body = context?.requestBody?.body;
      if (
        !modelsDir ||
        !isRecord(body) ||
        typeof body.repoId !== 'string' ||
        typeof body.fileName !== 'string' ||
        (body.source !== undefined && body.source !== 'modelscope')
      ) {
        throw unavailable();
      }
      if (
        body.sha256 !== undefined &&
        body.sha256 !== null &&
        (typeof body.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(body.sha256))
      ) {
        throw unavailable();
      }
      if (
        body.sizeBytes !== undefined &&
        body.sizeBytes !== null &&
        (typeof body.sizeBytes !== 'number' || !Number.isFinite(body.sizeBytes))
      ) {
        throw unavailable();
      }
      if (body.replace !== undefined && typeof body.replace !== 'boolean') {
        throw unavailable();
      }
      try {
        return modelDownloads.start({
          repoId: body.repoId,
          fileName: body.fileName,
          modelsDir,
          sha256: body.sha256 ?? null,
          sizeBytes: body.sizeBytes ?? null,
          replaceExisting: body.replace === true,
          ...(body.source === 'modelscope' ? { source: 'modelscope' as const } : {}),
        });
      } catch {
        throw unavailable();
      }
    },
    async networkProbe() {
      return probeNetworkSources();
    },
    async networkOrder(context) {
      const body = context?.requestBody?.body;
      if (body !== undefined && !isRecord(body)) {
        throw unavailable();
      }
      const order = body?.order;
      if (order !== undefined && order !== 'hf-first' && order !== 'mirror-first' && order !== 'auto') {
        throw unavailable();
      }
      if (order) {
        setHfManualOrder(order === 'auto' ? null : order);
      }
      return { order: getHfManualOrder() };
    },
    async cacheScan() {
      const service = requireService(getService);
      return scanModelCleanup(service.getModelsDirectory());
    },
    async cacheClean(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      const modelsDir = service.getModelsDirectory();
      if (
        !modelsDir ||
        !isRecord(body) ||
        !Array.isArray(body.paths) ||
        body.paths.some((item) => typeof item !== 'string')
      ) {
        throw unavailable();
      }
      return cleanModelLeftovers(modelsDir, body.paths as string[]);
    },
    async downloadDiscoverStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = modelDownloads.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async cancelDiscoverDownload(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = modelDownloads.cancel(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async checkModelUpdates() {
      const service = requireService(getService);
      const modelsDir = service.getModelsDirectory();
      if (!modelsDir) {
        throw unavailable();
      }
      try {
        return await checkLocalModelUpdates(modelsDir);
      } catch {
        throw unavailable();
      }
    },
    async benchmark(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.modelId !== 'string' || !body.modelId) {
        throw unavailable();
      }
      if (body.prompt !== undefined && typeof body.prompt !== 'string') {
        throw unavailable();
      }
      if (
        body.maxTokens !== undefined &&
        (typeof body.maxTokens !== 'number' ||
          !Number.isInteger(body.maxTokens) ||
          body.maxTokens < 1 ||
          body.maxTokens > 512)
      ) {
        throw unavailable();
      }
      if (
        body.runs !== undefined &&
        (typeof body.runs !== 'number' ||
          !Number.isInteger(body.runs) ||
          body.runs < 1 ||
          body.runs > 5)
      ) {
        throw unavailable();
      }
      const client = service.getSupervisor().getHttpClient();
      if (!client) {
        throw unavailable();
      }
      try {
        return await runLocalLlmBenchmark(client, {
          modelId: body.modelId,
          ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
          ...(typeof body.maxTokens === 'number' ? { maxTokens: body.maxTokens } : {}),
          ...(typeof body.runs === 'number' ? { runs: body.runs } : {}),
        });
      } catch {
        throw unavailable();
      }
    },
    async quantizeModel(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        typeof body.type !== 'string' ||
        !LOCAL_LLM_QUANTIZATION_TYPES.includes(body.type as LocalLlmQuantizationType)
      ) {
        throw unavailable();
      }
      if (body.allowRequantize !== undefined && typeof body.allowRequantize !== 'boolean') {
        throw unavailable();
      }
      if (body.imatrixPath !== undefined && typeof body.imatrixPath !== 'string') {
        throw unavailable();
      }
      if (
        body.threads !== undefined &&
        (typeof body.threads !== 'number' ||
          !Number.isInteger(body.threads) ||
          body.threads < 1 ||
          body.threads > 128)
      ) {
        throw unavailable();
      }
      const sourcePath = service.getModelSourcePath(body.modelId);
      const toolPath = service.getLlamaToolPath('llama-quantize');
      if (!sourcePath || !toolPath) {
        throw unavailable();
      }
      try {
        return quantizeManager.start({
          modelId: body.modelId,
          type: body.type as LocalLlmQuantizationType,
          sourcePath,
          toolPath,
          ...(body.allowRequantize === true ? { allowRequantize: true } : {}),
          ...(typeof body.imatrixPath === 'string' && body.imatrixPath.trim()
            ? { imatrixPath: body.imatrixPath.trim() }
            : {}),
          ...(typeof body.threads === 'number' ? { threads: body.threads } : {}),
        });
      } catch {
        throw unavailable();
      }
    },
    async quantizeStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = quantizeManager.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async cancelQuantize(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = quantizeManager.cancel(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async generateImatrix(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        typeof body.textPath !== 'string' ||
        !body.textPath.trim()
      ) {
        throw unavailable();
      }
      if (
        body.threads !== undefined &&
        (typeof body.threads !== 'number' ||
          !Number.isInteger(body.threads) ||
          body.threads < 1 ||
          body.threads > 128)
      ) {
        throw unavailable();
      }
      if (
        body.chunks !== undefined &&
        (typeof body.chunks !== 'number' ||
          !Number.isInteger(body.chunks) ||
          body.chunks < 1 ||
          body.chunks > 10000)
      ) {
        throw unavailable();
      }
      const sourcePath = service.getModelSourcePath(body.modelId);
      const toolPath = service.getLlamaToolPath('llama-imatrix');
      if (!sourcePath || !toolPath) {
        throw unavailable();
      }
      try {
        return imatrixManager.start({
          modelId: body.modelId,
          sourcePath,
          textPath: body.textPath.trim(),
          toolPath,
          ...(typeof body.threads === 'number' ? { threads: body.threads } : {}),
          ...(typeof body.chunks === 'number' ? { chunks: body.chunks } : {}),
        });
      } catch {
        throw unavailable();
      }
    },
    async imatrixStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = imatrixManager.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async cancelImatrix(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = imatrixManager.cancel(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async convertHfToGguf(context) {
      const service = requireService(getService);
      const modelsDir = service.getModelsDirectory();
      const body = context?.requestBody?.body;
      if (
        !modelsDir ||
        !isRecord(body) ||
        typeof body.inputDir !== 'string' ||
        !body.inputDir.trim() ||
        (body.scriptPath !== undefined && typeof body.scriptPath !== 'string')
      ) {
        throw unavailable();
      }
      const outTypes = ['f16', 'bf16', 'f32', 'q8_0'];
      if (body.outType !== undefined && (typeof body.outType !== 'string' || !outTypes.includes(body.outType))) {
        throw unavailable();
      }
      const scriptPath =
        typeof body.scriptPath === 'string' && body.scriptPath.trim()
          ? body.scriptPath.trim()
          : service.getLlamaToolPath('convert_hf_to_gguf.py');
      if (!scriptPath) {
        throw unavailable();
      }
      try {
        return hfConvertManager.start({
          inputDir: body.inputDir.trim(),
          scriptPath,
          modelsDir,
          outType: (body.outType ?? 'f16') as 'f16' | 'bf16' | 'f32' | 'q8_0',
        });
      } catch {
        throw unavailable();
      }
    },
    async convertHfStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = hfConvertManager.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async cancelHfConvert(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = hfConvertManager.cancel(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async getLlamaBuild() {
      const service = requireService(getService);
      return { directory: service.getLlamaBuildDirectory(), restartRequired: false };
    },
    async setLlamaBuild(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        (body.directory !== null && typeof body.directory !== 'string')
      ) {
        throw unavailable();
      }
      try {
        const result = await service.setLlamaBuildDirectory(body.directory);
        return { directory: result.directory, restartRequired: result.restartRequired };
      } catch {
        throw unavailable();
      }
    },
    async getModelBuild(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.modelId !== 'string' || !body.modelId) {
        throw unavailable();
      }
      return {
        modelId: body.modelId,
        directory: service.getModelBuildDirectory(body.modelId),
      };
    },
    async setModelBuild(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        !body.modelId ||
        (body.directory !== null && typeof body.directory !== 'string')
      ) {
        throw unavailable();
      }
      try {
        return await service.setModelBuildDirectory(body.modelId, body.directory);
      } catch {
        throw unavailable();
      }
    },
    async gpuSweep(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        !Array.isArray(body.candidates) ||
        body.candidates.length < 1 ||
        body.candidates.length > 8 ||
        body.candidates.some(
          (item) =>
            typeof item !== 'number' ||
            !Number.isInteger(item) ||
            item < 0 ||
            item > 200,
        )
      ) {
        throw unavailable();
      }
      if (
        body.prompt !== undefined &&
        typeof body.prompt !== 'string'
      ) {
        throw unavailable();
      }
      const kvCacheTypes: LocalLlmKvCacheType[] = [];
      if (body.kvCacheTypes !== undefined) {
        if (
          !Array.isArray(body.kvCacheTypes) ||
          body.kvCacheTypes.some(
            (item) =>
              typeof item !== 'string' ||
              !LOCAL_LLM_KV_CACHE_TYPES.includes(item as LocalLlmKvCacheType),
          )
        ) {
          throw unavailable();
        }
        kvCacheTypes.push(...(body.kvCacheTypes as LocalLlmKvCacheType[]));
      }
      const candidateCount = new Set(body.candidates as number[]).size;
      const batchSizes: number[] = [];
      if (body.batchSizes !== undefined) {
        if (
          !Array.isArray(body.batchSizes) ||
          body.batchSizes.length === 0 ||
          body.batchSizes.some(
            (item) =>
              typeof item !== 'number' ||
              !Number.isInteger(item) ||
              item < 1 ||
              item > 65536,
          )
        ) {
          throw unavailable();
        }
        batchSizes.push(...(body.batchSizes as number[]));
      }
      const cpuMoeModes: LocalLlmCpuMoeMode[] = [];
      if (body.cpuMoeModes !== undefined) {
        if (
          !Array.isArray(body.cpuMoeModes) ||
          body.cpuMoeModes.length === 0 ||
          body.cpuMoeModes.some(
            (item) =>
              typeof item !== 'string' ||
              !LOCAL_LLM_CPU_MOE_MODES.includes(item as LocalLlmCpuMoeMode),
          )
        ) {
          throw unavailable();
        }
        cpuMoeModes.push(...(body.cpuMoeModes as LocalLlmCpuMoeMode[]));
      }
      if (
        candidateCount *
          Math.max(1, kvCacheTypes.length) *
          Math.max(1, new Set(batchSizes).size) *
          Math.max(1, new Set(cpuMoeModes).size) >
        8
      ) {
        throw unavailable();
      }
      if (
        body.maxTokens !== undefined &&
        (typeof body.maxTokens !== 'number' ||
          !Number.isInteger(body.maxTokens) ||
          body.maxTokens < 1 ||
          body.maxTokens > 512)
      ) {
        throw unavailable();
      }
      const validated = validateLocalLlmLoadRequest({
        modelId: body.modelId,
        preset: body.preset,
      });
      if (!validated.ok) {
        throw unavailable();
      }
      gpuSweepManager ??= new LocalLlmGpuSweepManager(service);
      return gpuSweepManager.start({
        modelId: body.modelId,
        preset: validated.value.preset,
        candidates: [...new Set(body.candidates as number[])],
        ...(kvCacheTypes.length > 0 ? { kvCacheTypes: [...new Set(kvCacheTypes)] } : {}),
        ...(batchSizes.length > 0 ? { batchSizes: [...new Set(batchSizes)] } : {}),
        ...(cpuMoeModes.length > 0 ? { cpuMoeModes: [...new Set(cpuMoeModes)] } : {}),
        ...(typeof body.prompt === 'string' ? { prompt: body.prompt } : {}),
        ...(typeof body.maxTokens === 'number' ? { maxTokens: body.maxTokens } : {}),
      });
    },
    async gpuSweepStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string' || !gpuSweepManager) {
        throw unavailable();
      }
      const status = gpuSweepManager.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async convertLoraToGguf(context) {
      const service = requireService(getService);
      const modelsDir = service.getModelsDirectory();
      const body = context?.requestBody?.body;
      if (
        !modelsDir ||
        !isRecord(body) ||
        typeof body.peftDir !== 'string' ||
        !body.peftDir.trim() ||
        typeof body.baseDir !== 'string' ||
        !body.baseDir.trim() ||
        (body.scriptPath !== undefined && typeof body.scriptPath !== 'string')
      ) {
        throw unavailable();
      }
      const outTypes = ['f16', 'bf16', 'f32', 'q8_0'];
      if (body.outType !== undefined && (typeof body.outType !== 'string' || !outTypes.includes(body.outType))) {
        throw unavailable();
      }
      const scriptPath =
        typeof body.scriptPath === 'string' && body.scriptPath.trim()
          ? body.scriptPath.trim()
          : service.getLlamaToolPath('convert_lora_to_gguf.py');
      if (!scriptPath) {
        throw unavailable();
      }
      try {
        return loraConvertManager.start({
          peftDir: body.peftDir.trim(),
          baseDir: body.baseDir.trim(),
          scriptPath,
          modelsDir,
          outType: (body.outType ?? 'f16') as 'f16' | 'bf16' | 'f32' | 'q8_0',
        });
      } catch {
        throw unavailable();
      }
    },
    async convertLoraStatus(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = loraConvertManager.get(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async cancelLoraConvert(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string') {
        throw unavailable();
      }
      const status = loraConvertManager.cancel(body.taskId);
      if (!status) {
        throw unavailable();
      }
      return status;
    },
    async getModeDefaults() {
      const service = requireService(getService);
      return service.getModeDefaults();
    },
    async setModeDefaults(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.modelId !== 'string' ||
        !body.modelId ||
        typeof body.mode !== 'string' ||
        !isLocalLlmAppMode(body.mode)
      ) {
        throw unavailable();
      }
      let defaults: LocalLlmModeDefaults | null;
      if (body.defaults === null) {
        defaults = null;
      } else if (
        isRecord(body.defaults) &&
        (body.defaults.load === null || isRecord(body.defaults.load)) &&
        (body.defaults.sampling === null || isRecord(body.defaults.sampling)) &&
        typeof body.defaults.systemPrompt === 'string'
      ) {
        defaults = body.defaults as unknown as LocalLlmModeDefaults;
      } else {
        throw unavailable();
      }
      return service.setModeDefaults(body.modelId, body.mode as LocalLlmAppMode, defaults);
    },
    async adventureList() {
      const service = requireService(getService);
      return getAdventure(service).store.list();
    },
    async adventureGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getAdventure(service).store.get(body.id);
      } catch {
        throw unavailable();
      }
    },
    async adventureCreate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.setup)) throw unavailable();
      try {
        return await getAdventure(service).store.create(body.setup as Partial<AdventureSetup>);
      } catch {
        throw unavailable();
      }
    },
    async adventureUpdateSetup(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        !isRecord(body.patch)
      ) {
        throw unavailable();
      }
      try {
        return await getAdventure(service).store.updateSetup(
          body.id,
          body.patch as Partial<AdventureSetup>,
        );
      } catch {
        throw unavailable();
      }
    },
    async adventureSetCurrent(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.nodeId !== 'string') {
        throw unavailable();
      }
      try {
        return await getAdventure(service).store.setCurrent(body.id, body.nodeId);
      } catch {
        throw unavailable();
      }
    },
    async adventureEdit(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.adventureId !== 'string' ||
        typeof body.nodeId !== 'string' ||
        typeof body.rev !== 'number'
      ) {
        throw unavailable();
      }
      try {
        return await getAdventure(service).store.edit(body as unknown as AdventureEdit);
      } catch {
        throw unavailable();
      }
    },
    async adventureDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      const adventure = getAdventure(service);
      if (adventure.runs.hasRunning(body.id)) throw unavailable();
      try {
        await adventure.store.delete(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async adventureDeleteBranch(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.nodeId !== 'string' ||
        typeof body.rev !== 'number'
      ) {
        throw unavailable();
      }
      const adventure = getAdventure(service);
      try {
        return await adventure.store.deleteBranch(body.id, body.nodeId, body.rev, (removed) =>
          adventure.runs.branchInUse(body.id as string, removed),
        );
      } catch {
        throw unavailable();
      }
    },
    async adventurePlay(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.adventureId !== 'string') throw unavailable();
      try {
        return await getAdventure(service).runs.play(body as unknown as PlayRequest);
      } catch {
        throw unavailable();
      }
    },
    async adventureRetry(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.adventureId !== 'string' ||
        typeof body.nodeId !== 'string' ||
        (body.what !== 'passage' && body.what !== 'choices')
      ) {
        throw unavailable();
      }
      try {
        return await getAdventure(service).runs.retry(body as unknown as RetryRequest);
      } catch {
        throw unavailable();
      }
    },
    async adventureJobs(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.adventureId !== 'string') throw unavailable();
      try {
        return getAdventure(service).runs.list(body.adventureId);
      } catch {
        throw unavailable();
      }
    },
    async adventureAbort(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      getAdventure(service).runs.abort(body.jobId);
      return { ok: true as const };
    },
    async adventureDismiss(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      getAdventure(service).runs.dismiss(body.jobId);
      return { ok: true as const };
    },
    async adventureStarters() {
      return ADVENTURE_STARTERS;
    },
    async adventureModels(context) {
      const service = requireService(getService);
      const snapshot = service.getSnapshot();
      const ready = new Set(
        snapshot.instances
          .filter(
            (item) => item.state === 'ready' || item.state === 'busy' || item.state === 'idle',
          )
          .map((item) => item.modelId),
      );
      const localItems = snapshot.models.map((model) => ({
        id: model.id,
        name: model.displayName,
        loaded: ready.has(model.id),
      }));
      const body = context?.requestBody?.body;
      if (isRecord(body) && body.includeRemote === true) {
        const remoteItems = await discoverRemoteModels(service, { autoConnect: true });
        for (const item of remoteItems) {
          localItems.push({ id: item.id, name: item.label, loaded: true });
        }
      }
      return localItems;
    },
    async adventureExport(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        const adv = await getAdventure(service).store.get(body.id);
        const nodeId = typeof body.nodeId === 'string' ? body.nodeId : null;
        return {
          markdown: exportMarkdown(adv, nodeId),
          fileName: exportFileName(adv.setup.title),
        };
      } catch {
        throw unavailable();
      }
    },
    async buildUpdateCheck() {
      const service = requireService(getService);
      try {
        return await getBuildUpdater(service).checkNow();
      } catch {
        throw unavailable();
      }
    },
    async buildUpdateStatus() {
      const service = requireService(getService);
      return getBuildUpdater(service).status();
    },
    async buildUpdateStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.build !== 'number') throw unavailable();
      try {
        return await getBuildUpdater(service).start(body.build);
      } catch {
        throw unavailable();
      }
    },
    async buildUpdateCancel() {
      const service = requireService(getService);
      getBuildUpdater(service).cancel();
      return { ok: true as const };
    },
    async buildUpdateSwitch(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.dir !== 'string') throw unavailable();
      return getBuildUpdater(service).switchTo(body.dir);
    },
    async buildUpdateCleanupList() {
      const service = requireService(getService);
      return getBuildUpdater(service).cleanupList();
    },
    async buildUpdateCleanup(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        !Array.isArray(body.dirs) ||
        body.dirs.some((item) => typeof item !== 'string')
      ) {
        throw unavailable();
      }
      return getBuildUpdater(service).cleanup(body.dirs as string[]);
    },
    async writingList() {
      const service = requireService(getService);
      try {
        return await getWriting(service).store.list();
      } catch {
        throw unavailable();
      }
    },
    async writingGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.get(body.id);
      } catch {
        throw unavailable();
      }
    },
    async writingCreate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.title !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.create(body.title);
      } catch {
        throw unavailable();
      }
    },
    async writingUpdate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.patch)) {
        throw unavailable();
      }
      const patch: { title?: string; modelId?: string | null } = {};
      if (typeof body.patch.title === 'string') patch.title = body.patch.title;
      if (body.patch.modelId === null || typeof body.patch.modelId === 'string') {
        patch.modelId = body.patch.modelId;
      }
      try {
        return await getWriting(service).store.updateProject(body.id, patch);
      } catch {
        throw unavailable();
      }
    },
    async writingSaveOutline(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.outline)) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.saveOutline(
          body.id,
          body.outline as unknown as WritingOutline,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingSaveScene(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.projectId !== 'string' ||
        typeof body.sceneId !== 'string' ||
        typeof body.text !== 'string'
      ) {
        throw unavailable();
      }
      const baseHash = typeof body.baseHash === 'string' && body.baseHash ? body.baseHash : undefined;
      try {
        const saved = await getWriting(service).store.saveSceneTextChecked(
          body.projectId,
          body.sceneId,
          body.text,
          baseHash,
        );
        return { ok: saved === 'saved', saved: saved === 'saved' };
      } catch {
        throw unavailable();
      }
    },
    async writingDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        await getWriting(service).store.delete(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async writingStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.projectId !== 'string' ||
        typeof body.sceneId !== 'string' ||
        !WRITING_JOB_KINDS.includes(body.kind as WritingJobKind)
      ) {
        throw unavailable();
      }
      try {
        let webContext: string | undefined;
        if (body.webSearch === true) {
          const st = await getWriting(service).store.get(body.projectId);
          const sceneTitles = st.outline.chapters
            .flatMap((c) => c.scenes.map((s) => s.title))
            .slice(0, 5)
            .join(' ');
          const wc = await buildWebContext(
            path.dirname(service.getConfigFilePath()),
            `${st.project.title} ${sceneTitles}`.trim(),
          );
          webContext = wc.context ?? undefined;
        }
        return await getWriting(service).runs.start({
          projectId: body.projectId,
          sceneId: body.sceneId,
          kind: body.kind,
          ...(webContext ? { webContext } : {}),
        });
      } catch {
        throw unavailable();
      }
    },
    async writingJobs(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.projectId !== 'string') throw unavailable();
      return getWriting(service).runs.list(body.projectId);
    },
    async writingAbort(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      getWriting(service).runs.abort(body.jobId);
      return { ok: true as const };
    },
    async writingDismiss(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      getWriting(service).runs.dismiss(body.jobId);
      return { ok: true as const };
    },
    async writingBibleList(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.listBible(body.id);
      } catch {
        throw unavailable();
      }
    },
    async writingBibleCreate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.name !== 'string') {
        throw unavailable();
      }
      const kinds = ['character', 'place', 'lore', 'other'];
      const kind =
        typeof body.kind === 'string' && kinds.includes(body.kind) ? body.kind : 'other';
      try {
        return await getWriting(service).store.createBibleEntry(
          body.id,
          body.name,
          kind as WritingBibleKind,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingBibleSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.entry)) {
        throw unavailable();
      }
      const entry = body.entry;
      if (
        typeof entry.id !== 'string' ||
        typeof entry.name !== 'string' ||
        typeof entry.kind !== 'string' ||
        !Array.isArray(entry.aliases) ||
        !Array.isArray(entry.triggers) ||
        typeof entry.priority !== 'number' ||
        typeof entry.always !== 'boolean' ||
        typeof entry.body !== 'string'
      ) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.saveBibleEntry(
          body.id,
          entry as unknown as Omit<WritingBibleEntry, 'problems'>,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingBibleDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.entryId !== 'string'
      ) {
        throw unavailable();
      }
      try {
        await getWriting(service).store.deleteBibleEntry(body.id, body.entryId);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async writingStateList(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.readState(body.id);
      } catch {
        throw unavailable();
      }
    },
    async writingStateAdd(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.fact)) {
        throw unavailable();
      }
      const fact = body.fact;
      if (
        typeof fact.entity !== 'string' ||
        typeof fact.kind !== 'string' ||
        typeof fact.value !== 'string' ||
        typeof fact.from !== 'string' ||
        (fact.about !== null && typeof fact.about !== 'string') ||
        (fact.until !== null && typeof fact.until !== 'string')
      ) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.addStateFact(
          body.id,
          fact as unknown as Omit<WritingStateFact, 'id'>,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingStateEnd(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.factId !== 'string' ||
        typeof body.until !== 'string'
      ) {
        throw unavailable();
      }
      try {
        await getWriting(service).store.endStateFact(body.id, body.factId, body.until);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async writingStateDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.factId !== 'string'
      ) {
        throw unavailable();
      }
      try {
        await getWriting(service).store.deleteStateFact(body.id, body.factId);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async writingStateUpdateSuggest(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.sceneId !== 'string') {
        throw unavailable();
      }
      try {
        const state = await getWriting(service).store.get(body.id);
        return await runWritingStateUpdate(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          state,
          body.sceneId,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingCheck(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.sceneId !== 'string'
      ) {
        throw unavailable();
      }
      try {
        const writing = getWriting(service);
        const state = await writing.store.get(body.id);
        const findings = await runWritingCheck(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          state,
          body.sceneId,
        );
        const result: WritingCheckResult = {
          sceneId: body.sceneId,
          findings,
          checkedAt: Date.now(),
          textHash: checkTextHash(state.texts[body.sceneId] ?? ''),
        };
        await writing.store.saveCheckResult(body.id, result);
        return result;
      } catch {
        throw unavailable();
      }
    },
    async writingChecks(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.readChecks(body.id);
      } catch {
        throw unavailable();
      }
    },
    async writingCheckDismiss(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.sceneId !== 'string' ||
        typeof body.index !== 'number'
      ) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.dismissCheckFinding(
          body.id,
          body.sceneId,
          body.index,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingHistoryList(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.sceneId !== 'string') {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.listSceneHistory(body.id, body.sceneId);
      } catch {
        throw unavailable();
      }
    },
    async writingHistoryRead(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.snapshot !== 'string') {
        throw unavailable();
      }
      try {
        const text = await getWriting(service).store.readSceneHistory(body.id, body.snapshot);
        return { text };
      } catch {
        throw unavailable();
      }
    },
    async writingHistoryRestore(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.sceneId !== 'string' ||
        typeof body.snapshot !== 'string'
      ) {
        throw unavailable();
      }
      try {
        const text = await getWriting(service).store.restoreSceneHistory(
          body.id,
          body.sceneId,
          body.snapshot,
        );
        return { text };
      } catch {
        throw unavailable();
      }
    },
    async writingGuidedGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.readGuided(body.id);
      } catch {
        throw unavailable();
      }
    },
    async writingGuidedSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.guided)) {
        throw unavailable();
      }
      const guided = body.guided;
      if (
        typeof guided.step !== 'string' ||
        !['settings', 'chapters', 'scenes', 'write', 'done'].includes(guided.step) ||
        !isRecord(guided.settings)
      ) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.saveGuided(
          body.id,
          guided as unknown as WritingGuidedState,
        );
      } catch {
        throw unavailable();
      }
    },
    async writingGuidedPlanChapters(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        const writing = getWriting(service);
        const state = await writing.store.get(body.id);
        const result = await runModeChat(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          {
            mode: 'writing',
            systemPrompt: writingSystemMessage(state.project),
            modelId: state.guided.settings.planModelId ?? state.project.modelId,
            messages: [{ role: 'user', content: guidedChaptersPrompt(state) }],
          },
        );
        return parseChapterProposals(result.text);
      } catch {
        throw unavailable();
      }
    },
    async writingGuidedPlanActs(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        const writing = getWriting(service);
        const state = await writing.store.get(body.id);
        const result = await runModeChat(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          {
            mode: 'writing',
            systemPrompt: writingSystemMessage(state.project),
            modelId: state.guided.settings.planModelId ?? state.project.modelId,
            messages: [{ role: 'user', content: guidedActsPrompt(state) }],
          },
        );
        return parseActProposals(result.text);
      } catch {
        throw unavailable();
      }
    },
    async writingGuidedPlanScenes(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.chapterId !== 'string'
      ) {
        throw unavailable();
      }
      try {
        const writing = getWriting(service);
        const state = await writing.store.get(body.id);
        const prompt = guidedScenesPrompt(state, body.chapterId);
        if (!prompt) throw unavailable();
        const result = await runModeChat(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          {
            mode: 'writing',
            systemPrompt: writingSystemMessage(state.project),
            modelId: state.guided.settings.planModelId ?? state.project.modelId,
            messages: [{ role: 'user', content: prompt }],
          },
        );
        return parseSceneProposals(result.text);
      } catch {
        throw unavailable();
      }
    },
    async writingTrashList() {
      const service = requireService(getService);
      try {
        return await getWriting(service).store.listTrash();
      } catch {
        throw unavailable();
      }
    },
    async writingTrashRestore(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.trashId !== 'string') throw unavailable();
      try {
        return await getWriting(service).store.restoreTrash(body.trashId);
      } catch {
        throw unavailable();
      }
    },
    async writingTrashPurge(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.trashId !== 'string') throw unavailable();
      try {
        await getWriting(service).store.purgeTrash(body.trashId);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async writingStyleSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.text !== 'string') {
        throw unavailable();
      }
      try {
        const text = await getWriting(service).store.saveStyle(body.id, body.text);
        return { text };
      } catch {
        throw unavailable();
      }
    },
    async writingInterview(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.entryId !== 'string' ||
        !Array.isArray(body.messages)
      ) {
        throw unavailable();
      }
      try {
        const state = await getWriting(service).store.get(body.id);
        const system = writingInterviewSystem(state, body.entryId);
        if (!system) throw unavailable();
        const messages: { role: 'user' | 'assistant'; content: string }[] = [];
        for (const item of body.messages) {
          if (typeof item !== 'object' || item === null) continue;
          const message = item as { role?: unknown; content?: unknown };
          if (
            (message.role === 'user' || message.role === 'assistant') &&
            typeof message.content === 'string'
          ) {
            messages.push({ role: message.role, content: message.content });
          }
        }
        const result = await runModeChat(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          {
            mode: 'writing',
            systemPrompt: system,
            modelId: state.project.modelId,
            messages,
          },
        );
        return { text: result.text };
      } catch {
        throw unavailable();
      }
    },
    async writingExport(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        (body.format !== 'markdown' && body.format !== 'text')
      ) {
        throw unavailable();
      }
      try {
        return await getWriting(service).store.exportBook(body.id, body.format);
      } catch {
        throw unavailable();
      }
    },
    async datasetList() {
      const service = requireService(getService);
      try {
        return await getDataset(service).list();
      } catch {
        throw unavailable();
      }
    },
    async datasetGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getDataset(service).get(body.id);
      } catch {
        throw unavailable();
      }
    },
    async datasetCreate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.title !== 'string' ||
        !isRecord(body.config) ||
        !Array.isArray(body.inputs)
      ) {
        throw unavailable();
      }
      try {
        return await getDataset(service).create(body as unknown as DatasetCreate);
      } catch {
        throw unavailable();
      }
    },
    async datasetStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getDataset(service).start(body.id);
      } catch {
        throw unavailable();
      }
    },
    async datasetStop(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        getDataset(service).stop(body.id, body.now === true);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async datasetMark(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'string' ||
        typeof body.itemId !== 'string' ||
        !isRecord(body.patch)
      ) {
        throw unavailable();
      }
      const patch: { verdict?: DatasetVerdict; edited?: string | null } = {};
      if (
        body.patch.verdict === null ||
        body.patch.verdict === 'keep' ||
        body.patch.verdict === 'reject'
      ) {
        patch.verdict = body.patch.verdict;
      }
      if (body.patch.edited === null || typeof body.patch.edited === 'string') {
        patch.edited = body.patch.edited;
      }
      try {
        return await getDataset(service).mark(body.id, body.itemId, patch);
      } catch {
        throw unavailable();
      }
    },
    async datasetRetry(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !Array.isArray(body.itemIds)) {
        throw unavailable();
      }
      const itemIds = body.itemIds.filter((item): item is string => typeof item === 'string');
      try {
        return await getDataset(service).retry(body.id, itemIds);
      } catch {
        throw unavailable();
      }
    },
    async datasetDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        await getDataset(service).remove(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async datasetExport(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getDataset(service).exportRun(body.id, { undecided: body.undecided === true });
      } catch {
        throw unavailable();
      }
    },
    async webSettingsGet() {
      const service = requireService(getService);
      try {
        return await readWebSettings(path.dirname(service.getConfigFilePath()));
      } catch {
        throw unavailable();
      }
    },
    async webSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      try {
        return await writeWebSettings(
          path.dirname(service.getConfigFilePath()),
          body.settings as unknown as WebToolSettings,
        );
      } catch {
        throw unavailable();
      }
    },
    async promptsList() {
      const service = requireService(getService);
      try {
        return await getPrompts(service).all();
      } catch {
        throw unavailable();
      }
    },
    async promptsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.prompt)) throw unavailable();
      try {
        return await getPrompts(service).save(body.prompt);
      } catch {
        throw unavailable();
      }
    },
    async promptsDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getPrompts(service).remove(body.id);
      } catch {
        throw unavailable();
      }
    },
    async promptsUsed(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        await getPrompts(service).used(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async promptsImport(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.text !== 'string') throw unavailable();
      try {
        return await getPrompts(service).importText(body.text);
      } catch {
        throw unavailable();
      }
    },
    async promptsExport() {
      const service = requireService(getService);
      try {
        return await getPrompts(service).exportJson();
      } catch {
        throw unavailable();
      }
    },
    async judgeStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.job)) throw unavailable();
      try {
        const jobId = getJudge(service).start(body.job as unknown as JudgeJob);
        return { jobId };
      } catch {
        throw unavailable();
      }
    },
    async judgeStop(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      try {
        getJudge(service).stop(body.jobId);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async judgeActive() {
      const service = requireService(getService);
      return getJudge(service).active();
    },
    async judgeVerdicts(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.jobId !== 'string') throw unavailable();
      return getJudge(service).getVerdicts(body.jobId);
    },
    async wbenchList() {
      const service = requireService(getService);
      try {
        return await getWbench(service).list();
      } catch {
        throw unavailable();
      }
    },
    async wbenchGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWbench(service).get(body.id);
      } catch {
        throw unavailable();
      }
    },
    async wbenchSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.run)) throw unavailable();
      try {
        return await getWbench(service).save(body.run as unknown as WritingBenchRun);
      } catch {
        throw unavailable();
      }
    },
    async wbenchDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        await getWbench(service).remove(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async wbenchPrompts() {
      const service = requireService(getService);
      return getWbench(service).prompts();
    },
    async wbenchSavePrompts(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !Array.isArray(body.prompts)) throw unavailable();
      try {
        return await getWbench(service).savePrompts(body.prompts as BenchPrompt[]);
      } catch {
        throw unavailable();
      }
    },
    async wbenchStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getWbench(service).start(body.id);
      } catch {
        throw unavailable();
      }
    },
    async wbenchStop(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        getWbench(service).stop(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async apiServerStatus() {
      const service = requireService(getService);
      await maybeAutoStartApi(service);
      return getApiServer(service).status();
    },
    async apiServerLogs() {
      const service = requireService(getService);
      await maybeAutoStartApi(service);
      return getApiServer(service).getLogs();
    },
    async apiServerSettingsGet() {
      const service = requireService(getService);
      return readApiServerSettings(path.dirname(service.getConfigFilePath()));
    },
    async apiServerSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      try {
        const saved = await writeApiServerSettings(
          path.dirname(service.getConfigFilePath()),
          body.settings as unknown as ApiServerSettings,
        );
        // 改了自动启动设置后允许再触发一次
        if (saved.autoStart) apiAutoStarted = false;
        return saved;
      } catch {
        throw unavailable();
      }
    },
    async apiServerStart() {
      const service = requireService(getService);
      try {
        const settings = await readApiServerSettings(path.dirname(service.getConfigFilePath()));
        return await getApiServer(service).start(settings);
      } catch {
        throw unavailable();
      }
    },
    async apiServerStop() {
      const service = requireService(getService);
      try {
        await getApiServer(service).stop();
        return getApiServer(service).status();
      } catch {
        throw unavailable();
      }
    },
    async cloudState() {
      const service = requireService(getService);
      return getOpenRouter(service).getState();
    },
    async cloudSetKey(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.key !== 'string') throw unavailable();
      try {
        return await getOpenRouter(service).setKey(body.key);
      } catch {
        throw unavailable();
      }
    },
    async cloudCheckKey() {
      const service = requireService(getService);
      try {
        return await getOpenRouter(service).checkKey();
      } catch {
        throw unavailable();
      }
    },
    async cloudCatalog(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      try {
        return await getOpenRouter(service).catalog(isRecord(body) && body.refresh === true);
      } catch {
        throw unavailable();
      }
    },
    async cloudAddModel(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.slug !== 'string') throw unavailable();
      try {
        return await getOpenRouter(service).addModel(body.slug);
      } catch {
        throw unavailable();
      }
    },
    async cloudUpdateModel(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.slug !== 'string' || !isRecord(body.patch)) {
        throw unavailable();
      }
      try {
        return await getOpenRouter(service).updateModel(
          body.slug,
          body.patch as unknown as CloudModelPatch,
        );
      } catch {
        throw unavailable();
      }
    },
    async cloudRemoveModel(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.slug !== 'string') throw unavailable();
      try {
        return await getOpenRouter(service).removeModel(body.slug);
      } catch {
        throw unavailable();
      }
    },
    async cloudSetOptions(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.patch)) throw unavailable();
      try {
        return await getOpenRouter(service).setOptions(body.patch as unknown as Partial<CloudOptions>);
      } catch {
        throw unavailable();
      }
    },
    async cloudChat(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.request)) throw unavailable();
      try {
        return await getOpenRouter(service).chat(body.request);
      } catch {
        throw unavailable();
      }
    },
    async voiceStatus() {
      const service = requireService(getService);
      await loadVoiceSettings(service);
      return getVoice(service).status();
    },
    async voiceTranscribe(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.wavBase64 !== 'string') throw unavailable();
      await loadVoiceSettings(service);
      const wav = new Uint8Array(Buffer.from(body.wavBase64, 'base64'));
      return getVoice(service).transcribe(wav);
    },
    async voiceSpeak(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || typeof body.text !== 'string') {
        throw unavailable();
      }
      await loadVoiceSettings(service);
      voiceAudioSink = [];
      try {
        const result = await getVoice(service).speak(body.id, body.text);
        if (!result.ok) return { ok: false as const, error: result.error };
        const parts = (voiceAudioSink ?? []).map((part) => ({
          part: part.part,
          wavBase64: Buffer.from(part.wav).toString('base64'),
          last: part.last,
        }));
        return { ok: true as const, parts };
      } finally {
        voiceAudioSink = null;
      }
    },
    async voiceStopSpeaking() {
      const service = requireService(getService);
      getVoice(service).stopSpeaking();
      return { ok: true as const };
    },
    async voiceGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.what)) throw unavailable();
      await loadVoiceSettings(service);
      try {
        return await getVoice(service).get(body.what as unknown as VoiceGet);
      } catch {
        throw unavailable();
      }
    },
    async voiceCancelGet() {
      const service = requireService(getService);
      getVoice(service).cancelGet();
      return { ok: true as const };
    },
    async voiceSettingsGet() {
      const service = requireService(getService);
      return loadVoiceSettings(service);
    },
    async voiceSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      try {
        const saved = await writeVoiceSettings(
          path.join(path.dirname(service.getConfigFilePath()), 'voice'),
          body.settings as unknown as VoiceSettings,
        );
        voiceSettingsCache = saved;
        return saved;
      } catch {
        throw unavailable();
      }
    },
    async ragList() {
      const service = requireService(getService);
      const rag = getRag(service);
      await rag.init();
      return rag.list();
    },
    async ragAdd(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.path !== 'string') throw unavailable();
      await loadRagSettings(service);
      const rag = getRag(service);
      await rag.init();
      return rag.add(body.path);
    },
    async ragRemove(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      await loadRagSettings(service);
      const rag = getRag(service);
      await rag.init();
      await rag.remove(body.id);
      return { ok: true as const };
    },
    async ragReindex(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      await loadRagSettings(service);
      const rag = getRag(service);
      await rag.init();
      rag.reindex(body.id, body.full === true);
      return { ok: true as const };
    },
    async ragSearch(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !Array.isArray(body.folderIds) || typeof body.query !== 'string') {
        throw unavailable();
      }
      const settings = await loadRagSettings(service);
      const rag = getRag(service);
      await rag.init();
      try {
        const hits = await rag.search(
          body.folderIds.filter((id): id is string => typeof id === 'string'),
          body.query,
          settings.topK,
        );
        return { ok: true as const, hits };
      } catch (error) {
        return {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async ragSettingsGet() {
      const service = requireService(getService);
      return loadRagSettings(service);
    },
    async ragSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      try {
        ragSettingsCache = await writeRagSettings(
          path.join(path.dirname(service.getConfigFilePath()), 'rag'),
          body.settings as unknown as RagSettings,
        );
        return ragSettingsCache;
      } catch {
        throw unavailable();
      }
    },
    async phoneStatus() {
      const service = requireService(getService);
      await applyPhone(service);
      const settings = await readPhoneSettings(phoneDir(service));
      return phoneStatusOf(settings.enabled);
    },
    async phoneSetEnabled(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.enabled !== 'boolean') throw unavailable();
      const settings = await writePhoneSettings(phoneDir(service), { enabled: body.enabled });
      await applyPhone(service);
      return phoneStatusOf(settings.enabled);
    },
    async phonePairing() {
      const service = requireService(getService);
      await applyPhone(service);
      const settings = await readPhoneSettings(phoneDir(service));
      const host = phoneAddresses[0] ?? '';
      if (!host) throw unavailable();
      return {
        url: pairingUrl(host, phoneServer?.port ?? settings.port, settings.token),
        host,
        port: phoneServer?.port ?? settings.port,
        token: settings.token,
      } satisfies PhonePairing;
    },
    async phoneNewToken() {
      const service = requireService(getService);
      // 强制轮换配对码：已配对手机需要重新配对
      const rotated = await writePhoneSettings(phoneDir(service), { token: newPhoneToken() });
      phoneServer?.setToken(rotated.token);
      const host = phoneAddresses[0] ?? '';
      return {
        url: host ? pairingUrl(host, phoneServer?.port ?? rotated.port, rotated.token) : '',
        host,
        port: phoneServer?.port ?? rotated.port,
        token: rotated.token,
      } satisfies PhonePairing;
    },
    async phoneDisconnect(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.clientId !== 'string') throw unavailable();
      phoneServer?.disconnect(body.clientId);
      return { ok: true as const };
    },
    async vastStatus() {
      const service = requireService(getService);
      return getVast(service).status();
    },
    async vastSetKey(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.key !== 'string') throw unavailable();
      try {
        await getVast(service).setKey(body.key);
        return getVast(service).status();
      } catch {
        throw unavailable();
      }
    },
    async vastOffers(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.filter)) throw unavailable();
      try {
        return await getVast(service).searchOffers(body.filter as unknown as OfferFilter);
      } catch {
        throw unavailable();
      }
    },
    async vastInstances() {
      const service = requireService(getService);
      try {
        return await getVast(service).instances();
      } catch {
        throw unavailable();
      }
    },
    async vastInstanceAction(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.id !== 'number' ||
        (body.action !== 'start' && body.action !== 'stop' && body.action !== 'destroy')
      ) {
        throw unavailable();
      }
      try {
        await getVast(service).instanceAction(body.id, body.action);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async vastMachines() {
      const service = requireService(getService);
      return getVast(service).machines();
    },
    async vastMarkMachine(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        (body.kind !== 'ignore' && body.kind !== 'favorite') ||
        !isRecord(body.req)
      ) {
        throw unavailable();
      }
      try {
        return await getVast(service).markMachine(
          body.kind,
          body.req as unknown as MarkMachineRequest,
        );
      } catch {
        throw unavailable();
      }
    },
    async vastUnmarkMachine(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        (body.kind !== 'ignore' && body.kind !== 'favorite') ||
        typeof body.machineId !== 'number'
      ) {
        throw unavailable();
      }
      try {
        return await getVast(service).unmarkMachine(body.kind, body.machineId);
      } catch {
        throw unavailable();
      }
    },
    async vastRent(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.offerId !== 'number' ||
        typeof body.diskGb !== 'number' ||
        typeof body.label !== 'string' ||
        !body.label.trim()
      ) {
        throw unavailable();
      }
      try {
        return await getVast(service).rent(body.offerId, {
          diskGb: body.diskGb,
          label: body.label.trim().slice(0, 80),
        });
      } catch {
        throw unavailable();
      }
    },
    async vastRentals() {
      const service = requireService(getService);
      return getVast(service).rentals();
    },
    async vastAttach(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      return getVast(service).attach(body.instanceId);
    },
    async vastDetach(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      return getVast(service).detach(body.instanceId);
    },
    async remoteProbe(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      try {
        const info = await getVast(service).refreshRental(body.instanceId);
        if (!info) return { ok: false as const, error: '没有找到这个实例。' };
        if (!info.running) return { ok: false as const, error: '实例未在运行，先启动再探测。', kind: 'not-running' };
        const result = await getRemoteSsh(service).run(body.instanceId, PROBE_SCRIPT, { timeoutMs: 45_000 });
        return {
          ok: true as const,
          probe: parseProbe(result.stdout),
          note: getVast(service).rentalNote(body.instanceId),
        };
      } catch (error) {
        return {
          ok: false as const,
          kind: error instanceof SshError ? error.kind : 'transport',
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async remoteForgetHostkey(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      getRemoteSsh(service).forgetHostKey(body.instanceId);
      return { ok: true as const };
    },
    async remoteOpsStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      const kind = body.kind;
      if (
        kind !== 'install' &&
        kind !== 'start' &&
        kind !== 'status' &&
        kind !== 'stop' &&
        kind !== 'download' &&
        kind !== 'upload'
      ) {
        throw unavailable();
      }
      const info = await getVast(service).refreshRental(body.instanceId);
      if (!info) throw unavailable();
      const name = typeof body.name === 'string' && body.name ? body.name : `srv${body.instanceId}`;
      const port = typeof body.port === 'number' ? body.port : 8080;
      let script = '';
      let timeoutMs = 120_000;
      let remoteStdin: StdinSource | undefined;
      try {
        if (kind === 'install') {
          script = installScript();
          timeoutMs = 1_500_000;
        } else if (kind === 'start') {
          script = serverStartScript({
            modelPath: typeof body.modelPath === 'string' ? body.modelPath : '',
            name,
            port,
            ctxSize: typeof body.ctxSize === 'number' ? body.ctxSize : undefined,
            mmprojPath:
              typeof body.mmprojPath === 'string' && body.mmprojPath.trim()
                ? body.mmprojPath.trim()
                : undefined,
          });
          timeoutMs = 60_000;
        } else if (kind === 'status') {
          script = serverStatusScript(name, port);
        } else if (kind === 'download') {
          const repo = typeof body.repo === 'string' ? body.repo : '';
          const folder =
            typeof body.folder === 'string' && body.folder
              ? body.folder
              : repo.replace(/\//g, '__').toLowerCase();
          script = downloadScript(repo, folder);
          timeoutMs = 3_600_000;
        } else if (kind === 'upload') {
          const localPath = typeof body.localPath === 'string' ? body.localPath : '';
          const folder =
            typeof body.folder === 'string' && body.folder ? body.folder : 'upload';
          const inputs = await uploadInputs(localPath, folder);
          remoteStdin = inputs.stdin;
          script = inputs.script;
          timeoutMs = 5_400_000;
        } else {
          script = serverStopScript(name);
        }
      } catch {
        throw unavailable();
      }
      return getRemoteOps(service).start(kind, body.instanceId, script, timeoutMs, remoteStdin);
    },
    async remoteOpsStatus() {
      const service = requireService(getService);
      return getRemoteOps(service).get();
    },
    async remoteTunnelOpen(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      const info = await getVast(service).refreshRental(body.instanceId);
      if (!info || !info.running) throw unavailable();
      const port = typeof body.port === 'number' ? body.port : 8080;
      const name =
        typeof body.name === 'string' && body.name ? body.name : `inst${body.instanceId}`;
      try {
        return await getRemoteTunnels(service).open(body.instanceId, port, name);
      } catch {
        throw unavailable();
      }
    },
    async remoteTunnelClose(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.key !== 'string') throw unavailable();
      return { ok: getRemoteTunnels(service).close(body.key) };
    },
    async remoteTunnelList() {
      const service = requireService(getService);
      return getRemoteTunnels(service).list();
    },
    async remoteModelFiles(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.instanceId !== 'number') throw unavailable();
      try {
        const info = await getVast(service).refreshRental(body.instanceId);
        if (!info || !info.running) return { error: '实例未在运行。' };
        const result = await getRemoteSsh(service).run(body.instanceId, listModelsScript(), {
          timeoutMs: 30_000,
        });
        return { files: parseModelFiles(result.stdout) };
      } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
      }
    },
    async writingRecordsInfo() {
      const service = requireService(getService);
      const records = getWritingRecords(service);
      const info = await records.info();
      const journal = await records.journalInfo();
      return { ...info, journal };
    },
    async writingRecordsExport() {
      const service = requireService(getService);
      try {
        return await getWritingRecords(service).exportTo(
          path.join(path.dirname(service.getConfigFilePath()), 'writing', 'records-export'),
        );
      } catch {
        throw unavailable();
      }
    },
    async writingRecordsClear() {
      const service = requireService(getService);
      try {
        await getWritingRecords(service).clear();
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async visionClientConfigInstall(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      const targetRaw = isRecord(body) && typeof body.target === 'string' ? body.target : '';
      if (!(VISION_MCP_CLIENT_TARGETS as readonly string[]).includes(targetRaw)) {
        return { ok: false as const, error: '不支持的客户端目标' };
      }
      try {
        const handle = await ensureVisionMcpRunning(service);
        const url = handle.url;
        const customPath = isRecord(body) && typeof body.targetPath === 'string' ? body.targetPath.trim() : '';
        const filePath = customPath || resolveVisionMcpClientConfigPath(targetRaw as VisionMcpClientTarget, {
          homeDir: app.getPath('home'),
          platform: process.platform,
          ...(process.env.APPDATA ? { appData: process.env.APPDATA } : {}),
        });
        const existingText = await fsPromises.readFile(filePath, 'utf8').catch(() => null);
        const merged = mergeMcpServerIntoJsonText(existingText, VISION_MCP_SERVER_NAME, {
          type: 'http',
          url,
        });
        await fsPromises.mkdir(path.dirname(filePath), { recursive: true });
        if (existingText !== null) {
          await fsPromises.copyFile(filePath, `${filePath}.bak-${Date.now()}`).catch(() => undefined);
        }
        await fsPromises.writeFile(filePath, merged, 'utf8');
        return { ok: true as const, path: filePath, url };
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : String(error) };
      }
    },
    async documentPickText() {
      const res = await dialog.showOpenDialog({
        title: '选择要附加给模型的文档',
        properties: ['openFile'],
        filters: [
          { name: '支持文档', extensions: ['pdf', 'docx', 'xlsx', 'pptx', 'txt', 'md', 'markdown', 'csv'] },
        ],
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false };
      try {
        const out = await readDocumentFileText(res.filePaths[0]);
        return {
          ok: true as const,
          fileName: path.basename(res.filePaths[0]),
          text: out.text,
          truncated: out.truncated,
        };
      } catch (error) {
        return { ok: false as const, error: error instanceof Error ? error.message : '读取文档失败' };
      }
    },
    async officeRead(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.path !== 'string' || !body.path.trim()) throw unavailable();
      const target = body.path.trim();
      try {
        const stat = await fsPromises.stat(target);
        if (!stat.isFile() || stat.size > 100 * 1024 * 1024) {
          return { ok: false as const, error: 'That is not a readable Office file (or it is too large).' };
        }
        const bytes = await fsPromises.readFile(target);
        const text = readOffice(new Uint8Array(bytes));
        return { ok: true as const, text };
      } catch (error) {
        return {
          ok: false as const,
          error: error instanceof Error ? error.message : String(error),
        };
      }
    },
    async pythonSettingsGet() {
      const service = requireService(getService);
      return readPythonSettings(path.dirname(service.getConfigFilePath()));
    },
    async pythonSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      try {
        return await writePythonSettings(
          path.dirname(service.getConfigFilePath()),
          body.settings as unknown as PythonToolSettings,
        );
      } catch {
        throw unavailable();
      }
    },
    async pythonRun(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.code !== 'string') throw unavailable();
      const settings = await readPythonSettings(path.dirname(service.getConfigFilePath()));
      const deps: PythonDeps = {
        settings: () => settings,
        paths: () =>
          resolvePythonSandboxPaths({
            appPath: app.getAppPath(),
            packaged: app.isPackaged,
            resourcesPath: process.resourcesPath,
            pyodideDir: process.env.LOCAL_LLM_PYODIDE_DIR,
          }),
      };
      const args: Record<string, unknown> = { code: body.code };
      if (typeof body.timeoutSeconds === 'number') args.timeout_seconds = body.timeoutSeconds;
      const result = await runPythonTool('run_python', args, deps);
      return result ?? { text: '未知工具。', isError: true };
    },
    async pdfRead(context) {
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.path !== 'string' || !body.path.trim()) throw unavailable();
      return readPdfTool(body.path.trim(), {
        pages: typeof body.pages === 'string' ? body.pages : null,
        query: typeof body.query === 'string' ? body.query : '',
        offset: typeof body.offset === 'number' ? body.offset : undefined,
      });
    },
    async writingAssist(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.projectId !== 'string' ||
        (body.kind !== 'options' && body.kind !== 'suggest')
      ) {
        throw unavailable();
      }
      try {
        const writing = getWriting(service);
        const state = await writing.store.get(body.projectId);
        const story = {
          title: state.project.title,
          genre: state.guided.settings.genre,
          premise: state.guided.settings.premise,
        };
        if (body.kind === 'options') {
          if (typeof body.entryId !== 'string') throw unavailable();
          const entry = state.bible.find((item) => item.id === body.entryId);
          if (!entry) throw unavailable();
          const result = await runModeChat(
            service,
            (modelId) => service.getModeDefaults()[modelId],
            {
              mode: 'writing',
              systemPrompt: ASSIST_SYSTEM,
              modelId: state.guided.settings.planModelId ?? state.project.modelId,
              messages: [
                {
                  role: 'user',
                  content: assistOptionsPrompt({
                    kind: entry.kind,
                    name: entry.name,
                    aliases: entry.aliases,
                    body: entry.body,
                    story,
                  }),
                },
              ],
            },
          );
          return { ok: true as const, options: parseAssistOptions(result.text) };
        }
        const entryKind = typeof body.entryKind === 'string' ? body.entryKind : 'character';
        const result = await runModeChat(
          service,
          (modelId) => service.getModeDefaults()[modelId],
          {
            mode: 'writing',
            systemPrompt: ASSIST_SYSTEM,
            modelId: state.guided.settings.planModelId ?? state.project.modelId,
            messages: [
              {
                role: 'user',
                content: assistSuggestPrompt({
                  kind: entryKind,
                  existingNames: state.bible
                    .filter((item) => item.kind === entryKind)
                    .map((item) => item.name),
                  story,
                }),
              },
            ],
          },
        );
        return { ok: true as const, cards: parseAssistSuggest(result.text) };
      } catch {
        throw unavailable();
      }
    },
    async reTools() {
      try {
        return await listReaTools();
      } catch {
        throw unavailable();
      }
    },
    async reSessions() {
      const service = requireService(getService);
      try {
        return await getReStore(service).list();
      } catch {
        throw unavailable();
      }
    },
    async reSessionGet(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        return await getReStore(service).get(body.id);
      } catch {
        throw unavailable();
      }
    },
    async reSessionCreate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      const title = isRecord(body) && typeof body.title === 'string' ? body.title : '';
      let modelId =
        isRecord(body) && typeof body.modelId === 'string' && body.modelId ? body.modelId : null;
      // 克隆会话定义（可选；无输出目录则按普通会话）
      let clone: ReClone | null = null;
      if (isRecord(body) && isRecord(body.clone)) {
        const c = body.clone as Record<string, unknown>;
        const outputDir = typeof c.outputDir === 'string' ? c.outputDir.trim() : '';
        if (outputDir) {
          clone = {
            scope: c.scope === 'full' ? 'full' : 'pieces',
            details: typeof c.details === 'string' ? c.details : '',
            language: typeof c.language === 'string' ? c.language.trim() : '',
            outputDir,
          };
        }
      }
      try {
        if (modelId === null) {
          const settings = await readReSettings(
            path.join(path.dirname(service.getConfigFilePath()), 're'),
          );
          if (settings.modelId) modelId = settings.modelId;
        }
        return await getReStore(service).create(title, modelId, clone);
      } catch {
        throw unavailable();
      }
    },
    async reSessionDelete(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string') throw unavailable();
      try {
        await getReStore(service).delete(body.id);
        return { ok: true as const };
      } catch {
        throw unavailable();
      }
    },
    async reTurn(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        typeof body.sessionId !== 'string' ||
        typeof body.text !== 'string' ||
        !body.text.trim()
      ) {
        throw unavailable();
      }
      try {
        const store = getReStore(service);
        const session = await store.get(body.sessionId);
        if (!session) throw unavailable();
        const settings = await readReSettings(
          path.join(path.dirname(service.getConfigFilePath()), 're'),
        );
        const webSettings = await readWebSettings(path.dirname(service.getConfigFilePath()));
        const pythonSettings = await readPythonSettings(path.dirname(service.getConfigFilePath()));
        // 技能（内置 + 用户目录）
        const skills = settings.skills
          ? await new SkillLibrary({
              bundledDir: () =>
                bundledSkillsDir(app.getAppPath(), app.isPackaged, process.resourcesPath),
              userDir: () => settings.skillsDir,
            }).list()
          : [];
        const skillsSection = skillsPromptSection(skills);
        // 克隆会话：带输出 / 读取文件工具与克隆提示段
        const clone = session.clone ?? null;
        const cloneTools: ReToolInfo[] = clone ? cloneToolDefs() : [];
        const systemExtra = [skillsSection, clone ? clonePrompt(clone) : '']
          .filter((part) => part.trim())
          .join('\n\n');
        const skillTools: ReToolInfo[] =
          skills.length > 0
            ? [
                {
                  serverId: 'builtin-skills',
                  serverName: 'skills',
                  name: SKILL_TOOL,
                  description:
                    'Load one of your available skills by its name and follow its method.',
                  inputSchema: {
                    type: 'object',
                    properties: {
                      name: { type: 'string', description: 'The skill name from the Skills list.' },
                    },
                    required: ['name'],
                  },
                },
              ]
            : [];
        const webTools: ReToolInfo[] = webSettings.enabled
          ? WEB_TOOL_DEFS.map((def) => ({
              serverId: 'builtin-web',
              serverName: 'web',
              name: def.name,
              description: def.description,
              inputSchema: def.inputSchema,
            }))
          : [];
        // 本地文档读取内置工具（read_pdf / read_office）
        const docTools: ReToolInfo[] = [
          {
            serverId: 'builtin-docs',
            serverName: 'docs',
            name: 'read_pdf',
            description: 'Read text from a local PDF file by absolute path.',
            inputSchema: {
              type: 'object',
              properties: { path: { type: 'string', description: 'Absolute path of a .pdf file' } },
              required: ['path'],
            },
          },
          {
            serverId: 'builtin-docs',
            serverName: 'docs',
            name: 'read_office',
            description: 'Read text from a local Word (.docx), Excel (.xlsx) or PowerPoint (.pptx) file by absolute path.',
            inputSchema: {
              type: 'object',
              properties: { path: { type: 'string', description: 'Absolute path of .docx/.xlsx/.pptx file' } },
              required: ['path'],
            },
          },
        ];
        const listTools = async (): Promise<ReToolInfo[]> => [
          ...(await listReaTools()),
          ...webTools,
          ...skillTools,
          ...cloneTools,
          ...docTools,
          ...(pythonSettings.enabled
            ? [
                {
                  serverId: 'builtin-python',
                  serverName: 'python',
                  name: PYTHON_TOOL_DEF.name,
                  description: PYTHON_TOOL_DEF.description,
                  inputSchema: PYTHON_TOOL_DEF.inputSchema,
                },
              ]
            : []),
        ];
        const callTool = async (
          tool: ReToolInfo,
          args: Record<string, unknown>,
        ): Promise<{ text: string; isError: boolean }> => {
          if (tool.serverId === 'builtin-docs') {
            const target = typeof args.path === 'string' ? args.path.trim() : '';
            const ext = path.extname(target).toLowerCase();
            if (tool.name === 'read_pdf' && ext !== '.pdf') {
              return { text: 'read_pdf 仅支持 .pdf 文件路径', isError: true };
            }
            if (tool.name === 'read_office' && !['.docx', '.xlsx', '.pptx'].includes(ext)) {
              return { text: 'read_office 仅支持 .docx/.xlsx/.pptx 文件路径', isError: true };
            }
            try {
              const out = await readDocumentFileText(target, { maxChars: 40_000 });
              return { text: out.truncated ? `${out.text}\n\n(内容过长已截断前 40000 字)` : out.text, isError: false };
            } catch (error) {
              return { text: error instanceof Error ? error.message : '读取文档失败', isError: true };
            }
          }
          if (tool.serverId === 'builtin-web') {
            const result = await runWebTool(tool.name, args, {
              settings: () => webSettings,
              braveKey: () => webSettings.braveKey || process.env.BRAVE_SEARCH_API_KEY || null,
            });
            return result ?? { text: `未知工具：${tool.name}`, isError: true };
          }
          if (tool.serverId === 'builtin-skills') {
            const name = typeof args.name === 'string' ? args.name : '';
            const skill = skills.find((item) => item.name === name);
            return skill
              ? { text: skill.body, isError: false }
              : {
                  text: unknownSkillText(name, skills.map((item) => item.name)),
                  isError: true,
                };
          }
          if (tool.serverId === 'builtin-python') {
            const deps: PythonDeps = {
              settings: () => pythonSettings,
              paths: () =>
                resolvePythonSandboxPaths({
                  appPath: app.getAppPath(),
                  packaged: app.isPackaged,
                  resourcesPath: process.resourcesPath,
                  pyodideDir: process.env.LOCAL_LLM_PYODIDE_DIR,
                }),
            };
            const result = await runPythonTool(tool.name, args, deps);
            return result ?? { text: `未知工具：${tool.name}`, isError: true };
          }
          if (tool.serverId === 'builtin-clone' && clone) {
            return runCloneTool(tool.name, args, {
              outputDir: clone.outputDir,
              target: session.target,
            });
          }
          return callReaTool(tool, args);
        };
        const result = await runReChatTurn(
          {
            service,
            modeDefaults: (modelId) => service.getModeDefaults()[modelId],
            listTools,
            callTool,
            maxRounds: clone ? settings.cloneMaxToolRounds : settings.maxToolRounds,
            systemPromptExtra: systemExtra,
          },
          session,
          body.text,
        );
        await store.save(result.session);
        return result;
      } catch {
        throw unavailable();
      }
    },
    async reSessionUpdate(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.id !== 'string' || !isRecord(body.patch)) {
        throw unavailable();
      }
      const p = body.patch;
      const patch: ReSessionPatch = {};
      if (typeof p.title === 'string') patch.title = p.title;
      if (p.modelId === null || typeof p.modelId === 'string') patch.modelId = p.modelId;
      if (typeof p.target === 'string') patch.target = p.target;
      if (typeof p.goal === 'string') patch.goal = p.goal;
      if (typeof p.notes === 'string') patch.notes = p.notes;
      if (
        p.outcome === 'unrated' ||
        p.outcome === 'solved' ||
        p.outcome === 'partial' ||
        p.outcome === 'failed'
      ) {
        patch.outcome = p.outcome;
      }
      try {
        return await getReStore(service).patch(body.id, patch);
      } catch {
        throw unavailable();
      }
    },
    async reTraces() {
      const service = requireService(getService);
      try {
        const sessions = await getReStore(service).all();
        return sessions.map((session) => reSessionTrace(session));
      } catch {
        throw unavailable();
      }
    },
    async reOverview() {
      const service = requireService(getService);
      try {
        const sessions = await getReStore(service).all();
        const batch = getReBatch(service).get();
        return buildReOverview(sessions, batch.running);
      } catch {
        throw unavailable();
      }
    },
    async reTracesExport() {
      const service = requireService(getService);
      try {
        const dir = path.join(path.dirname(service.getConfigFilePath()), 're');
        return await exportReTraces(dir, getReStore(service));
      } catch {
        throw unavailable();
      }
    },
    async reBatchStart(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      const taskIds =
        isRecord(body) && Array.isArray(body.taskIds)
          ? body.taskIds.filter((item): item is string => typeof item === 'string')
          : undefined;
      const lanes = isRecord(body) && typeof body.lanes === 'number' ? body.lanes : undefined;
      try {
        return getReBatch(service).start(taskIds, lanes);
      } catch {
        throw unavailable();
      }
    },
    async reBatchStop() {
      const service = requireService(getService);
      return getReBatch(service).stop();
    },
    async reBatchStatus() {
      const service = requireService(getService);
      return getReBatch(service).get();
    },
    async reSettingsGet() {
      const service = requireService(getService);
      return readReSettings(path.join(path.dirname(service.getConfigFilePath()), 're'));
    },
    async reSettingsSave(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || !isRecord(body.settings)) throw unavailable();
      const settings: ReSettings = {
        kitDir: typeof body.settings.kitDir === 'string' ? body.settings.kitDir : '',
        maxToolRounds:
          typeof body.settings.maxToolRounds === 'number' ? body.settings.maxToolRounds : 12,
        modelId: typeof body.settings.modelId === 'string' ? body.settings.modelId : '',
        ...(typeof body.settings.cloneMaxToolRounds === 'number'
          ? { cloneMaxToolRounds: body.settings.cloneMaxToolRounds }
          : {}),
        skills: body.settings.skills !== false,
        skillsDir: typeof body.settings.skillsDir === 'string' ? body.settings.skillsDir : '',
      };
      try {
        return await writeReSettings(
          path.join(path.dirname(service.getConfigFilePath()), 're'),
          settings,
        );
      } catch {
        throw unavailable();
      }
    },
    async rePracticeList() {
      const service = requireService(getService);
      const dir = path.join(path.dirname(service.getConfigFilePath()), 're');
      try {
        const settings = await readReSettings(dir);
        return await listPractice(settings.kitDir);
      } catch {
        throw unavailable();
      }
    },
    async rePracticeGrade(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.taskId !== 'string' || typeof body.answer !== 'string') {
        throw unavailable();
      }
      try {
        const dir = path.join(path.dirname(service.getConfigFilePath()), 're');
        const settings = await readReSettings(dir);
        const tasks = await readKitTasks(settings.kitDir);
        const task = tasks.find((item) => item.id === body.taskId);
        if (!task) throw unavailable();
        return await gradeTask(settings.kitDir, task, body.answer);
      } catch {
        throw unavailable();
      }
    },
    async codingChat(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        !Array.isArray(body.messages) ||
        body.messages.length === 0 ||
        body.messages.some(
          (item) =>
            !isRecord(item) ||
            (item.role !== 'user' && item.role !== 'assistant') ||
            typeof item.content !== 'string',
        )
      ) {
        throw unavailable();
      }
      const modelId = typeof body.modelId === 'string' && body.modelId ? body.modelId : null;
      let messages = body.messages as { role: 'user' | 'assistant'; content: string }[];
      let sources: RagChatSource[] = [];
      // 附加文档文件夹：把检索到的块加在最后一条用户消息前
      const folderIds = Array.isArray(body.folderIds)
        ? body.folderIds.filter((id): id is string => typeof id === 'string')
        : [];
      if (folderIds.length > 0) {
        const last = [...messages].reverse().find((item) => item.role === 'user');
        if (last) {
          try {
            const settings = await loadRagSettings(service);
            // 隐私开关：关闭「允许加入云端对话」时，云端模型请求不注入本地文档块
            const reqModelId = typeof body.modelId === 'string' ? body.modelId : '';
            const isCloudTarget =
              reqModelId.startsWith('openrouter/') || reqModelId.startsWith('cloud/');
            if (!settings.allowCloud && isCloudTarget) {
              // 跳过检索与拼接，保留原始用户消息
            } else {
            const rag = getRag(service);
            await rag.init();
            const hits = await rag.search(folderIds, last.content, settings.topK);
            const kept = withinBudget(hits, settings.budgetTokens);
            if (kept.length > 0) {
              sources = kept.map((hit) => ({
                folder: hit.folder,
                file: hit.file,
                ...(hit.lines ? { lines: hit.lines } : {}),
                ...(hit.page ? { page: hit.page } : {}),
                score: hit.score,
              }));
              messages = messages.map((item) =>
                item === last ? { ...item, content: ragBlock(kept) + item.content } : item,
              );
            }
            }
          } catch {
            // 检索失败不阻断对话
          }
        }
      }
      let webSources: Array<{ title: string; url: string }> = [];
      if (body.webSearch === true) {
        const lastUser = [...messages].reverse().find((item) => item.role === 'user');
        if (lastUser) {
          const wc = await buildWebContext(path.dirname(service.getConfigFilePath()), lastUser.content);
          webSources = wc.sources;
          if (wc.context) {
            const at = messages.indexOf(lastUser);
            const before = at >= 0 ? messages.slice(0, at) : messages;
            messages = [
              ...before,
              { ...lastUser, content: `${wc.context}\n\n请结合以上资料回答以下问题：\n${lastUser.content}` },
            ];
          }
        }
      }
      try {
        const result = await runCodingChat(service, (id) => service.getModeDefaults()[id], {
          modelId,
          messages,
        });
        return { text: result.text, sources, ...(webSources.length ? { webSources } : {}) };
      } catch {
        throw unavailable();
      }
    },
    async reChat(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (
        !isRecord(body) ||
        !Array.isArray(body.messages) ||
        body.messages.length === 0 ||
        body.messages.some(
          (item) =>
            !isRecord(item) ||
            (item.role !== 'user' && item.role !== 'assistant') ||
            typeof item.content !== 'string',
        )
      ) {
        throw unavailable();
      }
      const modelId = typeof body.modelId === 'string' && body.modelId ? body.modelId : null;
      try {
        return await runReChat(service, (id) => service.getModeDefaults()[id], {
          modelId,
          messages: body.messages as { role: 'user' | 'assistant'; content: string }[],
        });
      } catch {
        throw unavailable();
      }
    },
    async loadedPreset(context) {
      const service = requireService(getService);
      const body = context?.requestBody?.body;
      if (!isRecord(body) || typeof body.modelId !== 'string') throw unavailable();
      return service.getLoadedPreset(body.modelId);
    },
  };
}
