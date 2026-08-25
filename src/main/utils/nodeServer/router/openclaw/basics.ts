import { NodeIPCServerUrl } from '../../consts/router';

import OpenClawGatewayStartFunc from '../../server/openclaw/gateway/start';
import OpenClawGatewayStopFunc from '../../server/openclaw/gateway/stop';
import OpenClawGatewayStatusFunc from '../../server/openclaw/gateway/status';
import OpenClawGatewayRestartFunc from '../../server/openclaw/gateway/restart';
import OpenClawGatewayInfoFunc from '../../server/openclaw/gateway/info';
import OpenClawGatewayHealthFunc from '../../server/openclaw/gateway/health';
import OpenClawGatewayControlUIFunc from '../../server/openclaw/gateway/controlUI';

import OpenClawAgentsListFunc from '../../server/openclaw/agents/list';
import OpenClawAgentsDetailFunc from '../../server/openclaw/agents/detail';
import OpenClawAgentsCreateFunc from '../../server/openclaw/agents/create';
import OpenClawAgentsEditFunc from '../../server/openclaw/agents/edit';
import OpenClawAgentsDelFunc from '../../server/openclaw/agents/del';
import OpenClawAgentsBindChannelFunc from '../../server/openclaw/agents/bindChannel';
import OpenClawAgentsUnbindChannelFunc from '../../server/openclaw/agents/unbindChannel';
import OpenClawAgentsToolsCatalogFunc from '../../server/openclaw/agents/tools-catalog';

import OpenClawChannelsListFunc from '../../server/openclaw/channels/list';
import OpenClawChannelsDetailFunc from '../../server/openclaw/channels/detail';
import OpenClawChannelsCreateFunc from '../../server/openclaw/channels/create';
import OpenClawChannelsEditFunc from '../../server/openclaw/channels/edit';
import OpenClawChannelsDelFunc from '../../server/openclaw/channels/del';
import OpenClawChannelsConnectFunc from '../../server/openclaw/channels/connect';
import OpenClawChannelsDisconnectFunc from '../../server/openclaw/channels/disconnect';
import OpenClawChannelsStatusFunc from '../../server/openclaw/channels/status';
import OpenClawChannelsFormFunc from '../../server/openclaw/channels/form';
import OpenClawChannelsQrCodeFunc from '../../server/openclaw/channels/qrcode';

import OpenClawSessionsListFunc from '../../server/openclaw/sessions/list';
import OpenClawSessionsDetailFunc from '../../server/openclaw/sessions/detail';
import OpenClawSessionsHistoryFunc from '../../server/openclaw/sessions/history';
import OpenClawSessionsDelFunc from '../../server/openclaw/sessions/del';
import OpenClawSessionsPatchFunc from '../../server/openclaw/sessions/patch';
import OpenClawSessionsSummariesFunc from '../../server/openclaw/sessions/summaries';

import OpenClawModelsListFunc from '../../server/openclaw/models/list';
import OpenClawModelsCatalogFunc from '../../server/openclaw/models/catalog';

import OpenClawImageGenerationConfigFunc from '../../server/openclaw/imageGeneration/config';
import OpenClawImageGenerationSaveFunc from '../../server/openclaw/imageGeneration/save';
import OpenClawImageGenerationStatusFunc from '../../server/openclaw/imageGeneration/status';
import OpenClawImageGenerationProvidersFunc from '../../server/openclaw/imageGeneration/providers';
import OpenClawImageGenerationTestFunc from '../../server/openclaw/imageGeneration/test';

