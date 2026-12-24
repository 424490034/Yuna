/**
 * 本地 LLM 管理路由绑定到进程级主进程服务。
 */

import { getOrCreateLocalLlmService } from '../../../localLlm/LocalLlmServiceRuntime';
import { createLocalLlmHandlers } from './handlers';

// 使用进程级服务创建的处理器集合
const handlers = createLocalLlmHandlers(() => getOrCreateLocalLlmService());

// 读取当前快照
export const localLlmSnapshotHandler = handlers.snapshot;
// 选择并保存模块
export const localLlmSelectModuleHandler = handlers.selectModule;
// 清除模块配置
export const localLlmClearModuleHandler = handlers.clearModule;
// 重新扫描模型目录
export const localLlmScanModelsHandler = handlers.scanModels;
// 按加载预设估算显存占用
export const localLlmModelsEstimateHandler = handlers.estimateMemory;
// 加载模型实例
export const localLlmLoadInstanceHandler = handlers.loadInstance;
// 卸载模型实例
export const localLlmUnloadInstanceHandler = handlers.unloadInstance;
// 读取可安装模块版本
export const localLlmDistributionListHandler = handlers.distributionList;
// 安装并激活模块
export const localLlmInstallModuleHandler = handlers.installModule;
// 读取最近修改的模块日志尾部
export const localLlmLogTailHandler = handlers.logTail;
// 读取本地网关最近请求用量
export const localLlmGatewayRequestLogHandler = handlers.gatewayRequestLog;
// 搜索 Hugging Face 上的 GGUF 仓库
export const localLlmDiscoverModelsHandler = handlers.discoverModels;
// 读取 Hugging Face 仓库的 GGUF 文件详情
export const localLlmDiscoverFilesHandler = handlers.discoverFiles;
// 开始下载 Discover 中的 GGUF 文件
export const localLlmDiscoverDownloadHandler = handlers.downloadDiscoverFile;
// 网络源体检
export const localLlmNetworkProbeHandler = handlers.networkProbe;
// 模型下载源优先顺序
export const localLlmNetworkOrderHandler = handlers.networkOrder;
// 模型目录残留扫描
export const localLlmCacheScanHandler = handlers.cacheScan;
// 模型目录残留清理
export const localLlmCacheCleanHandler = handlers.cacheClean;
// ModelScope 搜索
export const localLlmModelScopeSearchHandler = handlers.modelscopeSearch;
// ModelScope 文件详情
export const localLlmModelScopeFilesHandler = handlers.modelscopeFiles;
// 本地模型文件夹导入
export const localLlmModelsImportHandler = handlers.modelsImport;
// 监控采样
export const localLlmMonitorSampleHandler = handlers.monitorSample;
// 最近引擎启动故障诊断
export const localLlmDiagnoseLastFaultHandler = handlers.diagnoseLastFault;
// 链接直达仓库解析
export const localLlmDiscoverResolveHandler = handlers.discoverResolve;
// 视觉模型部署配对解析
export const localLlmVisionResolveRepoHandler = handlers.visionResolveRepo;
// 选择图片或视频媒体
export const localLlmVisionPickMediaHandler = handlers.visionPickMedia;
// 视频抽帧
export const localLlmVisionExtractFramesHandler = handlers.visionExtractFrames;
// 视觉多模态问答
export const localLlmVisionChatHandler = handlers.visionChat;
// 对外视觉 MCP 网关与 Skill 包管理
export const localLlmVisionGatewayStatusHandler = handlers.visionGatewayStatus;
export const localLlmVisionGatewayStartHandler = handlers.visionGatewayStart;
export const localLlmVisionGatewayStopHandler = handlers.visionGatewayStop;
export const localLlmVisionSkillInstallHandler = handlers.visionSkillInstall;
export const localLlmDocumentPickTextHandler = handlers.documentPickText;
export const localLlmVisionClientConfigInstallHandler = handlers.visionClientConfigInstall;
// 查询 Discover 下载任务状态
export const localLlmDiscoverDownloadStatusHandler = handlers.downloadDiscoverStatus;
// 取消 Discover 下载任务
export const localLlmDiscoverDownloadCancelHandler = handlers.cancelDiscoverDownload;
// 下载任务列表
export const localLlmDownloadsListHandler = handlers.downloadsList;
// 暂停下载
export const localLlmDownloadsPauseHandler = handlers.downloadsPause;
// 继续下载
export const localLlmDownloadsResumeHandler = handlers.downloadsResume;
// 检查已下载模型是否有远端更新
export const localLlmDiscoverModelUpdatesHandler = handlers.checkModelUpdates;
// 对已加载本地模型跑一次简短速度测试
export const localLlmBenchmarkHandler = handlers.benchmark;
// 自动查找可放下的最大 GPU 层数
export const localLlmAutoGpuLayersHandler = handlers.autoGpuLayers;
// 开始 GGUF 量化任务
export const localLlmQuantizeHandler = handlers.quantizeModel;
// 查询 GGUF 量化任务状态
export const localLlmQuantizeStatusHandler = handlers.quantizeStatus;
// 取消 GGUF 量化任务
export const localLlmQuantizeCancelHandler = handlers.cancelQuantize;
// 从文本生成 imatrix
export const localLlmGenerateImatrixHandler = handlers.generateImatrix;
// 查询 imatrix 生成任务状态
export const localLlmImatrixStatusHandler = handlers.imatrixStatus;
// 取消 imatrix 生成任务
export const localLlmImatrixCancelHandler = handlers.cancelImatrix;
// 把 HF 模型目录转换为 GGUF
export const localLlmConvertHfToGgufHandler = handlers.convertHfToGguf;
// 查询 HF 转 GGUF 任务状态
export const localLlmConvertHfStatusHandler = handlers.convertHfStatus;
// 取消 HF 转 GGUF 任务
export const localLlmConvertHfCancelHandler = handlers.cancelHfConvert;
// 读取自定义 llama.cpp 构建目录
export const localLlmLlamaBuildHandler = handlers.getLlamaBuild;
// 设置或清除自定义 llama.cpp 构建目录
export const localLlmLlamaBuildSetHandler = handlers.setLlamaBuild;
// 读取某个模型固定的 llama.cpp 构建目录
export const localLlmModelBuildHandler = handlers.getModelBuild;
// 设置或清除某个模型固定的 llama.cpp 构建目录
export const localLlmModelBuildSetHandler = handlers.setModelBuild;
// 开始 GPU 层数加载参数扫描
export const localLlmGpuSweepHandler = handlers.gpuSweep;
// 查询 GPU 层数扫描状态
export const localLlmGpuSweepStatusHandler = handlers.gpuSweepStatus;
// 把 PEFT LoRA 目录转换为 GGUF 适配器
export const localLlmConvertLoraHandler = handlers.convertLoraToGguf;
// 查询 PEFT LoRA 转换任务状态
export const localLlmConvertLoraStatusHandler = handlers.convertLoraStatus;
// 取消 PEFT LoRA 转换任务
export const localLlmConvertLoraCancelHandler = handlers.cancelLoraConvert;
// 读取全部模型的按模式覆盖设置
export const localLlmModeDefaultsHandler = handlers.getModeDefaults;
// 设置或清除某模型某模式的覆盖设置
export const localLlmModeDefaultsSetHandler = handlers.setModeDefaults;
// 冒险列表
export const localLlmAdventureListHandler = handlers.adventureList;
// 读取单个冒险
export const localLlmAdventureGetHandler = handlers.adventureGet;
// 创建冒险
export const localLlmAdventureCreateHandler = handlers.adventureCreate;
// 更新冒险设置
export const localLlmAdventureUpdateSetupHandler = handlers.adventureUpdateSetup;
// 设置重新打开的位置
export const localLlmAdventureSetCurrentHandler = handlers.adventureSetCurrent;
// 手工编辑一个段落
export const localLlmAdventureEditHandler = handlers.adventureEdit;
// 删除一个冒险
export const localLlmAdventureDeleteHandler = handlers.adventureDelete;
// 删除段落分支
export const localLlmAdventureDeleteBranchHandler = handlers.adventureDeleteBranch;
// 开始写新段落
export const localLlmAdventurePlayHandler = handlers.adventurePlay;
// 重试段落或选项
export const localLlmAdventureRetryHandler = handlers.adventureRetry;
// 列出冒险任务
export const localLlmAdventureJobsHandler = handlers.adventureJobs;
// 中止任务
export const localLlmAdventureAbortHandler = handlers.adventureAbort;
// 忘掉任务
export const localLlmAdventureDismissHandler = handlers.adventureDismiss;
// 读取预设开局
export const localLlmAdventureStartersHandler = handlers.adventureStarters;
// 读取可用模型列表
export const localLlmAdventureModelsHandler = handlers.adventureModels;
// 导出 Markdown
export const localLlmAdventureExportHandler = handlers.adventureExport;

