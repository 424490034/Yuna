import { NodeIPCServerUrl } from '../../consts/router'
import ideTerminalRpc from '../../server/ideAsync/terminalRpc'
import ideMcpRpc from '../../server/ideAsync/ideMcpRpc'
import ideBrowserRpc from '../../server/ideAsync/browserRpc'
import ideBrowserRelayRpc from '../../server/ideAsync/browserRelayRpc'
import ideSettingsRpc from '../../server/ideAsync/settingsRpc'
import osaImportSourcesRpc from '../../server/ideAsync/osaImportSourcesRpc'
import osaImportRemoveRpc from '../../server/ideAsync/osaImportRemoveRpc'
import idePreferencesRpc from '../../server/ideAsync/preferencesRpc'
import ideChatRpc from '../../server/ideAsync/chatRpc'
import ideUrlCompletionRpc from '../../server/ideAsync/urlCompletionRpc'
import ideWorkspaceRpc from '../../server/ideAsync/workspaceRpc'
import ideGitRpc from '../../server/ideAsync/gitRpc'
import ideServiceRpc from '../../server/ideAsync/serviceRpc'
import ideAsyncJobRpc from '../../server/ideAsync/asyncJobRpc'
import ideStepSummaryRpc from '../../server/ideAsync/stepSummaryRpc'
import ideGoalStateRpc from '../../server/ideAsync/goalStateRpc'
// info 代理运行时观测（账户池配额 / worker 池统计）
import ideAgentRuntimeRpc from '../../server/ideAsync/agentRuntimeRpc'
import ideSessionPackRpc from '../../server/ideAsync/sessionPackRpc'
import ideShareUploadRpc from '../../server/ideAsync/shareUploadRpc'
import ideBlobBrokerRpc from '../../server/ideAsync/blobBrokerRpc'
import ideCollabRpc from '../../server/ideAsync/collabRpc'
import collabEventsHandler from '../../server/ideAsync/collabEvents'
import ideContentSearchRpc from '../../server/ideAsync/contentSearchRpc'
import {
  handleSecurityScanImport,
  handleSecurityScanCompare,
  handleSecurityScanList,
} from '../../server/ideAsync/securityScanRpc'
import idePluginRpc from '../../server/ideAsync/pluginRpc'
import idePluginFile from '../../server/ideAsync/pluginClientFile'
import idePluginCombo from '../../server/ideAsync/pluginClientCombo'
import idePluginAsset from '../../server/ideAsync/pluginClientAsset'
import ideUpdateRpc from '../../server/ideAsync/updateRpc'
import ideSettingsActionsRpc from '../../server/ideAsync/settingsActionsRpc'
import ideFeishuRpc from '../../server/ideAsync/feishuRpc'
import ideProviderOauthRpc from '../../server/ideAsync/providerOauthRpc'
import ideExtensionsRpc from '../../server/ideAsync/extensionsRpc'
import ideExtensionFile from '../../server/ideAsync/extensionsFile'
import ideWorkspaceFile from '../../server/ideAsync/workspaceFile'
import ideMediaFile from '../../server/ideAsync/mediaFile'
import ideEcosystemRpc from '../../server/ideAsync/ecosystemRpc'
import idePetSettingsRpc from '../../server/ideAsync/petSettingsRpc'
import { ideTranslateHandler } from '../../server/ideAsync/ideTranslate'
import ideVoiceSpeak, {
  ideVoiceDuck,
  ideVoiceCacheClear,
  ideVoiceCacheStats,
  ideVoiceStop,
  ideVoiceUnduck,
  ideVoiceStreamEnd,
  ideVoiceStreamPush,
  ideVoiceStreamStart,
} from '../../server/ideAsync/voiceRpc'
import {
  handleDapSessionList,
  handleDapStack,
  handleDapScopes,
  handleDapVariables,
} from '../../server/ideAsync/dapQuery'
import { handleDapAdapters } from '../../server/ideAsync/dapAdapterQuery'
import { handleDapAction } from '../../server/ideAsync/dapAction'
import { handleDapBreakpoints } from '../../server/ideAsync/dapBreakpoints'
// info 七期运行时统一 RPC（eval/webkit/专业工具/下载/启动/OVNFS/预测/小模型/聚光）
import { phase7RuntimeRoute } from '../../server/ideAsync/phase7RuntimeRpc'
// info 可观测性统一 RPC（审批记录回放 / 用量账本范围统计）
import { observabilityRoute } from '../../server/ideAsync/observabilityRpc'