import OpenClawSkillsListFunc from '../../server/openclaw/skills/list';
import OpenClawSkillsSearchFunc from '../../server/openclaw/skills/search';
import OpenClawSkillsInstallFunc from '../../server/openclaw/skills/install';
import OpenClawSkillsUninstallFunc from '../../server/openclaw/skills/uninstall';
import OpenClawSkillsUpdateFunc from '../../server/openclaw/skills/update';
import OpenClawSkillsConfigFunc from '../../server/openclaw/skills/config';
import OpenClawSkillsQuickAccessFunc from '../../server/openclaw/skills/quickAccess';
import OpenClawSkillsOpenReadmeFunc from '../../server/openclaw/skills/openReadme';
import OpenClawSkillsOpenPathFunc from '../../server/openclaw/skills/openPath';
import OpenClawSkillsListLocalFunc from '../../server/openclaw/skills/listLocal';
import OpenClawSkillsClawHubCapabilityFunc from '../../server/openclaw/skills/capability';

import OpenClawProvidersListFunc from '../../server/openclaw/providers/list';
import OpenClawProvidersDetailFunc from '../../server/openclaw/providers/detail';
import OpenClawProvidersValidateFunc from '../../server/openclaw/providers/validate';
import OpenClawProvidersUpsertFunc from '../../server/openclaw/providers/upsert';
import OpenClawProvidersDelFunc from '../../server/openclaw/providers/del';
import OpenClawProvidersVendorsFunc from '../../server/openclaw/providers/vendors';
import OpenClawProvidersOAuthFunc from '../../server/openclaw/providers/oauth';

import OpenClawSettingsQueryFunc from '../../server/openclaw/settings/query';
import OpenClawSettingsEditFunc from '../../server/openclaw/settings/edit';
import OpenClawSettingsResetFunc from '../../server/openclaw/settings/reset';

import OpenClawCronListFunc from '../../server/openclaw/cron/list';
import OpenClawCronCreateFunc from '../../server/openclaw/cron/create';
import OpenClawCronUpdateFunc from '../../server/openclaw/cron/update';
import OpenClawCronDelFunc from '../../server/openclaw/cron/del';
import OpenClawCronToggleFunc from '../../server/openclaw/cron/toggle';
import OpenClawCronTriggerFunc from '../../server/openclaw/cron/trigger';
import OpenClawCronHistoryFunc from '../../server/openclaw/cron/history';

import OpenClawFilesStagePathsFunc from '../../server/openclaw/files/stagePaths';
import OpenClawFilesStageBufferFunc from '../../server/openclaw/files/stageBuffer';
import OpenClawFilesThumbnailsFunc from '../../server/openclaw/files/thumbnails';
import OpenClawFilesSaveImageFunc from '../../server/openclaw/files/saveImage';
import OpenClawFilesResolveAttachmentFunc from '../../server/openclaw/files/resolveAttachment';
import OpenClawFilesOpenAttachmentFunc from '../../server/openclaw/files/openAttachment';

import OpenClawDiagnosticsSnapshotFunc from '../../server/openclaw/diagnostics/snapshot';

import OpenClawUsageStatsFunc from '../../server/openclaw/usage/stats';
import OpenClawLogsQueryFunc from '../../server/openclaw/logs/query';
import OpenClawLogsDirFunc from '../../server/openclaw/logs/dir';
import OpenClawLogsFilesFunc from '../../server/openclaw/logs/files';

import OpenClawChatSendFunc from '../../server/openclaw/chat/send';
import OpenClawChatSendWithMediaFunc from '../../server/openclaw/chat/sendWithMedia';

import OpenClawAppGatewayInfoFunc from '../../server/openclaw/app/gatewayInfo';
import OpenClawAppDoctorFunc from '../../server/openclaw/app/doctor';

import OpenClawProviderAccountsDefaultFunc from '../../server/openclaw/provider-accounts/default';
import OpenClawProviderAccountsFunc from '../../server/openclaw/provider-accounts/index';
import OpenClawProviderSnapshotFunc from '../../server/openclaw/providers/snapshot';