// 检查 llama.cpp 构建更新
export const localLlmBuildUpdateCheckHandler = handlers.buildUpdateCheck;
// 查询构建更新状态
export const localLlmBuildUpdateStatusHandler = handlers.buildUpdateStatus;
// 开始构建更新
export const localLlmBuildUpdateStartHandler = handlers.buildUpdateStart;
// 取消构建更新
export const localLlmBuildUpdateCancelHandler = handlers.buildUpdateCancel;
// 切换到已就绪的构建
export const localLlmBuildUpdateSwitchHandler = handlers.buildUpdateSwitch;
// 列出可清理的旧构建
export const localLlmBuildUpdateCleanupListHandler = handlers.buildUpdateCleanupList;
// 清理旧构建
export const localLlmBuildUpdateCleanupHandler = handlers.buildUpdateCleanup;

// 列出写作项目
export const localLlmWritingListHandler = handlers.writingList;
// 读取写作项目
export const localLlmWritingGetHandler = handlers.writingGet;
// 创建写作项目
export const localLlmWritingCreateHandler = handlers.writingCreate;
// 更新写作项目
export const localLlmWritingUpdateHandler = handlers.writingUpdate;
// 保存写作大纲
export const localLlmWritingSaveOutlineHandler = handlers.writingSaveOutline;
// 保存场景正文
export const localLlmWritingSaveSceneHandler = handlers.writingSaveScene;
// 删除写作项目
export const localLlmWritingDeleteHandler = handlers.writingDelete;
// 开始写作生成
export const localLlmWritingStartHandler = handlers.writingStart;
// 列出写作任务
export const localLlmWritingJobsHandler = handlers.writingJobs;
// 中止写作任务
export const localLlmWritingAbortHandler = handlers.writingAbort;
// 忘掉写作任务
export const localLlmWritingDismissHandler = handlers.writingDismiss;

