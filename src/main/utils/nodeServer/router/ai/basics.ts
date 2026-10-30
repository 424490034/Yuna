import AIControlQueryFunc from '../../server/ai/control/query';
import AIControlEditFunc from '../../server/ai/control/edit';

import OpenClawControlQueryFunc from '../../server/ai/openclawControl/query';
import OpenClawControlEditFunc from '../../server/ai/openclawControl/edit';

import {
  listSessions as AISessionsListFunc,
  getSession as AISessionsGetFunc,
  createSession as AISessionsCreateFunc,
  renameSession as AISessionsRenameFunc,
  clearSession as AISessionsClearFunc,
  clearAllSessions as AISessionsClearAllFunc,
  getSessionTraceId as AISessionsGetTraceIdFunc,
} from '../../server/ai/sessions';

import * as AIMediaImageFunc from '../../server/ai/media/image';
import * as AIMediaVideoFunc from '../../server/ai/media/video';
import * as AIMediaMusicFunc from '../../server/ai/media/music';

import AIKnowledgeCreateFunc from '../../server/ai/knowledge/create';
import AIKnowledgeListFunc from '../../server/ai/knowledge/list';
import AIKnowledgeDetailFunc from '../../server/ai/knowledge/detail';
import AIKnowledgeEditFunc from '../../server/ai/knowledge/edit';
import AIKnowledgeDelFunc from '../../server/ai/knowledge/del';
import AIKnowledgeItemListFunc from '../../server/ai/knowledge/itemList';
import AIKnowledgeItemSearchFunc from '../../server/ai/knowledge/itemSearch';
import AIKnowledgeChunkListFunc from '../../server/ai/knowledge/chunkList';
import AIKnowledgeReindexFunc from '../../server/ai/knowledge/reindex';
import AIKnowledgeItemStatsFunc from '../../server/ai/knowledge/itemStats';
import AIKnowledgeItemAddFunc from '../../server/ai/knowledge/itemAdd';
import AIKnowledgeItemAddFileFunc from '../../server/ai/knowledge/itemAddFile';
import AIKnowledgeScanDirectoryFunc from '../../server/ai/knowledge/scanDirectory';
import AIKnowledgeItemDelFunc from '../../server/ai/knowledge/itemDel';
import AIKnowledgeItemBatchDelFunc from '../../server/ai/knowledge/itemBatchDel';
import AIKnowledgeItemBatchReindexFunc from '../../server/ai/knowledge/itemBatchReindex';
import AIKnowledgeRestoreFunc from '../../server/ai/knowledge/restore';
import AIKnowledgeConflictDetectFunc from '../../server/ai/knowledge/conflictDetect';
import AIKnowledgeSearchFunc from '../../server/ai/knowledge/search';
import AIKnowledgeProgressFunc from '../../server/ai/knowledge/progress';
import AIKnowledgeItemProgressFunc from '../../server/ai/knowledge/itemProgress';
import AIKnowledgeOcrFunc from '../../server/ai/knowledge/ocr';
import AIKnowledgeHealthFunc from '../../server/ai/knowledge/health';
import * as AIKnowledgeGroupFunc from '../../server/ai/knowledge/group';

import AIKnowledgeVectorModelListFunc from '../../server/ai/knowledge/vectorModel/list';
import AIKnowledgeVectorModelCreateFunc from '../../server/ai/knowledge/vectorModel/create';
import AIKnowledgeVectorModelEditFunc from '../../server/ai/knowledge/vectorModel/edit';
import AIKnowledgeVectorModelDelFunc from '../../server/ai/knowledge/vectorModel/del';
import AIKnowledgeVectorModelTestFunc from '../../server/ai/knowledge/vectorModel/test';

import * as AIKKFunc from '../../server/ai/aiKK';

import AIAudioTTSFunc from '../../server/ai/audio/tts';
import AIAudioSTTFunc from '../../server/ai/audio/stt';
import AIAudioSTTEndpointFunc from '../../server/ai/audio/sttEndpoint';
import AIAudioEnhancePromptFunc from '../../server/ai/audio/enhancePrompt';