export const ideAsyncRouter = {
  [NodeIPCServerUrl.IdeTerminalRpc]: ideTerminalRpc,
  [NodeIPCServerUrl.IdeMcpRpc]: ideMcpRpc,
  [NodeIPCServerUrl.IdeBrowserRpc]: ideBrowserRpc,
  [NodeIPCServerUrl.IdeBrowserRelayRpc]: ideBrowserRelayRpc,
  [NodeIPCServerUrl.IdeSettingsRpc]: ideSettingsRpc,
  // info SA 从 IDE 导入模型的数据源聚合（上游同口径账户 id + 明文 key + 模型清单）
  [NodeIPCServerUrl.IdeOsaImportSourcesRpc]: osaImportSourcesRpc,
  // info SA 删除从 IDE 导入的模型服务（宿主侧治本：清标记/投影排除 + 重写 config + 重启 osa-server）
  [NodeIPCServerUrl.IdeOsaImportRemoveRpc]: osaImportRemoveRpc,
  [NodeIPCServerUrl.IdePreferencesRpc]: idePreferencesRpc,
  [NodeIPCServerUrl.IdeChatRpc]: ideChatRpc,
  [NodeIPCServerUrl.IdeUrlCompletionRpc]: ideUrlCompletionRpc,
  [NodeIPCServerUrl.IdeWorkspaceRpc]: ideWorkspaceRpc,
  [NodeIPCServerUrl.IdeGitRpc]: ideGitRpc,
  [NodeIPCServerUrl.IdeServiceRpc]: ideServiceRpc,
  [NodeIPCServerUrl.IdeAsyncJobRpc]: ideAsyncJobRpc,
  [NodeIPCServerUrl.IdeStepSummaryRpc]: ideStepSummaryRpc,
  // info 七期运行时统一 RPC
  ...phase7RuntimeRoute,
  // info 可观测性统一 RPC
  ...observabilityRoute,
  [NodeIPCServerUrl.IdeGoalStateRpc]: ideGoalStateRpc,
  // info 代理运行时快照（账户池配额 / worker 池统计）
  [NodeIPCServerUrl.IdeAgentRuntimeRpc]: ideAgentRuntimeRpc,
  // info 会话包导出/导入与子会话树/生命周期
  [NodeIPCServerUrl.IdeSessionPackRpc]: ideSessionPackRpc,
  // info 分享密封包上传与 gist 令牌管理
  [NodeIPCServerUrl.IdeShareUploadRpc]: ideShareUploadRpc,
  // info 图像外链托管统计查询与缓存清理
  [NodeIPCServerUrl.IdeBlobBrokerRpc]: ideBlobBrokerRpc,
  // info 协作会话共享（本地房间 RPC + guest SSE 事件流）
  [NodeIPCServerUrl.IdeCollabRpc]: ideCollabRpc,
  [NodeIPCServerUrl.IdeCollabEvents]: collabEventsHandler,
  [NodeIPCServerUrl.IdeContentSearchRpc]: ideContentSearchRpc,
  [NodeIPCServerUrl.IdeSecurityScanImport]: handleSecurityScanImport,
  [NodeIPCServerUrl.IdeSecurityScanCompare]: handleSecurityScanCompare,
  [NodeIPCServerUrl.IdeSecurityScanList]: handleSecurityScanList,
  [NodeIPCServerUrl.IdePluginRpc]: idePluginRpc,
  [NodeIPCServerUrl.IdePluginFile]: idePluginFile,
  [NodeIPCServerUrl.IdePluginCombo]: idePluginCombo,
  [NodeIPCServerUrl.IdePluginAsset]: idePluginAsset,
  [NodeIPCServerUrl.IdeUpdateRpc]: ideUpdateRpc,
  [NodeIPCServerUrl.IdeSettingsActionsRpc]: ideSettingsActionsRpc,
  [NodeIPCServerUrl.IdeFeishuRpc]: ideFeishuRpc,
  [NodeIPCServerUrl.IdeProviderOauthRpc]: ideProviderOauthRpc,
  [NodeIPCServerUrl.IdeExtensionsRpc]: ideExtensionsRpc,
  [NodeIPCServerUrl.IdeExtensionFile]: ideExtensionFile,
  [NodeIPCServerUrl.IdeWorkspaceFile]: ideWorkspaceFile,
  [NodeIPCServerUrl.IdeMediaFile]: ideMediaFile,
  [NodeIPCServerUrl.IdeEcosystemRpc]: ideEcosystemRpc,
  [NodeIPCServerUrl.IdePetSettingsRpc]: idePetSettingsRpc,
  [NodeIPCServerUrl.IdeTranslate]: ideTranslateHandler,
  [NodeIPCServerUrl.IdeVoiceSpeak]: ideVoiceSpeak,
  [NodeIPCServerUrl.IdeVoiceStop]: ideVoiceStop,
  [NodeIPCServerUrl.IdeVoiceDuck]: ideVoiceDuck,
  [NodeIPCServerUrl.IdeVoiceUnduck]: ideVoiceUnduck,
  [NodeIPCServerUrl.IdeVoiceCacheStats]: ideVoiceCacheStats,
  [NodeIPCServerUrl.IdeVoiceCacheClear]: ideVoiceCacheClear,
  [NodeIPCServerUrl.IdeVoiceStreamStart]: ideVoiceStreamStart,
  [NodeIPCServerUrl.IdeVoiceStreamPush]: ideVoiceStreamPush,
  [NodeIPCServerUrl.IdeVoiceStreamEnd]: ideVoiceStreamEnd,
  // info 调试只读查询（会话列表/栈/作用域/变量/适配器清单；执行类路由不在本期范围）
  [NodeIPCServerUrl.IdeDapSessionList]: handleDapSessionList,
  [NodeIPCServerUrl.IdeDapStack]: handleDapStack,
  [NodeIPCServerUrl.IdeDapScopes]: handleDapScopes,
  [NodeIPCServerUrl.IdeDapVariables]: handleDapVariables,
  [NodeIPCServerUrl.IdeDapAdapters]: handleDapAdapters,
  // info 调试执行面与断点面（执行类动作经服务端审批；断点面向 gutter 直连）
  [NodeIPCServerUrl.IdeDapAction]: handleDapAction,
  [NodeIPCServerUrl.IdeDapBreakpoints]: handleDapBreakpoints,
}