// Coding 模式对话
export const localLlmCodingChatHandler = handlers.codingChat;

// Reverse engineering 模式对话
export const localLlmReChatHandler = handlers.reChat;

// 读取模型最近一次加载使用的预设
export const localLlmLoadedPresetHandler = handlers.loadedPreset;

// 列出写作设定集条目
export const localLlmWritingBibleListHandler = handlers.writingBibleList;
// 新建写作设定集条目
export const localLlmWritingBibleCreateHandler = handlers.writingBibleCreate;
// 保存写作设定集条目
export const localLlmWritingBibleSaveHandler = handlers.writingBibleSave;
// 删除写作设定集条目
export const localLlmWritingBibleDeleteHandler = handlers.writingBibleDelete;

// 列出写作状态事实
export const localLlmWritingStateListHandler = handlers.writingStateList;
// 新增写作状态事实
export const localLlmWritingStateAddHandler = handlers.writingStateAdd;
// 结束一条写作状态事实
export const localLlmWritingStateEndHandler = handlers.writingStateEnd;
// 删除写作状态事实
export const localLlmWritingStateDeleteHandler = handlers.writingStateDelete;

// 检查一个写作场景
export const localLlmWritingCheckHandler = handlers.writingCheck;
// 读取写作检查结果
export const localLlmWritingChecksHandler = handlers.writingChecks;