import AIImageEnhancePromptFunc from '../../server/ai/image/enhancePrompt';
import AIImageOpenAIGenerateFunc from '../../server/ai/image/openai/generate';
import AIImageMidjourneyImagineFunc from '../../server/ai/image/midjourney/imagine';
import AIImageMidjourneyActionFunc from '../../server/ai/image/midjourney/action';
import AIImageMidjourneyBlendFunc from '../../server/ai/image/midjourney/blend';
import AIImageMidjourneyDescribeFunc from '../../server/ai/image/midjourney/describe';
import AIImageMidjourneyGetTaskFunc from '../../server/ai/image/midjourney/getTask';
import AIImageFluxGenerateFunc from '../../server/ai/image/flux/generate';
import AIImageFluxGetTaskFunc from '../../server/ai/image/flux/getTask';
import AIImageSeedreamGenerateFunc from '../../server/ai/image/seedream/generate';
import AIImageSeedreamGetTaskFunc from '../../server/ai/image/seedream/getTask';

import AIVideoEnhancePromptFunc from '../../server/ai/video/enhancePrompt';
import AIVideoSoraGenerateFunc from '../../server/ai/video/sora/generate';
import AIVideoKlingText2VideoFunc from '../../server/ai/video/kling/text2video';
import AIVideoKlingImage2VideoFunc from '../../server/ai/video/kling/image2video';
import AIVideoKlingGetTaskFunc from '../../server/ai/video/kling/getTask';
import AIVideoVeoGenerateFunc from '../../server/ai/video/veo/generate';
import AIVideoVeoGetTaskFunc from '../../server/ai/video/veo/getTask';
import AIVideoSeedanceGenerateFunc from '../../server/ai/video/seedance/generate';
import AIVideoSeedanceGetTaskFunc from '../../server/ai/video/seedance/getTask';

import AIMusicSunoGenerateMusicFunc from '../../server/ai/music/suno/generateMusic';
import AIMusicSunoGenerateLyricsFunc from '../../server/ai/music/suno/generateLyrics';
import AIMusicSunoUploadAudioFunc from '../../server/ai/music/suno/uploadAudio';
import AIMusicSunoConcatMusicFunc from '../../server/ai/music/suno/concatMusic';
import AIMusicSunoGetTaskFunc from '../../server/ai/music/suno/getTask';
import AIMusicSunoGetFeedFunc from '../../server/ai/music/suno/getFeed';
import AIMusicSunoFetchTasksFunc from '../../server/ai/music/suno/fetchTasks';

import AISubagentRouter from './subagent';
import AIFeatureAgentRouter from './featureAgent';
import AIStreamRouter from './stream';

