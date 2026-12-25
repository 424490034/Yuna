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
} from '../../server/ai/sessions';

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
import AIKnowledgeMountListFunc from '../../server/ai/knowledge/mountList';
import AIKnowledgeMountSaveFunc from '../../server/ai/knowledge/mountSave';
import AIKnowledgeMountDeleteFunc from '../../server/ai/knowledge/mountDelete';
import AIKnowledgeSettingsFunc from '../../server/ai/knowledge/settings';
import AIKnowledgeWritebackCandidateListFunc from '../../server/ai/knowledge/writebackCandidateList';
import AIKnowledgeWritebackCandidateReviewFunc from '../../server/ai/knowledge/writebackCandidateReview';
import AIKnowledgeWritebackJobListFunc from '../../server/ai/knowledge/writebackJobList';
import AIKnowledgeWritebackJobRetryFunc from '../../server/ai/knowledge/writebackJobRetry';
import * as AIKnowledgeGroupFunc from '../../server/ai/knowledge/group';

import AIKnowledgeVectorModelListFunc from '../../server/ai/knowledge/vectorModel/list';
import AIKnowledgeVectorModelCreateFunc from '../../server/ai/knowledge/vectorModel/create';
import AIKnowledgeVectorModelEditFunc from '../../server/ai/knowledge/vectorModel/edit';
import AIKnowledgeVectorModelDelFunc from '../../server/ai/knowledge/vectorModel/del';
import AIKnowledgeVectorModelTestFunc from '../../server/ai/knowledge/vectorModel/test';

import AIAudioTTSFunc from '../../server/ai/audio/tts';
import AIAudioSTTFunc from '../../server/ai/audio/stt';
import AIAudioSTTEndpointFunc from '../../server/ai/audio/sttEndpoint';
import AIAudioSTTPreviewFunc from '../../server/ai/audio/sttPreview';
import DshSpeechFunc, { dshSpeechPrepare, dshSpeechCancel } from '../../server/ai/audio/dshSpeech';

import PetDesktopStatusFunc from '../../server/ai/petDesktop/status';
import PetDesktopCloseFunc from '../../server/ai/petDesktop/close';
import PetDesktopOpenSettingsFunc from '../../server/ai/petDesktop/openSettings';
import PetDesktopUsageReportFunc from '../../server/ai/petDesktop/usageReport';
import PetDesktopOpenFunc from '../../server/ai/petDesktop/open';
import PetDesktopShowFunc from '../../server/ai/petDesktop/show';
import PetDesktopHideFunc from '../../server/ai/petDesktop/hide';
import PetDesktopBoundsSetFunc from '../../server/ai/petDesktop/boundsSet';
import PetDesktopFocusThreadFunc from '../../server/ai/petDesktop/focusThread';
import PetDesktopVoiceStatusFunc from '../../server/ai/petDesktop/voiceStatus';
import PetSettingsUpdateFunc from '../../server/ai/petDesktop/settings';
import PetChatMemoryRpcFunc from '../../server/ai/petDesktop/petChatMemoryRpc';
import petAssetFile from '../../server/ai/petDesktop/petAssets';
import petMemeFile from '../../server/ai/petDesktop/petMemes';
import petAvatarFile from '../../server/ai/petDesktop/petAvatar';
import PetEnvironmentFunc from '../../server/ai/petDesktop/petEnvironment';
import PetAttachmentRpcFunc from '../../server/ai/petDesktop/petAttachmentRpc';
import PetTodosRpcFunc from '../../server/ai/petDesktop/petTodosRpc';
import PetApiStateRpcFunc from '../../server/ai/petDesktop/petApiStateRpc';
import PetApiSayRpcFunc from '../../server/ai/petDesktop/petApiSayRpc';
import PetApiChatRpcFunc, {
  handleChatMemory as PetApiChatMemoryFunc,
} from '../../server/ai/petDesktop/petApiChatRpc';
import PetApiMotionRpcFunc from '../../server/ai/petDesktop/petApiMotionRpc';
import PetApiState2RpcFunc from '../../server/ai/petDesktop/petApiState2Rpc';
import PetApiMenuRpcFunc from '../../server/ai/petDesktop/petApiMenuRpc';
import PetApiLockRpcFunc from '../../server/ai/petDesktop/petApiLockRpc';
import PetPackMarketRpcFunc from '../../server/ai/petDesktop/petPackMarketRpc';

import * as LocalModelFunc from '../../server/ai/localModel';
import * as LocalModelPackFunc from '../../server/ai/localModelPack';
import GptSovitsAction from '../../server/ai/gptsovitsAction';
import * as FileeFunc from '../../server/filee';
import * as FileProcessingFunc from '../../server/ai/fileProcessing';
import * as WebSearchFunc from '../../server/ai/webSearch';
import * as CodeCliFunc from '../../server/ai/codeCli';
import AIApprovalPolicyManageFunc from '../../server/ai/approvalPolicy';
import ModelAccountFunc from '../../server/ai/ompProvider';
import { NodeIPCServerUrl } from '../../consts/router';