import OpenClawChannelsTargetsFunc from '../../server/openclaw/channels/targets';
import OpenClawChannelsAccountsFunc from '../../server/openclaw/channels/accounts';
import OpenClawChannelsCancelFunc from '../../server/openclaw/channels/cancel';
import OpenClawChannelsCredentialsValidateFunc from '../../server/openclaw/channels/credentialsValidate';
import OpenClawChannelsStartFunc from '../../server/openclaw/channels/start';
import OpenClawChannelsConfigFunc from '../../server/openclaw/channels/config';
import OpenClawChannelsClearBindingFunc from '../../server/openclaw/channels/clearBinding';
import OpenClawChannelsBindingFunc from '../../server/openclaw/channels/binding';

import OpenClawUsageRecentTokenHistoryFunc from '../../server/openclaw/usage/recentTokenHistory';

import OpenClawDevicesListFunc from '../../server/openclaw/devices/list';
import OpenClawDevicesApproveFunc from '../../server/openclaw/devices/approve';
import OpenClawDevicesRejectFunc from '../../server/openclaw/devices/reject';
import OpenClawDevicesExecSecurityFunc from '../../server/openclaw/devices/execSecurity';

import OpenClawSubagentsListFunc from '../../server/openclaw/subagents/list';
import OpenClawSubagentsDetailFunc from '../../server/openclaw/subagents/detail';
import OpenClawSubagentsStatsFunc from '../../server/openclaw/subagents/stats';
import OpenClawSubagentsTerminateFunc from '../../server/openclaw/subagents/terminate';
import OpenClawSubagentsTerminateAllFunc from '../../server/openclaw/subagents/terminateAll';
import OpenClawSubagentsGraphFunc from '../../server/openclaw/subagents/graph';
import OpenClawSubagentsSteerFunc from '../../server/openclaw/subagents/steer';

import OpenClawBindingsListFunc from '../../server/openclaw/bindings/list';
import OpenClawBindingsDetailFunc from '../../server/openclaw/bindings/detail';
import OpenClawBindingsCreateFunc from '../../server/openclaw/bindings/create';
import OpenClawBindingsEditFunc from '../../server/openclaw/bindings/edit';
import OpenClawBindingsDelFunc from '../../server/openclaw/bindings/del';
import OpenClawBindingsToggleFunc from '../../server/openclaw/bindings/toggle';
import OpenClawBindingsGraphFunc from '../../server/openclaw/bindings/graph';
import OpenClawBindingsTestFunc from '../../server/openclaw/bindings/test';
import OpenClawBindingsStatsFunc from '../../server/openclaw/bindings/stats';
import OpenClawBindingsChannelsFunc from '../../server/openclaw/bindings/channels';
import OpenClawBindingsPrioritiesFunc from '../../server/openclaw/bindings/priorities';

import OpenClawDreamingStatusFunc from '../../server/openclaw/dreaming/status';
import OpenClawDreamingDiaryFunc from '../../server/openclaw/dreaming/diary';
import OpenClawDreamingToggleFunc from '../../server/openclaw/dreaming/toggle';
import OpenClawDreamingActionFunc from '../../server/openclaw/dreaming/action';

// ACP 路由
import OpenClawAcpLoadSessionFunc from '../../server/openclaw/acp/loadSession';
import OpenClawAcpSendPromptFunc from '../../server/openclaw/acp/sendPrompt';
import OpenClawAcpCancelSessionFunc from '../../server/openclaw/acp/cancelSession';
import OpenClawAcpRespondPermissionFunc from '../../server/openclaw/acp/respondPermission';

// Web Browser
import OpenClawWebBrowserNavigateFunc from '../../server/openclaw/webBrowser/navigate';
import OpenClawWebBrowserClearCookiesFunc from '../../server/openclaw/webBrowser/clearCookies';
import OpenClawWebBrowserClearSiteDataFunc from '../../server/openclaw/webBrowser/clearSiteData';
import OpenClawWebBrowserOpenExternalFunc from '../../server/openclaw/webBrowser/openExternal';