// 列出写作场景历史快照
export const localLlmWritingHistoryListHandler = handlers.writingHistoryList;
// 读取写作历史快照
export const localLlmWritingHistoryReadHandler = handlers.writingHistoryRead;
// 恢复写作历史快照
export const localLlmWritingHistoryRestoreHandler = handlers.writingHistoryRestore;

// 读取写作 guided 状态
export const localLlmWritingGuidedGetHandler = handlers.writingGuidedGet;
// 保存写作 guided 状态
export const localLlmWritingGuidedSaveHandler = handlers.writingGuidedSave;
// guided 规划章节
export const localLlmWritingGuidedPlanChaptersHandler = handlers.writingGuidedPlanChapters;
// guided 规划场景
export const localLlmWritingGuidedPlanScenesHandler = handlers.writingGuidedPlanScenes;

// 列出 REA MCP 工具
export const localLlmReToolsHandler = handlers.reTools;
// 列出 RE 会话
export const localLlmReSessionsHandler = handlers.reSessions;
// 读取 RE 会话
export const localLlmReSessionGetHandler = handlers.reSessionGet;
// 新建 RE 会话
export const localLlmReSessionCreateHandler = handlers.reSessionCreate;
// 删除 RE 会话
export const localLlmReSessionDeleteHandler = handlers.reSessionDelete;
// RE 会话发送消息（工具循环）
export const localLlmReTurnHandler = handlers.reTurn;

// 更新 RE 会话字段
export const localLlmReSessionUpdateHandler = handlers.reSessionUpdate;
// 读取 RE 会话轨迹摘要
export const localLlmReTracesHandler = handlers.reTraces;
export const localLlmReOverviewHandler = handlers.reOverview;

// 读取 RE 设置
export const localLlmReSettingsGetHandler = handlers.reSettingsGet;
// 保存 RE 设置
export const localLlmReSettingsSaveHandler = handlers.reSettingsSave;
// 列出 RE 练习
export const localLlmRePracticeListHandler = handlers.rePracticeList;
// 评分 RE 练习答案
export const localLlmRePracticeGradeHandler = handlers.rePracticeGrade;

// 导出 RE 轨迹
export const localLlmReTracesExportHandler = handlers.reTracesExport;

// 开始 RE 批量运行
export const localLlmReBatchStartHandler = handlers.reBatchStart;
export const localLlmReBatchStopHandler = handlers.reBatchStop;
// 查询 RE 批量运行状态
export const localLlmReBatchStatusHandler = handlers.reBatchStatus;

// 列出写作回收站
export const localLlmWritingTrashListHandler = handlers.writingTrashList;
// 从回收站恢复写作项目
export const localLlmWritingTrashRestoreHandler = handlers.writingTrashRestore;
// 彻底删除回收站项目
export const localLlmWritingTrashPurgeHandler = handlers.writingTrashPurge;

// 保存写作风格说明
export const localLlmWritingStyleSaveHandler = handlers.writingStyleSave;

// 从场景提取状态更新建议
export const localLlmWritingStateUpdateSuggestHandler = handlers.writingStateUpdateSuggest;

// 写作角色访谈
export const localLlmWritingInterviewHandler = handlers.writingInterview;

// 导出写作全书
export const localLlmWritingExportHandler = handlers.writingExport;

// 忽略写作检查的一条发现
export const localLlmWritingCheckDismissHandler = handlers.writingCheckDismiss;