export default {
  [NodeIPCServerUrl.AIAudioTTS]: AIAudioTTSFunc,
  [NodeIPCServerUrl.AIAudioSTT]: AIAudioSTTFunc,
  [NodeIPCServerUrl.AIAudioSTTEndpoint]: AIAudioSTTEndpointFunc,
  [NodeIPCServerUrl.AIAudioSTTPreview]: AIAudioSTTPreviewFunc,
  [NodeIPCServerUrl.AIAudioDshSpeechStatus]: DshSpeechFunc,
  [NodeIPCServerUrl.AIAudioDshSpeechPrepare]: dshSpeechPrepare,
  [NodeIPCServerUrl.AIAudioDshSpeechCancel]: dshSpeechCancel,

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
  [NodeIPCServerUrl.AIKnowledgeMountList]: AIKnowledgeMountListFunc,
  [NodeIPCServerUrl.AIKnowledgeMountSave]: AIKnowledgeMountSaveFunc,
  [NodeIPCServerUrl.AIKnowledgeMountDelete]: AIKnowledgeMountDeleteFunc,
  [NodeIPCServerUrl.AIKnowledgeSettings]: AIKnowledgeSettingsFunc,
  [NodeIPCServerUrl.AIKnowledgeWritebackCandidateList]: AIKnowledgeWritebackCandidateListFunc,
  [NodeIPCServerUrl.AIKnowledgeWritebackCandidateReview]: AIKnowledgeWritebackCandidateReviewFunc,
  [NodeIPCServerUrl.AIKnowledgeWritebackJobList]: AIKnowledgeWritebackJobListFunc,
  [NodeIPCServerUrl.AIKnowledgeWritebackJobRetry]: AIKnowledgeWritebackJobRetryFunc,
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

  // 桌宠窗口管理
  [NodeIPCServerUrl.PetDesktopStatus]: PetDesktopStatusFunc,
  [NodeIPCServerUrl.PetDesktopOpen]: PetDesktopOpenFunc,
  [NodeIPCServerUrl.PetDesktopShow]: PetDesktopShowFunc,
  [NodeIPCServerUrl.PetDesktopHide]: PetDesktopHideFunc,
  [NodeIPCServerUrl.PetDesktopClose]: PetDesktopCloseFunc,
  [NodeIPCServerUrl.PetDesktopBoundsSet]: PetDesktopBoundsSetFunc,
  [NodeIPCServerUrl.PetDesktopFocusThread]: PetDesktopFocusThreadFunc,
  [NodeIPCServerUrl.PetDesktopOpenSettings]: PetDesktopOpenSettingsFunc,
  [NodeIPCServerUrl.PetDesktopVoiceStatus]: PetDesktopVoiceStatusFunc,
  [NodeIPCServerUrl.PetDesktopUsageReport]: PetDesktopUsageReportFunc,
  [NodeIPCServerUrl.PetSettingsUpdate]: PetSettingsUpdateFunc,
  // info 桌宠对话记忆读写删（POST；轮次成对删除/残留清理/专属线程映射）
  [NodeIPCServerUrl.PetChatMemory]: PetChatMemoryRpcFunc,
  // info 桌宠环境天气（城市 + 实况，30 分钟缓存，fresh 强刷）
  [NodeIPCServerUrl.PetApiEnvironment]: PetEnvironmentFunc,
  // info 桌宠图片附件保存/删除/解析（sha256 命名的本机落盘引用）
  [NodeIPCServerUrl.PetAttachment]: PetAttachmentRpcFunc,
  // info 桌宠待办 CRUD（POST；落盘 userData/pet-todos，渲染层轮询提醒）
  [NodeIPCServerUrl.PetTodos]: PetTodosRpcFunc,
  // info 桌宠对外 API 状态长轮询（POST；叶子化状态 + since 计数器）
  [NodeIPCServerUrl.PetApiState]: PetApiStateRpcFunc,
  // info 桌宠对外 API 说话通道（whisper / broadcast / bubble-clear）
  [NodeIPCServerUrl.PetApiSay]: PetApiSayRpcFunc,
  // info 桌宠对外 API 对话通道（send / read / delete / clear）
  [NodeIPCServerUrl.PetApiChat]: PetApiChatRpcFunc,
  // info 桌宠对外 API 记忆残留（residual / residual-clear）
  [NodeIPCServerUrl.PetApiChatMemory]: PetApiChatMemoryFunc,
  // info 桌宠对外 API 动作与位置（anim / playback / position / throw）
  [NodeIPCServerUrl.PetApiMotion]: PetApiMotionRpcFunc,
  // info 桌宠对外 API 睡眠与外部数据（sleep/wake/work-status/balance/environment/focus-session/reload）
  [NodeIPCServerUrl.PetApiState2]: PetApiState2RpcFunc,
  // info 桌宠对外 API 第三方菜单（item 注册 / events 读取即消费）
  [NodeIPCServerUrl.PetApiMenu]: PetApiMenuRpcFunc,
  // info 桌宠对外 API 占用锁（acquire / release / status）
  [NodeIPCServerUrl.PetApiLock]: PetApiLockRpcFunc,
  [NodeIPCServerUrl.PetPackMarket]: PetPackMarketRpcFunc,
  // info 桌宠皮肤素材静态路由（GET）
  [NodeIPCServerUrl.PetAssetFile]: petAssetFile,
  // info 桌宠表情贴纸静态路由（GET）
  [NodeIPCServerUrl.PetMemeFile]: petMemeFile,
  [NodeIPCServerUrl.PetAvatarFile]: petAvatarFile,

  // 本地模型管理
  [NodeIPCServerUrl.LocalModelStatus]: LocalModelFunc.status,
  [NodeIPCServerUrl.LocalModelDownload]: LocalModelFunc.download,
  [NodeIPCServerUrl.LocalModelCancel]: LocalModelFunc.cancel,
  [NodeIPCServerUrl.LocalModelRemove]: LocalModelFunc.remove,
  [NodeIPCServerUrl.LocalModelSettingsGet]: LocalModelFunc.settingsGet,
  [NodeIPCServerUrl.LocalModelSettingsSave]: LocalModelFunc.settingsSave,
  [NodeIPCServerUrl.LocalModelReset]: LocalModelFunc.reset,
  [NodeIPCServerUrl.LocalModelImport]: LocalModelFunc.importModel,
  [NodeIPCServerUrl.LocalModelClearExternal]: LocalModelFunc.clearExternalModelStatus,
  [NodeIPCServerUrl.LocalModelPackStatus]: LocalModelPackFunc.packStatus,
  [NodeIPCServerUrl.LocalModelPackImport]: LocalModelPackFunc.packImport,
  [NodeIPCServerUrl.LocalModelPackClear]: LocalModelPackFunc.packClear,
  [NodeIPCServerUrl.GptSovitsAction]: GptSovitsAction,

  // Filee 文件转换管理
  [NodeIPCServerUrl.FileeCliStatus]: FileeFunc.cliStatus,
  [NodeIPCServerUrl.FileeCliDownload]: FileeFunc.cliDownload,
  [NodeIPCServerUrl.FileeCliCancelDownload]: FileeFunc.cliCancelDownload,
  [NodeIPCServerUrl.FileeCliRemove]: FileeFunc.cliRemove,
  [NodeIPCServerUrl.FileeConvert]: FileeFunc.convert,
  [NodeIPCServerUrl.FileeTaskStatus]: FileeFunc.taskStatus,
  [NodeIPCServerUrl.FileeTaskList]: FileeFunc.taskList,
  [NodeIPCServerUrl.FileeTaskCancel]: FileeFunc.taskCancel,
  [NodeIPCServerUrl.FileeWatch]: FileeFunc.watch,
  [NodeIPCServerUrl.FileeSettingsGet]: FileeFunc.settingsGet,
  [NodeIPCServerUrl.FileeSettingsSave]: FileeFunc.settingsSave,
  [NodeIPCServerUrl.FileeFormats]: FileeFunc.formats,
  [NodeIPCServerUrl.FileeEngines]: FileeFunc.engines,
  [NodeIPCServerUrl.FileeEngineInstall]: FileeFunc.engineInstall,
  [NodeIPCServerUrl.FileeEngineRemove]: FileeFunc.engineRemove,
  [NodeIPCServerUrl.FileeEngineCancel]: FileeFunc.engineCancel,
  [NodeIPCServerUrl.FileeReveal]: FileeFunc.reveal,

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

  // info 联网搜索配置
  [NodeIPCServerUrl.WebSearchGetConfig]: WebSearchFunc.getConfigHandler,
  [NodeIPCServerUrl.WebSearchSaveConfig]: WebSearchFunc.saveConfigHandler,
  // info 联网搜索源连接测试
  [NodeIPCServerUrl.WebSearchTestProvider]: WebSearchFunc.testProviderHandler,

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

  // info Model account 新增 Provider 账户/目录 RPC
  [NodeIPCServerUrl.AiModelAccount]: ModelAccountFunc,

  // info 工具审批策略管理（始终允许工具持久化）
  [NodeIPCServerUrl.AIApprovalPolicyManage]: AIApprovalPolicyManageFunc,
};