// Open-With
import OpenClawFilesListOpenHandlersFunc from '../../server/openclaw/files/listOpenHandlers';
import OpenClawFilesOpenWithFunc from '../../server/openclaw/files/openWith';
import OpenClawFilesRevealInFolderFunc from '../../server/openclaw/files/revealInFolder';

// Workspace 文件沙箱操作
import OpenClawFilesResolveWorkspaceContextFunc from '../../server/openclaw/files/resolveWorkspaceContext';
import OpenClawFilesReadWorkspaceTextFunc from '../../server/openclaw/files/readWorkspaceText';
import OpenClawFilesReadWorkspaceBinaryFunc from '../../server/openclaw/files/readWorkspaceBinary';
import OpenClawFilesStatWorkspaceFileFunc from '../../server/openclaw/files/statWorkspaceFile';
import OpenClawFilesListWorkspaceOpenHandlersFunc from '../../server/openclaw/files/listWorkspaceOpenHandlers';
import OpenClawFilesOpenWorkspaceWithFunc from '../../server/openclaw/files/openWorkspaceWith';
import OpenClawFilesRevealWorkspaceFileFunc from '../../server/openclaw/files/revealWorkspaceFile';

// Session
import OpenClawSessionsTurnTimingsFunc from '../../server/openclaw/sessions/turnTimings';
import OpenClawSessionsUpdateSettingsFunc from '../../server/openclaw/sessions/updateSettings';

// Settings
import {
  getWorkspaceLabels,
  setWorkspaceLabel,
} from '../../server/openclaw/settings/workspaceLabels';

// Diagnostics
import OpenClawDiagnosticsAcpTraceFunc, { snapshot as OpenClawDiagnosticsAcpTraceSnapshotFunc } from '../../server/openclaw/diagnostics/acpTrace';

