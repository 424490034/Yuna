import { NodeIPCServerUrl } from '../../consts/router'
import ideTerminalRpc from '../../server/ideAsync/terminalRpc'
import ideMcpRpc from '../../server/ideAsync/ideMcpRpc'
import ideBrowserRpc from '../../server/ideAsync/browserRpc'
import ideBrowserRelayRpc from '../../server/ideAsync/browserRelayRpc'
import ideSettingsRpc from '../../server/ideAsync/settingsRpc'
import idePreferencesRpc from '../../server/ideAsync/preferencesRpc'
import ideChatRpc from '../../server/ideAsync/chatRpc'
import ideUrlCompletionRpc from '../../server/ideAsync/urlCompletionRpc'
import ideWorkspaceRpc from '../../server/ideAsync/workspaceRpc'
import ideGitRpc from '../../server/ideAsync/gitRpc'
import ideServiceRpc from '../../server/ideAsync/serviceRpc'
import ideAsyncJobRpc from '../../server/ideAsync/asyncJobRpc'
import ideGoalStateRpc from '../../server/ideAsync/goalStateRpc'
import ideSessionPackRpc from '../../server/ideAsync/sessionPackRpc'
import ideShareUploadRpc from '../../server/ideAsync/shareUploadRpc'
import ideCollabRpc from '../../server/ideAsync/collabRpc'
import collabEventsHandler from '../../server/ideAsync/collabEvents'
import ideContentSearchRpc from '../../server/ideAsync/contentSearchRpc'
import {
  handleSecurityScanImport,
  handleSecurityScanCompare,
  handleSecurityScanList,
} from '../../server/ideAsync/securityScanRpc'
import idePluginRpc from '../../server/ideAsync/pluginRpc'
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
  ideVoiceStop,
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

export const ideAsyncRouter = {
  [NodeIPCServerUrl.IdeTerminalRpc]: ideTerminalRpc,
  [NodeIPCServerUrl.IdeMcpRpc]: ideMcpRpc,
  [NodeIPCServerUrl.IdeBrowserRpc]: ideBrowserRpc,
  [NodeIPCServerUrl.IdeBrowserRelayRpc]: ideBrowserRelayRpc,
  [NodeIPCServerUrl.IdeSettingsRpc]: ideSettingsRpc,
  [NodeIPCServerUrl.IdePreferencesRpc]: idePreferencesRpc,
  [NodeIPCServerUrl.IdeChatRpc]: ideChatRpc,
  [NodeIPCServerUrl.IdeUrlCompletionRpc]: ideUrlCompletionRpc,
  [NodeIPCServerUrl.IdeWorkspaceRpc]: ideWorkspaceRpc,
  [NodeIPCServerUrl.IdeGitRpc]: ideGitRpc,
  [NodeIPCServerUrl.IdeServiceRpc]: ideServiceRpc,
  [NodeIPCServerUrl.IdeAsyncJobRpc]: ideAsyncJobRpc,
  [NodeIPCServerUrl.IdeGoalStateRpc]: ideGoalStateRpc,
  // info 会话包导出/导入与子会话树/生命周期
  [NodeIPCServerUrl.IdeSessionPackRpc]: ideSessionPackRpc,
  // info 分享密封包上传与 gist 令牌管理
  [NodeIPCServerUrl.IdeShareUploadRpc]: ideShareUploadRpc,
  // info 协作会话共享（本地房间 RPC + guest SSE 事件流）
  [NodeIPCServerUrl.IdeCollabRpc]: ideCollabRpc,
  [NodeIPCServerUrl.IdeCollabEvents]: collabEventsHandler,
  [NodeIPCServerUrl.IdeContentSearchRpc]: ideContentSearchRpc,
  [NodeIPCServerUrl.IdeSecurityScanImport]: handleSecurityScanImport,
  [NodeIPCServerUrl.IdeSecurityScanCompare]: handleSecurityScanCompare,
  [NodeIPCServerUrl.IdeSecurityScanList]: handleSecurityScanList,
  [NodeIPCServerUrl.IdePluginRpc]: idePluginRpc,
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