// 数据集：列表 / 读取 / 新建 / 开始 / 停止 / 评审 / 重试 / 删除 / 导出
export const localLlmDatasetListHandler = handlers.datasetList;
export const localLlmDatasetGetHandler = handlers.datasetGet;
export const localLlmDatasetCreateHandler = handlers.datasetCreate;
export const localLlmDatasetStartHandler = handlers.datasetStart;
export const localLlmDatasetStopHandler = handlers.datasetStop;
export const localLlmDatasetMarkHandler = handlers.datasetMark;
export const localLlmDatasetRetryHandler = handlers.datasetRetry;
export const localLlmDatasetDeleteHandler = handlers.datasetDelete;
export const localLlmDatasetExportHandler = handlers.datasetExport;

// 网页工具设置
export const localLlmWebSettingsGetHandler = handlers.webSettingsGet;
export const localLlmWebSettingsSaveHandler = handlers.webSettingsSave;

// 提示词库
export const localLlmPromptsListHandler = handlers.promptsList;
export const localLlmPromptsSaveHandler = handlers.promptsSave;
export const localLlmPromptsDeleteHandler = handlers.promptsDelete;
export const localLlmPromptsUsedHandler = handlers.promptsUsed;
export const localLlmPromptsImportHandler = handlers.promptsImport;
export const localLlmPromptsExportHandler = handlers.promptsExport;

// 评审模型
export const localLlmJudgeStartHandler = handlers.judgeStart;
export const localLlmJudgeStopHandler = handlers.judgeStop;
export const localLlmJudgeActiveHandler = handlers.judgeActive;
export const localLlmJudgeVerdictsHandler = handlers.judgeVerdicts;

// 写作基准（wbench）
export const localLlmWbenchListHandler = handlers.wbenchList;
export const localLlmWbenchGetHandler = handlers.wbenchGet;
export const localLlmWbenchSaveHandler = handlers.wbenchSave;
export const localLlmWbenchDeleteHandler = handlers.wbenchDelete;
export const localLlmWbenchPromptsHandler = handlers.wbenchPrompts;
export const localLlmWbenchSavePromptsHandler = handlers.wbenchSavePrompts;
export const localLlmWbenchStartHandler = handlers.wbenchStart;
export const localLlmWbenchStopHandler = handlers.wbenchStop;

// 本地 API 服务器
export const localLlmApiServerStatusHandler = handlers.apiServerStatus;
export const localLlmApiServerLogsHandler = handlers.apiServerLogs;
export const localLlmApiServerSettingsGetHandler = handlers.apiServerSettingsGet;
export const localLlmApiServerSettingsSaveHandler = handlers.apiServerSettingsSave;
export const localLlmApiServerStartHandler = handlers.apiServerStart;
export const localLlmApiServerStopHandler = handlers.apiServerStop;

// OpenRouter 云模型
export const localLlmCloudStateHandler = handlers.cloudState;
export const localLlmCloudSetKeyHandler = handlers.cloudSetKey;
export const localLlmCloudCheckKeyHandler = handlers.cloudCheckKey;
export const localLlmCloudCatalogHandler = handlers.cloudCatalog;
export const localLlmCloudAddModelHandler = handlers.cloudAddModel;
export const localLlmCloudUpdateModelHandler = handlers.cloudUpdateModel;
export const localLlmCloudRemoveModelHandler = handlers.cloudRemoveModel;
export const localLlmCloudSetOptionsHandler = handlers.cloudSetOptions;

// OpenRouter 云模型对话
export const localLlmCloudChatHandler = handlers.cloudChat;