import * as LocalModelFunc from '../../server/ai/localModel';
import * as FileProcessingFunc from '../../server/ai/fileProcessing';
import * as WebSearchFunc from '../../server/ai/webSearch';
import * as ScheduledTaskFunc from '../../server/ai/scheduledTask';
import * as CodeCliFunc from '../../server/ai/codeCli';
import AIApprovalPolicyManageFunc from '../../server/ai/approvalPolicy';
import {
  prewarmAgentSession as AIAgentSessionPrewarmFunc,
  closeAgentSessionWarm as AIAgentSessionCloseWarmFunc,
} from '../../server/ai/agentSession';
import {
  beginAgentSessionTurn as AIAgentSessionBeginTurnFunc,
  enqueueAgentSessionUserMessage as AIAgentSessionEnqueueUserMessageFunc,
  dispatchAgentSessionApproval as AIAgentSessionDispatchApprovalFunc,
  markAgentSessionTurnTerminal as AIAgentSessionMarkTurnTerminalFunc,
  closeAgentSession as AIAgentSessionCloseSessionFunc,
  resolveAgentSession as AIAgentSessionResolveFunc,
} from '../../server/ai/agentSessionTurn';
// info Agent Session SSE 流式 chunk 端点已废弃
// info 改用 StreamManager 统一流式入口（AIStreamOpen），路由注册已移除
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  [NodeIPCServerUrl.AIAudioTTS]: AIAudioTTSFunc,
  [NodeIPCServerUrl.AIAudioSTT]: AIAudioSTTFunc,
  [NodeIPCServerUrl.AIAudioSTTEndpoint]: AIAudioSTTEndpointFunc,
  [NodeIPCServerUrl.AIAudioEnhancePrompt]: AIAudioEnhancePromptFunc,

  [NodeIPCServerUrl.AIImageEnhancePrompt]: AIImageEnhancePromptFunc,
  [NodeIPCServerUrl.AIImageOpenAIGenerate]: AIImageOpenAIGenerateFunc,
  [NodeIPCServerUrl.AIImageMidjourneyImagine]: AIImageMidjourneyImagineFunc,
  [NodeIPCServerUrl.AIImageMidjourneyAction]: AIImageMidjourneyActionFunc,
  [NodeIPCServerUrl.AIImageMidjourneyBlend]: AIImageMidjourneyBlendFunc,
  [NodeIPCServerUrl.AIImageMidjourneyDescribe]: AIImageMidjourneyDescribeFunc,
  [NodeIPCServerUrl.AIImageMidjourneyGetTask]: AIImageMidjourneyGetTaskFunc,
  [NodeIPCServerUrl.AIImageFluxGenerate]: AIImageFluxGenerateFunc,
  [NodeIPCServerUrl.AIImageFluxGetTask]: AIImageFluxGetTaskFunc,
  [NodeIPCServerUrl.AIImageSeedreamGenerate]: AIImageSeedreamGenerateFunc,
  [NodeIPCServerUrl.AIImageSeedreamGetTask]: AIImageSeedreamGetTaskFunc,

  [NodeIPCServerUrl.AIVideoEnhancePrompt]: AIVideoEnhancePromptFunc,
  [NodeIPCServerUrl.AIVideoSoraGenerate]: AIVideoSoraGenerateFunc,
  [NodeIPCServerUrl.AIVideoKlingText2Video]: AIVideoKlingText2VideoFunc,
  [NodeIPCServerUrl.AIVideoKlingImage2Video]: AIVideoKlingImage2VideoFunc,
  [NodeIPCServerUrl.AIVideoKlingGetTask]: AIVideoKlingGetTaskFunc,
  [NodeIPCServerUrl.AIVideoVeoGenerate]: AIVideoVeoGenerateFunc,
  [NodeIPCServerUrl.AIVideoVeoGetTask]: AIVideoVeoGetTaskFunc,
  [NodeIPCServerUrl.AIVideoSeedanceGenerate]: AIVideoSeedanceGenerateFunc,
  [NodeIPCServerUrl.AIVideoSeedanceGetTask]: AIVideoSeedanceGetTaskFunc,

  [NodeIPCServerUrl.AIMusicSunoGenerateMusic]: AIMusicSunoGenerateMusicFunc,
  [NodeIPCServerUrl.AIMusicSunoGenerateLyrics]: AIMusicSunoGenerateLyricsFunc,
  [NodeIPCServerUrl.AIMusicSunoUploadAudio]: AIMusicSunoUploadAudioFunc,
  [NodeIPCServerUrl.AIMusicSunoConcatMusic]: AIMusicSunoConcatMusicFunc,
  [NodeIPCServerUrl.AIMusicSunoGetTask]: AIMusicSunoGetTaskFunc,
  [NodeIPCServerUrl.AIMusicSunoGetFeed]: AIMusicSunoGetFeedFunc,
  [NodeIPCServerUrl.AIMusicSunoFetchTasks]: AIMusicSunoFetchTasksFunc,

  [NodeIPCServerUrl.AIControlQuery]: AIControlQueryFunc,
  [NodeIPCServerUrl.AIControlEdit]: AIControlEditFunc,

  [NodeIPCServerUrl.OpenClawControlQuery]: OpenClawControlQueryFunc,
  [NodeIPCServerUrl.OpenClawControlEdit]: OpenClawControlEditFunc,

  [NodeIPCServerUrl.AISessionsList]: AISessionsListFunc,
  [NodeIPCServerUrl.AISessionsGet]: AISessionsGetFunc,
  [NodeIPCServerUrl.AISessionsCreate]: AISessionsCreateFunc,
  [NodeIPCServerUrl.AISessionsRename]: AISessionsRenameFunc,
  [NodeIPCServerUrl.AISessionsClear]: AISessionsClearFunc,
  [NodeIPCServerUrl.AISessionsClearAll]: AISessionsClearAllFunc,
  [NodeIPCServerUrl.AISessionsGetTraceId]: AISessionsGetTraceIdFunc,

  [NodeIPCServerUrl.AIMediaImageActiveKeyGet]: AIMediaImageFunc.activeKeyGet,
  [NodeIPCServerUrl.AIMediaImageActiveKeySet]: AIMediaImageFunc.activeKeySet,
  [NodeIPCServerUrl.AIMediaImageConversationCreate]:
    AIMediaImageFunc.conversationCreate,
  [NodeIPCServerUrl.AIMediaImageConversationList]:
    AIMediaImageFunc.conversationList,
  [NodeIPCServerUrl.AIMediaImageConversationDetail]:
    AIMediaImageFunc.conversationDetail,
  [NodeIPCServerUrl.AIMediaImageConversationEdit]:
    AIMediaImageFunc.conversationEdit,
  [NodeIPCServerUrl.AIMediaImageConversationDel]:
    AIMediaImageFunc.conversationDel,
  [NodeIPCServerUrl.AIMediaImageMessageCreate]: AIMediaImageFunc.messageCreate,
  [NodeIPCServerUrl.AIMediaImageMessageList]: AIMediaImageFunc.messageList,
  [NodeIPCServerUrl.AIMediaImageMessageDel]: AIMediaImageFunc.messageDel,
  [NodeIPCServerUrl.AIMediaImageTaskCreate]: AIMediaImageFunc.taskCreate,
  [NodeIPCServerUrl.AIMediaImageTaskList]: AIMediaImageFunc.taskList,
  [NodeIPCServerUrl.AIMediaImageTaskDel]: AIMediaImageFunc.taskDel,

  [NodeIPCServerUrl.AIMediaVideoActiveKeyGet]: AIMediaVideoFunc.activeKeyGet,
  [NodeIPCServerUrl.AIMediaVideoActiveKeySet]: AIMediaVideoFunc.activeKeySet,
  [NodeIPCServerUrl.AIMediaVideoConversationCreate]:
    AIMediaVideoFunc.conversationCreate,
  [NodeIPCServerUrl.AIMediaVideoConversationList]:
    AIMediaVideoFunc.conversationList,
  [NodeIPCServerUrl.AIMediaVideoConversationDetail]:
    AIMediaVideoFunc.conversationDetail,
  [NodeIPCServerUrl.AIMediaVideoConversationEdit]:
    AIMediaVideoFunc.conversationEdit,
  [NodeIPCServerUrl.AIMediaVideoConversationDel]:
    AIMediaVideoFunc.conversationDel,
  [NodeIPCServerUrl.AIMediaVideoMessageCreate]: AIMediaVideoFunc.messageCreate,
  [NodeIPCServerUrl.AIMediaVideoMessageList]: AIMediaVideoFunc.messageList,
  [NodeIPCServerUrl.AIMediaVideoMessageDel]: AIMediaVideoFunc.messageDel,
  [NodeIPCServerUrl.AIMediaVideoTaskCreate]: AIMediaVideoFunc.taskCreate,
  [NodeIPCServerUrl.AIMediaVideoTaskList]: AIMediaVideoFunc.taskList,
  [NodeIPCServerUrl.AIMediaVideoTaskDel]: AIMediaVideoFunc.taskDel,

  [NodeIPCServerUrl.AIMediaMusicActiveKeyGet]: AIMediaMusicFunc.activeKeyGet,
  [NodeIPCServerUrl.AIMediaMusicActiveKeySet]: AIMediaMusicFunc.activeKeySet,
  [NodeIPCServerUrl.AIMediaMusicConversationCreate]:
    AIMediaMusicFunc.conversationCreate,
  [NodeIPCServerUrl.AIMediaMusicConversationList]:
    AIMediaMusicFunc.conversationList,
  [NodeIPCServerUrl.AIMediaMusicConversationDetail]:
    AIMediaMusicFunc.conversationDetail,
  [NodeIPCServerUrl.AIMediaMusicConversationEdit]:
    AIMediaMusicFunc.conversationEdit,
  [NodeIPCServerUrl.AIMediaMusicConversationDel]:
    AIMediaMusicFunc.conversationDel,
  [NodeIPCServerUrl.AIMediaMusicMessageCreate]: AIMediaMusicFunc.messageCreate,
  [NodeIPCServerUrl.AIMediaMusicMessageList]: AIMediaMusicFunc.messageList,
  [NodeIPCServerUrl.AIMediaMusicMessageDel]: AIMediaMusicFunc.messageDel,
  [NodeIPCServerUrl.AIMediaMusicTaskCreate]: AIMediaMusicFunc.taskCreate,
  [NodeIPCServerUrl.AIMediaMusicTaskList]: AIMediaMusicFunc.taskList,
  [NodeIPCServerUrl.AIMediaMusicTaskDel]: AIMediaMusicFunc.taskDel,

  [NodeIPCServerUrl.AIKnowledgeCreate]: AIKnowledgeCreateFunc,
  [NodeIPCServerUrl.AIKnowledgeList]: AIKnowledgeListFunc,
  [NodeIPCServerUrl.AIKnowledgeDetail]: AIKnowledgeDetailFunc,
  [NodeIPCServerUrl.AIKnowledgeEdit]: AIKnowledgeEditFunc,
  [NodeIPCServerUrl.AIKnowledgeDel]: AIKnowledgeDelFunc,
  [NodeIPCServerUrl.AIKnowledgeItemList]: AIKnowledgeItemListFunc,
  [NodeIPCServerUrl.AIKnowledgeItemSearch]: AIKnowledgeItemSearchFunc,
  [NodeIPCServerUrl.AIKnowledgeChunkList]: AIKnowledgeChunkListFunc,
  [NodeIPCServerUrl.AIKnowledgeReindex]: AIKnowledgeReindexFunc,
  [NodeIPCServerUrl.AIKnowledgeItemStats]: AIKnowledgeItemStatsFunc,
  [NodeIPCServerUrl.AIKnowledgeItemAdd]: AIKnowledgeItemAddFunc,
  [NodeIPCServerUrl.AIKnowledgeItemAddFile]: AIKnowledgeItemAddFileFunc,
  [NodeIPCServerUrl.AIKnowledgeScanDirectory]: AIKnowledgeScanDirectoryFunc,
  [NodeIPCServerUrl.AIKnowledgeItemDel]: AIKnowledgeItemDelFunc,
  [NodeIPCServerUrl.AIKnowledgeItemBatchDel]: AIKnowledgeItemBatchDelFunc,
  [NodeIPCServerUrl.AIKnowledgeItemBatchReindex]: AIKnowledgeItemBatchReindexFunc,
  [NodeIPCServerUrl.AIKnowledgeRestore]: AIKnowledgeRestoreFunc,
  [NodeIPCServerUrl.AIKnowledgeConflictDetect]: AIKnowledgeConflictDetectFunc,
  [NodeIPCServerUrl.AIKnowledgeSearch]: AIKnowledgeSearchFunc,
  [NodeIPCServerUrl.AIKnowledgeProgress]: AIKnowledgeProgressFunc,
  [NodeIPCServerUrl.AIKnowledgeItemProgress]: AIKnowledgeItemProgressFunc,
  [NodeIPCServerUrl.AIKnowledgeOcr]: AIKnowledgeOcrFunc,
  [NodeIPCServerUrl.AIKnowledgeHealth]: AIKnowledgeHealthFunc,
  [NodeIPCServerUrl.AIKnowledgeGroupCreate]: AIKnowledgeGroupFunc.createGroup,
  [NodeIPCServerUrl.AIKnowledgeGroupList]: AIKnowledgeGroupFunc.listGroup,
  [NodeIPCServerUrl.AIKnowledgeGroupRename]: AIKnowledgeGroupFunc.renameGroup,
  [NodeIPCServerUrl.AIKnowledgeGroupDelete]: AIKnowledgeGroupFunc.deleteGroup,

  // 向量模型配置管理
  [NodeIPCServerUrl.AIKnowledgeVectorModelList]: AIKnowledgeVectorModelListFunc,
  [NodeIPCServerUrl.AIKnowledgeVectorModelCreate]: AIKnowledgeVectorModelCreateFunc,
  [NodeIPCServerUrl.AIKnowledgeVectorModelEdit]: AIKnowledgeVectorModelEditFunc,
  [NodeIPCServerUrl.AIKnowledgeVectorModelDel]: AIKnowledgeVectorModelDelFunc,
  [NodeIPCServerUrl.AIKnowledgeVectorModelTest]: AIKnowledgeVectorModelTestFunc,

  // aiKK 人格系统
  [NodeIPCServerUrl.AIKKConfigGet]: AIKKFunc.configGet,
  [NodeIPCServerUrl.AIKKConfigSet]: AIKKFunc.configSet,
  [NodeIPCServerUrl.AIKKConfigReset]: AIKKFunc.configReset,
  [NodeIPCServerUrl.AIKKPersonalityOptions]: AIKKFunc.personalityOptions,
  [NodeIPCServerUrl.AIKKPersonalityTemplate]: AIKKFunc.personalityTemplate,
  [NodeIPCServerUrl.AIKKFilesExisting]: AIKKFunc.filesExisting,
  [NodeIPCServerUrl.AIKKFilesGenerate]: AIKKFunc.filesGenerate,
  [NodeIPCServerUrl.AIKKDeployCheck]: AIKKFunc.deployCheck,
  [NodeIPCServerUrl.AIKKDeployExecute]: AIKKFunc.deployExecute,
  // aiKK 聊天通信
  [NodeIPCServerUrl.AIKKChatSend]: AIKKFunc.chatSend,
  [NodeIPCServerUrl.AIKKChatHistory]: AIKKFunc.chatHistory,
  [NodeIPCServerUrl.AIKKChatReset]: AIKKFunc.chatReset,
  [NodeIPCServerUrl.AIKKPetStatus]: AIKKFunc.petStatus,
  [NodeIPCServerUrl.AIKKCommunicationTest]: AIKKFunc.communicationTest,
  [NodeIPCServerUrl.AIKKDiagnosticStatus]: AIKKFunc.diagnosticStatus,
  [NodeIPCServerUrl.AIKKEventsRecent]: AIKKFunc.eventsRecent,
  [NodeIPCServerUrl.AIKKNotifyStatus]: AIKKFunc.notifyStatus,
  [NodeIPCServerUrl.AIKKNotifyReceive]: AIKKFunc.notifyReceive,
  [NodeIPCServerUrl.AIKKRecordingSessionAcquire]: AIKKFunc.recordingSessionAcquire,
  [NodeIPCServerUrl.AIKKRecordingSessionRelease]: AIKKFunc.recordingSessionRelease,
  [NodeIPCServerUrl.AIKKRecordingSessionStatus]: AIKKFunc.recordingSessionStatus,
  [NodeIPCServerUrl.AIKKRecordingSessionRenew]: AIKKFunc.recordingSessionRenew,
  [NodeIPCServerUrl.AIKKDesktopStatus]: AIKKFunc.desktopStatus,
  [NodeIPCServerUrl.AIKKDesktopOpen]: AIKKFunc.desktopOpen,
  [NodeIPCServerUrl.AIKKDesktopShow]: AIKKFunc.desktopShow,
  [NodeIPCServerUrl.AIKKDesktopHide]: AIKKFunc.desktopHide,
  [NodeIPCServerUrl.AIKKDesktopClose]: AIKKFunc.desktopClose,
  [NodeIPCServerUrl.AIKKDesktopBoundsSet]: AIKKFunc.desktopBoundsSet,
  // aiKK 语音系统
  [NodeIPCServerUrl.AIKKVoiceSpeak]: AIKKFunc.voiceSpeak,
  [NodeIPCServerUrl.AIKKVoiceToggle]: AIKKFunc.voiceToggle,
  [NodeIPCServerUrl.AIKKVoiceEngineSet]: AIKKFunc.voiceEngineSet,
  [NodeIPCServerUrl.AIKKVoiceCheck]: AIKKFunc.voiceCheck,
  [NodeIPCServerUrl.AIKKVoiceConfigGet]: AIKKFunc.voiceConfigGet,
  [NodeIPCServerUrl.AIKKVoiceConfigSet]: AIKKFunc.voiceConfigSet,
  // aiKK 语音缓存系统
  [NodeIPCServerUrl.AIKKVoiceCacheGenerate]: AIKKFunc.voiceCacheGenerate,
  [NodeIPCServerUrl.AIKKVoiceCacheList]: AIKKFunc.voiceCacheList,
  [NodeIPCServerUrl.AIKKVoiceCacheClear]: AIKKFunc.voiceCacheClear,
  [NodeIPCServerUrl.AIKKVoiceCachePhrases]: AIKKFunc.voiceCachePhrases,
  // aiKK 模型切换
  [NodeIPCServerUrl.AIKKModelCurrent]: AIKKFunc.modelCurrent,
  [NodeIPCServerUrl.AIKKModelSwitch]: AIKKFunc.modelSwitch,
  [NodeIPCServerUrl.AIKKModelNext]: AIKKFunc.modelNext,
  [NodeIPCServerUrl.AIKKModelList]: AIKKFunc.modelList,
  // aiKK 截图
  [NodeIPCServerUrl.AIKKScreenshot]: AIKKFunc.screenshot,
  // F38 子智能体管理
  ...AISubagentRouter,
  ...AIFeatureAgentRouter,

  // 本地模型管理
  [NodeIPCServerUrl.LocalModelStatus]: LocalModelFunc.status,
  [NodeIPCServerUrl.LocalModelDownload]: LocalModelFunc.download,
  [NodeIPCServerUrl.LocalModelCancel]: LocalModelFunc.cancel,
  [NodeIPCServerUrl.LocalModelRemove]: LocalModelFunc.remove,

  // 文件处理器配置
  [NodeIPCServerUrl.FileProcessorSetDefault]: FileProcessingFunc.setDefault,
  [NodeIPCServerUrl.FileProcessorDocumentToMarkdown]: FileProcessingFunc.documentToMarkdown,
  [NodeIPCServerUrl.FileProcessorCheckAvailability]: FileProcessingFunc.checkAvailability,
  [NodeIPCServerUrl.FileProcessorListCapabilities]: FileProcessingFunc.listCapabilities,

  // 文件处理器作业管理
  [NodeIPCServerUrl.FileProcessorStartJob]: FileProcessingFunc.startJob,
  [NodeIPCServerUrl.FileProcessorGetJobStatus]: FileProcessingFunc.getJobStatus,
  [NodeIPCServerUrl.FileProcessorCancelJob]: FileProcessingFunc.cancelJob,
  [NodeIPCServerUrl.FileProcessorListJobs]: FileProcessingFunc.listJobs,

  // 文件处理器覆盖层配置
  [NodeIPCServerUrl.FileProcessorGetOverrides]: FileProcessingFunc.getOverrides,
  [NodeIPCServerUrl.FileProcessorGetProcessorOverride]: FileProcessingFunc.getProcessorOverride,
  [NodeIPCServerUrl.FileProcessorUpdateProcessorOverride]: FileProcessingFunc.updateProcessorOverride,
  [NodeIPCServerUrl.FileProcessorUpdateApiKeys]: FileProcessingFunc.updateApiKeys,
  [NodeIPCServerUrl.FileProcessorUpdateCapabilityOverride]: FileProcessingFunc.updateCapabilityOverride,
  [NodeIPCServerUrl.FileProcessorUpdateOptions]: FileProcessingFunc.updateOptions,
  [NodeIPCServerUrl.FileProcessorGetMergedConfig]: FileProcessingFunc.getMergedConfig,
  [NodeIPCServerUrl.FileProcessorGetAvailableProcessors]: FileProcessingFunc.getAvailableProcessors,

  // OCR 执行
  [NodeIPCServerUrl.OcrProcess]: FileProcessingFunc.ocrProcess,

  // 聊天附件 OCR（带缓存）
  [NodeIPCServerUrl.OcrProcessChat]: FileProcessingFunc.ocrProcessChat,

  // Agent Session 预热连接
  [NodeIPCServerUrl.AIAgentSessionPrewarm]: AIAgentSessionPrewarmFunc,
  // Agent Session 关闭预热连接
  [NodeIPCServerUrl.AIAgentSessionCloseWarm]: AIAgentSessionCloseWarmFunc,
  // Agent Session 开始新轮次
  [NodeIPCServerUrl.AIAgentSessionBeginTurn]: AIAgentSessionBeginTurnFunc,
  // Agent Session 中途插入用户消息（steer）
  [NodeIPCServerUrl.AIAgentSessionEnqueueUserMessage]:
    AIAgentSessionEnqueueUserMessageFunc,
  // Agent Session 派发工具审批决策
  [NodeIPCServerUrl.AIAgentSessionDispatchApproval]:
    AIAgentSessionDispatchApprovalFunc,
  // Agent Session 标记轮次结束
  [NodeIPCServerUrl.AIAgentSessionMarkTurnTerminal]:
    AIAgentSessionMarkTurnTerminalFunc,
  // info Agent Session 关闭会话
  [NodeIPCServerUrl.AIAgentSessionCloseSession]:
    AIAgentSessionCloseSessionFunc,
  // info Agent Session 解析会话 ID
  [NodeIPCServerUrl.AIAgentSessionResolve]:
    AIAgentSessionResolveFunc,

  // info 统一流式对话入口（根据 topicId 分流到 Agent Session 或 Edge AI）
  ...AIStreamRouter,

  // info 联网搜索配置
  [NodeIPCServerUrl.WebSearchGetConfig]: WebSearchFunc.getConfigHandler,
  [NodeIPCServerUrl.WebSearchSaveConfig]: WebSearchFunc.saveConfigHandler,
  // info 联网搜索源连接测试
  [NodeIPCServerUrl.WebSearchTestProvider]: WebSearchFunc.testProviderHandler,

  // info 定时任务管理
  [NodeIPCServerUrl.ScheduledTaskList]: ScheduledTaskFunc.listHandler,
  [NodeIPCServerUrl.ScheduledTaskCreate]: ScheduledTaskFunc.createHandler,
  [NodeIPCServerUrl.ScheduledTaskUpdate]: ScheduledTaskFunc.updateHandler,
  [NodeIPCServerUrl.ScheduledTaskDelete]: ScheduledTaskFunc.deleteHandler,
  [NodeIPCServerUrl.ScheduledTaskToggle]: ScheduledTaskFunc.toggleHandler,
  [NodeIPCServerUrl.ScheduledTaskTrigger]: ScheduledTaskFunc.triggerHandler,

  // info 编码 CLI 配置管理
  [NodeIPCServerUrl.CodeCliGetConfig]: CodeCliFunc.getConfigHandler,
  [NodeIPCServerUrl.CodeCliSaveConfig]: CodeCliFunc.saveConfigHandler,
  [NodeIPCServerUrl.CodeCliInstallTool]: CodeCliFunc.installToolHandler,
  [NodeIPCServerUrl.CodeCliRemoveTool]: CodeCliFunc.removeToolHandler,
  [NodeIPCServerUrl.CodeCliUpgradeTool]: CodeCliFunc.upgradeToolHandler,
  // info 编码 CLI 启动管理
  [NodeIPCServerUrl.CodeCliLaunchTool]: CodeCliFunc.launchToolHandler,
  [NodeIPCServerUrl.CodeCliGetAvailableTerminals]: CodeCliFunc.getAvailableTerminalsHandler,
  // info 编码 CLI Provider 配置解析
  [NodeIPCServerUrl.CodeCliResolveProvider]: CodeCliFunc.resolveProviderHandler,
  // info 编码 CLI 配置文件读写与清除
  [NodeIPCServerUrl.CodeCliWriteConfigFiles]: CodeCliFunc.writeConfigFilesHandler,
  [NodeIPCServerUrl.CodeCliReadConfigFiles]: CodeCliFunc.readConfigFilesHandler,
  [NodeIPCServerUrl.CodeCliClearConfig]: CodeCliFunc.clearConfigHandler,
  // info 编码 CLI 版本检测
  [NodeIPCServerUrl.CodeCliCheckVersion]: CodeCliFunc.checkVersionHandler,
  [NodeIPCServerUrl.CodeCliGetLatestVersion]: CodeCliFunc.getLatestVersionHandler,

  // info 工具审批策略管理（始终允许工具持久化）
  [NodeIPCServerUrl.AIApprovalPolicyManage]: AIApprovalPolicyManageFunc,
};