export default {
  // Gateway
  [NodeIPCServerUrl.OpenClawGatewayStart]: OpenClawGatewayStartFunc,
  [NodeIPCServerUrl.OpenClawGatewayStop]: OpenClawGatewayStopFunc,
  [NodeIPCServerUrl.OpenClawGatewayStatus]: OpenClawGatewayStatusFunc,
  [NodeIPCServerUrl.OpenClawGatewayRestart]: OpenClawGatewayRestartFunc,
  [NodeIPCServerUrl.OpenClawGatewayInfo]: OpenClawGatewayInfoFunc,
  [NodeIPCServerUrl.OpenClawGatewayHealth]: OpenClawGatewayHealthFunc,
  [NodeIPCServerUrl.OpenClawGatewayControlUI]: OpenClawGatewayControlUIFunc,

  // Agents
  [NodeIPCServerUrl.OpenClawAgentsList]: OpenClawAgentsListFunc,
  [NodeIPCServerUrl.OpenClawAgentsDetail]: OpenClawAgentsDetailFunc,
  [NodeIPCServerUrl.OpenClawAgentsCreate]: OpenClawAgentsCreateFunc,
  [NodeIPCServerUrl.OpenClawAgentsEdit]: OpenClawAgentsEditFunc,
  [NodeIPCServerUrl.OpenClawAgentsDel]: OpenClawAgentsDelFunc,
  [NodeIPCServerUrl.OpenClawAgentsBindChannel]: OpenClawAgentsBindChannelFunc,
  [NodeIPCServerUrl.OpenClawAgentsUnbindChannel]:
    OpenClawAgentsUnbindChannelFunc,
  [NodeIPCServerUrl.OpenClawAgentsToolsCatalog]: OpenClawAgentsToolsCatalogFunc,

  // Channels
  [NodeIPCServerUrl.OpenClawChannelsList]: OpenClawChannelsListFunc,
  [NodeIPCServerUrl.OpenClawChannelsDetail]: OpenClawChannelsDetailFunc,
  [NodeIPCServerUrl.OpenClawChannelsCreate]: OpenClawChannelsCreateFunc,
  [NodeIPCServerUrl.OpenClawChannelsEdit]: OpenClawChannelsEditFunc,
  [NodeIPCServerUrl.OpenClawChannelsDel]: OpenClawChannelsDelFunc,
  [NodeIPCServerUrl.OpenClawChannelsConnect]: OpenClawChannelsConnectFunc,
  [NodeIPCServerUrl.OpenClawChannelsDisconnect]: OpenClawChannelsDisconnectFunc,
  [NodeIPCServerUrl.OpenClawChannelsStatus]: OpenClawChannelsStatusFunc,
  [NodeIPCServerUrl.OpenClawChannelsForm]: OpenClawChannelsFormFunc,
  [NodeIPCServerUrl.OpenClawChannelsQrCode]: OpenClawChannelsQrCodeFunc,

  // Sessions
  [NodeIPCServerUrl.OpenClawSessionsList]: OpenClawSessionsListFunc,
  [NodeIPCServerUrl.OpenClawSessionsDetail]: OpenClawSessionsDetailFunc,
  [NodeIPCServerUrl.OpenClawSessionsHistory]: OpenClawSessionsHistoryFunc,
  [NodeIPCServerUrl.OpenClawSessionsDel]: OpenClawSessionsDelFunc,
  [NodeIPCServerUrl.OpenClawSessionsPatch]: OpenClawSessionsPatchFunc,

  // Models
  [NodeIPCServerUrl.OpenClawModelsList]: OpenClawModelsListFunc,
  [NodeIPCServerUrl.OpenClawModelsCatalog]: OpenClawModelsCatalogFunc,

  // Image Generation
  [NodeIPCServerUrl.OpenClawImageGenerationConfig]:
    OpenClawImageGenerationConfigFunc,
  [NodeIPCServerUrl.OpenClawImageGenerationSave]:
    OpenClawImageGenerationSaveFunc,
  [NodeIPCServerUrl.OpenClawImageGenerationStatus]:
    OpenClawImageGenerationStatusFunc,
  [NodeIPCServerUrl.OpenClawImageGenerationProviders]:
    OpenClawImageGenerationProvidersFunc,
  [NodeIPCServerUrl.OpenClawImageGenerationTest]:
    OpenClawImageGenerationTestFunc,

  // Skills
  [NodeIPCServerUrl.OpenClawSkillsList]: OpenClawSkillsListFunc,
  [NodeIPCServerUrl.OpenClawSkillsSearch]: OpenClawSkillsSearchFunc,
  [NodeIPCServerUrl.OpenClawSkillsInstall]: OpenClawSkillsInstallFunc,
  [NodeIPCServerUrl.OpenClawSkillsUninstall]: OpenClawSkillsUninstallFunc,
  [NodeIPCServerUrl.OpenClawSkillsUpdate]: OpenClawSkillsUpdateFunc,
  [NodeIPCServerUrl.OpenClawSkillsConfig]: OpenClawSkillsConfigFunc,
  [NodeIPCServerUrl.OpenClawSkillsQuickAccess]: OpenClawSkillsQuickAccessFunc,
  [NodeIPCServerUrl.OpenClawSkillsOpenReadme]: OpenClawSkillsOpenReadmeFunc,
  [NodeIPCServerUrl.OpenClawSkillsOpenPath]: OpenClawSkillsOpenPathFunc,
  [NodeIPCServerUrl.OpenClawSkillsListLocal]: OpenClawSkillsListLocalFunc,
  [NodeIPCServerUrl.OpenClawSkillsClawHubCapability]: OpenClawSkillsClawHubCapabilityFunc,

  // Providers
  [NodeIPCServerUrl.OpenClawProvidersList]: OpenClawProvidersListFunc,
  [NodeIPCServerUrl.OpenClawProvidersDetail]: OpenClawProvidersDetailFunc,
  [NodeIPCServerUrl.OpenClawProvidersValidate]: OpenClawProvidersValidateFunc,
  [NodeIPCServerUrl.OpenClawProvidersUpsert]: OpenClawProvidersUpsertFunc,
  [NodeIPCServerUrl.OpenClawProvidersDel]: OpenClawProvidersDelFunc,
  [NodeIPCServerUrl.OpenClawProvidersVendors]: OpenClawProvidersVendorsFunc,
  [NodeIPCServerUrl.OpenClawProvidersOAuth]: OpenClawProvidersOAuthFunc,
  [NodeIPCServerUrl.OpenClawProviderSnapshot]: OpenClawProviderSnapshotFunc,

  // Settings
  [NodeIPCServerUrl.OpenClawSettingsQuery]: OpenClawSettingsQueryFunc,
  [NodeIPCServerUrl.OpenClawSettingsEdit]: OpenClawSettingsEditFunc,
  [NodeIPCServerUrl.OpenClawSettingsReset]: OpenClawSettingsResetFunc,

  // Cron
  [NodeIPCServerUrl.OpenClawCronList]: OpenClawCronListFunc,
  [NodeIPCServerUrl.OpenClawCronCreate]: OpenClawCronCreateFunc,
  [NodeIPCServerUrl.OpenClawCronUpdate]: OpenClawCronUpdateFunc,
  [NodeIPCServerUrl.OpenClawCronDel]: OpenClawCronDelFunc,
  [NodeIPCServerUrl.OpenClawCronToggle]: OpenClawCronToggleFunc,
  [NodeIPCServerUrl.OpenClawCronTrigger]: OpenClawCronTriggerFunc,
  [NodeIPCServerUrl.OpenClawCronHistory]: OpenClawCronHistoryFunc,

  // Files
  [NodeIPCServerUrl.OpenClawFilesStagePaths]: OpenClawFilesStagePathsFunc,
  [NodeIPCServerUrl.OpenClawFilesStageBuffer]: OpenClawFilesStageBufferFunc,
  [NodeIPCServerUrl.OpenClawFilesThumbnails]: OpenClawFilesThumbnailsFunc,
  [NodeIPCServerUrl.OpenClawFilesSaveImage]: OpenClawFilesSaveImageFunc,
  [NodeIPCServerUrl.OpenClawFilesResolveAttachment]:
    OpenClawFilesResolveAttachmentFunc,
  [NodeIPCServerUrl.OpenClawFilesOpenAttachment]:
    OpenClawFilesOpenAttachmentFunc,

  // Diagnostics
  [NodeIPCServerUrl.OpenClawDiagnosticsSnapshot]:
    OpenClawDiagnosticsSnapshotFunc,

  // Usage & Logs
  [NodeIPCServerUrl.OpenClawUsageStats]: OpenClawUsageStatsFunc,
  [NodeIPCServerUrl.OpenClawLogsQuery]: OpenClawLogsQueryFunc,
  [NodeIPCServerUrl.OpenClawLogsDir]: OpenClawLogsDirFunc,
  [NodeIPCServerUrl.OpenClawLogsFiles]: OpenClawLogsFilesFunc,

  // Chat
  [NodeIPCServerUrl.OpenClawChatSend]: OpenClawChatSendFunc,
  [NodeIPCServerUrl.OpenClawChatSendWithMedia]: OpenClawChatSendWithMediaFunc,

  // App 工具接口
  [NodeIPCServerUrl.OpenClawAppGatewayInfo]: OpenClawAppGatewayInfoFunc,
  [NodeIPCServerUrl.OpenClawAppDoctor]: OpenClawAppDoctorFunc,

  // Provider 账户管理
  [NodeIPCServerUrl.OpenClawProviderAccountsDefault]:
    OpenClawProviderAccountsDefaultFunc,
  [NodeIPCServerUrl.OpenClawProviderAccounts]: OpenClawProviderAccountsFunc,

  // Channel 扩展接口
  [NodeIPCServerUrl.OpenClawChannelsTargets]: OpenClawChannelsTargetsFunc,
  [NodeIPCServerUrl.OpenClawChannelsAccounts]: OpenClawChannelsAccountsFunc,
  [NodeIPCServerUrl.OpenClawChannelsCancel]: OpenClawChannelsCancelFunc,
  [NodeIPCServerUrl.OpenClawChannelsCredentialsValidate]:
    OpenClawChannelsCredentialsValidateFunc,
  [NodeIPCServerUrl.OpenClawChannelsStart]: OpenClawChannelsStartFunc,
  [NodeIPCServerUrl.OpenClawChannelsConfig]: OpenClawChannelsConfigFunc,
  [NodeIPCServerUrl.OpenClawChannelsClearBinding]:
    OpenClawChannelsClearBindingFunc,
  [NodeIPCServerUrl.OpenClawChannelsBinding]: OpenClawChannelsBindingFunc,

  // Usage 扩展接口
  [NodeIPCServerUrl.OpenClawUsageRecentTokenHistory]:
    OpenClawUsageRecentTokenHistoryFunc,

  // 设备管理接口
  [NodeIPCServerUrl.OpenClawDevicesList]: OpenClawDevicesListFunc,
  [NodeIPCServerUrl.OpenClawDevicesApprove]: OpenClawDevicesApproveFunc,
  [NodeIPCServerUrl.OpenClawDevicesReject]: OpenClawDevicesRejectFunc,
  [NodeIPCServerUrl.OpenClawDevicesExecSecurity]:
    OpenClawDevicesExecSecurityFunc,

  // 子智能体监控接口
  [NodeIPCServerUrl.OpenClawSubagentsList]: OpenClawSubagentsListFunc,
  [NodeIPCServerUrl.OpenClawSubagentsDetail]: OpenClawSubagentsDetailFunc,
  [NodeIPCServerUrl.OpenClawSubagentsStats]: OpenClawSubagentsStatsFunc,
  [NodeIPCServerUrl.OpenClawSubagentsTerminate]: OpenClawSubagentsTerminateFunc,
  [NodeIPCServerUrl.OpenClawSubagentsTerminateAll]:
    OpenClawSubagentsTerminateAllFunc,
  [NodeIPCServerUrl.OpenClawSubagentsGraph]: OpenClawSubagentsGraphFunc,
  [NodeIPCServerUrl.OpenClawSubagentsSteer]: OpenClawSubagentsSteerFunc,

  // 消息路由绑定接口
  [NodeIPCServerUrl.OpenClawBindingsList]: OpenClawBindingsListFunc,
  [NodeIPCServerUrl.OpenClawBindingsDetail]: OpenClawBindingsDetailFunc,
  [NodeIPCServerUrl.OpenClawBindingsCreate]: OpenClawBindingsCreateFunc,
  [NodeIPCServerUrl.OpenClawBindingsEdit]: OpenClawBindingsEditFunc,
  [NodeIPCServerUrl.OpenClawBindingsDel]: OpenClawBindingsDelFunc,
  [NodeIPCServerUrl.OpenClawBindingsToggle]: OpenClawBindingsToggleFunc,
  [NodeIPCServerUrl.OpenClawBindingsGraph]: OpenClawBindingsGraphFunc,
  [NodeIPCServerUrl.OpenClawBindingsTest]: OpenClawBindingsTestFunc,
  [NodeIPCServerUrl.OpenClawBindingsStats]: OpenClawBindingsStatsFunc,
  [NodeIPCServerUrl.OpenClawBindingsChannels]: OpenClawBindingsChannelsFunc,
  [NodeIPCServerUrl.OpenClawBindingsPriorities]: OpenClawBindingsPrioritiesFunc,

  // 梦境系统接口
  [NodeIPCServerUrl.OpenClawDreamingStatus]: OpenClawDreamingStatusFunc,
  [NodeIPCServerUrl.OpenClawDreamingDiary]: OpenClawDreamingDiaryFunc,
  [NodeIPCServerUrl.OpenClawDreamingToggle]: OpenClawDreamingToggleFunc,
  [NodeIPCServerUrl.OpenClawDreamingAction]: OpenClawDreamingActionFunc,

  // ACP 聊天运行时
  [NodeIPCServerUrl.ACPLoadSession]: OpenClawAcpLoadSessionFunc,
  [NodeIPCServerUrl.ACPSendPrompt]: OpenClawAcpSendPromptFunc,
  [NodeIPCServerUrl.ACPCancelSession]: OpenClawAcpCancelSessionFunc,
  [NodeIPCServerUrl.ACPRespondPermission]: OpenClawAcpRespondPermissionFunc,

  // Web Browser
  [NodeIPCServerUrl.OpenClawWebBrowserNavigate]: OpenClawWebBrowserNavigateFunc,
  [NodeIPCServerUrl.OpenClawWebBrowserClearCookies]:
    OpenClawWebBrowserClearCookiesFunc,
  [NodeIPCServerUrl.OpenClawWebBrowserClearSiteData]:
    OpenClawWebBrowserClearSiteDataFunc,
  [NodeIPCServerUrl.OpenClawWebBrowserOpenExternal]:
    OpenClawWebBrowserOpenExternalFunc,

  // Open-With
  [NodeIPCServerUrl.OpenClawFilesListOpenHandlers]:
    OpenClawFilesListOpenHandlersFunc,
  [NodeIPCServerUrl.OpenClawFilesOpenWith]: OpenClawFilesOpenWithFunc,
  [NodeIPCServerUrl.OpenClawFilesRevealInFolder]:
    OpenClawFilesRevealInFolderFunc,

  // Workspace 文件沙箱操作
  [NodeIPCServerUrl.OpenClawFilesResolveWorkspaceContext]:
    OpenClawFilesResolveWorkspaceContextFunc,
  [NodeIPCServerUrl.OpenClawFilesReadWorkspaceText]:
    OpenClawFilesReadWorkspaceTextFunc,
  [NodeIPCServerUrl.OpenClawFilesReadWorkspaceBinary]:
    OpenClawFilesReadWorkspaceBinaryFunc,
  [NodeIPCServerUrl.OpenClawFilesStatWorkspaceFile]:
    OpenClawFilesStatWorkspaceFileFunc,
  [NodeIPCServerUrl.OpenClawFilesListWorkspaceOpenHandlers]:
    OpenClawFilesListWorkspaceOpenHandlersFunc,
  [NodeIPCServerUrl.OpenClawFilesOpenWorkspaceWith]:
    OpenClawFilesOpenWorkspaceWithFunc,
  [NodeIPCServerUrl.OpenClawFilesRevealWorkspaceFile]:
    OpenClawFilesRevealWorkspaceFileFunc,

  // Session
  [NodeIPCServerUrl.OpenClawSessionsTurnTimings]:
    OpenClawSessionsTurnTimingsFunc,
  [NodeIPCServerUrl.OpenClawSessionsUpdateSettings]:
    OpenClawSessionsUpdateSettingsFunc,
  [NodeIPCServerUrl.OpenClawSessionsSummaries]:
    OpenClawSessionsSummariesFunc,

  // Settings
  [NodeIPCServerUrl.OpenClawSettingsWorkspaceLabels]: getWorkspaceLabels,
  [NodeIPCServerUrl.OpenClawSettingsSetWorkspaceLabel]: setWorkspaceLabel,

  // Diagnostics
  [NodeIPCServerUrl.OpenClawDiagnosticsRecordAcpTrace]: OpenClawDiagnosticsAcpTraceFunc,
  [NodeIPCServerUrl.OpenClawDiagnosticsAcpTraceSnapshot]: OpenClawDiagnosticsAcpTraceSnapshotFunc,
};