// 语音
export const localLlmVoiceStatusHandler = handlers.voiceStatus;
export const localLlmVoiceTranscribeHandler = handlers.voiceTranscribe;
export const localLlmVoiceSpeakHandler = handlers.voiceSpeak;
export const localLlmVoiceStopSpeakingHandler = handlers.voiceStopSpeaking;
export const localLlmVoiceGetHandler = handlers.voiceGet;
export const localLlmVoiceCancelGetHandler = handlers.voiceCancelGet;
export const localLlmVoiceSettingsGetHandler = handlers.voiceSettingsGet;
export const localLlmVoiceSettingsSaveHandler = handlers.voiceSettingsSave;

// 文档 RAG
export const localLlmRagListHandler = handlers.ragList;
export const localLlmRagAddHandler = handlers.ragAdd;
export const localLlmRagRemoveHandler = handlers.ragRemove;
export const localLlmRagReindexHandler = handlers.ragReindex;
export const localLlmRagSearchHandler = handlers.ragSearch;
export const localLlmRagSettingsGetHandler = handlers.ragSettingsGet;
export const localLlmRagSettingsSaveHandler = handlers.ragSettingsSave;

// PDF 读取
export const localLlmPdfReadHandler = handlers.pdfRead;

// Python 沙箱工具
export const localLlmPythonSettingsGetHandler = handlers.pythonSettingsGet;
export const localLlmPythonSettingsSaveHandler = handlers.pythonSettingsSave;
export const localLlmPythonRunHandler = handlers.pythonRun;

// 手机访问
export const localLlmPhoneStatusHandler = handlers.phoneStatus;
export const localLlmPhoneSetEnabledHandler = handlers.phoneSetEnabled;
export const localLlmPhonePairingHandler = handlers.phonePairing;
export const localLlmPhoneNewTokenHandler = handlers.phoneNewToken;
export const localLlmPhoneDisconnectHandler = handlers.phoneDisconnect;

// vast.ai 租用
export const localLlmVastStatusHandler = handlers.vastStatus;
export const localLlmVastSetKeyHandler = handlers.vastSetKey;
export const localLlmVastOffersHandler = handlers.vastOffers;
export const localLlmVastInstancesHandler = handlers.vastInstances;
export const localLlmVastInstanceActionHandler = handlers.vastInstanceAction;
export const localLlmVastMachinesHandler = handlers.vastMachines;
export const localLlmVastMarkMachineHandler = handlers.vastMarkMachine;
export const localLlmVastUnmarkMachineHandler = handlers.vastUnmarkMachine;

// 写作训练记录
export const localLlmWritingRecordsInfoHandler = handlers.writingRecordsInfo;
export const localLlmWritingRecordsExportHandler = handlers.writingRecordsExport;
export const localLlmWritingRecordsClearHandler = handlers.writingRecordsClear;

// Office 文本读取
export const localLlmOfficeReadHandler = handlers.officeRead;

// 设定条目辅助
export const localLlmWritingAssistHandler = handlers.writingAssist;

// vast.ai 租用
export const localLlmVastRentHandler = handlers.vastRent;
export const localLlmVastRentalsHandler = handlers.vastRentals;
export const localLlmVastAttachHandler = handlers.vastAttach;
export const localLlmVastDetachHandler = handlers.vastDetach;

// 租用实例探测
export const localLlmRemoteProbeHandler = handlers.remoteProbe;
export const localLlmRemoteForgetHostkeyHandler = handlers.remoteForgetHostkey;

// 租用实例后台操作
export const localLlmRemoteOpsStartHandler = handlers.remoteOpsStart;
export const localLlmRemoteOpsStatusHandler = handlers.remoteOpsStatus;

// 租用实例隧道
export const localLlmRemoteTunnelOpenHandler = handlers.remoteTunnelOpen;
export const localLlmRemoteTunnelCloseHandler = handlers.remoteTunnelClose;
export const localLlmRemoteTunnelListHandler = handlers.remoteTunnelList;

// 实例模型文件
export const localLlmRemoteModelFilesHandler = handlers.remoteModelFiles;

// 幕规划
export const localLlmWritingGuidedPlanActsHandler = handlers.writingGuidedPlanActs;
