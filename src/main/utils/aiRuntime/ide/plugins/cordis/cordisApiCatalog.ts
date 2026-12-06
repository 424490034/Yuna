/**
 * cordisApiCatalog — DSH 权威 API 目录（服务键 + 事件键）的宿主持有副本。
 *
 * 背景：生态插件的 `cordis_inspect` 查询面依赖 DSH 的 `api-catalog`，
 * 该目录给出 SERVICE_API（120 服务键）与 EVENT_API（100 事件及其派发模式）。
 * 宿主必须能回答「我实现了哪些、缺哪些」，否则插件面板与诊断链路无法解释
 * 插件为何未激活。
 *
 * 约束：
 *   - 本文件只保存**键与派发模式**这类事实数据，不含 DSH 实现代码
 *   - 覆盖级别由 `cordisServiceCatalog` 提供，本文件只负责「全集口径」
 */

/** 事件派发模式（与 DSH EVENT_API 一致） */
export type CordisEventDispatchMode = 'emit' | 'parallel' | 'serial' | 'bail' | 'waterfall';

/** 事件目录条目 */
export interface CordisEventCatalogEntry {
  /** 事件名 */
  name: string;
  /** 派发模式 */
  mode: CordisEventDispatchMode;
}

/** DSH 服务键全集（120 个，按 api-catalog 顺序） */
export const DSH_SERVICE_KEYS: readonly string[] = [
  'actionCards', 'agentDefaultModel', 'agentLoop', 'agentPresets', 'agents', 'agentTeams',
  'approval', 'attachments', 'authorization', 'browserUse', 'claudeCodeMods', 'cliAccounts',
  'clientModules', 'commands', 'compaction', 'computerUse', 'config', 'configEditor',
  'connection', 'connection.authentication', 'connectorAccounts', 'cotTranslation', 'credentials', 'credentialsController',
  'cuaAccess', 'cuaPrograms', 'deepseekAccount', 'deepseekAuth', 'deepseekChatImport', 'deepseekLlmApiExtensions',
  'directoryPicker', 'directoryPickerController', 'fileReferences', 'fileUploads', 'forge', 'forgePanel',
  'forgeSession', 'fs', 'goals', 'headlessStartup', 'hmr', 'inspector',
  'jobController', 'jobs', 'liveshareShares', 'llm', 'lsp', 'mcpAccounts',
  'mcpClientHost', 'mcpManager', 'mcpResources', 'messageFeedback', 'officeKit', 'otel',
  'permissionPresets', 'planMode', 'pluginManager', 'pluginMarket', 'pluginRecommendations', 'pluginRegistryProbe',
  'productAnalytics', 'productTelemetry', 'profileContext', 'ptcRuntime', 'remoteAccess', 'remoteConnection',
  'sandbox', 'sandboxPolicy', 'schedule', 'sessionController', 'sessionFeedback', 'sessionFileReferences',
  'sessionLogDeepSeek', 'sessionPersistence', 'sessionProjectionCache', 'sessionProjections', 'sessionQuery', 'sessionReferenceResolver',
  'sessions', 'sessionSkillCatalog', 'sessionStatus', 'sessionTelemetry', 'sessionTitle', 'settings',
  'settingsController', 'shell', 'shellEnv', 'skills', 'speechController', 'speechToText',
  'spillStore', 'ssh', 'storage', 'storageDomain', 'subagentModelSelection', 'subagents',
  'subprocess', 'systemPrompt', 'terminalController', 'terminals', 'timer', 'tokenMeter',
  'toolResultPruner', 'tools', 'translator', 'typert', 'typertGateway', 'upstreamSkills',
  'userQuestions', 'web', 'webApp', 'webhookRuntime', 'webServer', 'workflowEngine',
  'workingDirectory', 'workspaceChanges', 'workspaceController', 'workspaceFiles', 'workspaceRegistry', 'worktrees',
];

/** DSH 事件键全集（100 个，含派发模式） */
export const DSH_EVENTS: readonly CordisEventCatalogEntry[] = [
  { name: 'agent-loop/config-start-failed', mode: 'emit' }, { name: 'agent-preset/selected', mode: 'emit' }, { name: 'agent/assistant-stream', mode: 'emit' },
  { name: 'agent/created', mode: 'serial' }, { name: 'agent/disposed', mode: 'emit' }, { name: 'agent/error', mode: 'emit' },
  { name: 'agent/inbox/claimed', mode: 'emit' }, { name: 'agent/inbox/discarded', mode: 'emit' }, { name: 'agent/inbox/inserted', mode: 'emit' },
  { name: 'agent/pre-step', mode: 'waterfall' }, { name: 'agent/request-error', mode: 'waterfall' }, { name: 'agent/status', mode: 'emit' },
  { name: 'agent/turn-stopping', mode: 'serial' }, { name: 'api-session/activity', mode: 'emit' }, { name: 'api-session/added', mode: 'emit' },
  { name: 'api-session/error', mode: 'emit' }, { name: 'api-session/removed', mode: 'emit' }, { name: 'api-session/status', mode: 'emit' },
  { name: 'app-boot/config-reload', mode: 'emit' }, { name: 'approval/request', mode: 'waterfall' }, { name: 'authorization/settled', mode: 'emit' },
  { name: 'commands/change', mode: 'emit' }, { name: 'compaction/summary-error', mode: 'waterfall' }, { name: 'connection/request', mode: 'waterfall' },
  { name: 'cordis/dynamic-package', mode: 'emit' }, { name: 'cordis/dynamic-retract', mode: 'emit' }, { name: 'cordis/inspect-query', mode: 'emit' },
  { name: 'cordis/inspect-query-resolved', mode: 'emit' }, { name: 'cordis/request-run', mode: 'emit' }, { name: 'cordis/request-run-resolved', mode: 'emit' },
  { name: 'credentials/record-updated', mode: 'emit' }, { name: 'credentials/reference-updated', mode: 'emit' }, { name: 'deepseek-account/model-sign-in-required', mode: 'emit' },
  { name: 'deepseek-account/session-expired', mode: 'emit' }, { name: 'deepseek-account/signed-out', mode: 'emit' }, { name: 'domain/changed', mode: 'emit' },
  { name: 'feedback/committed', mode: 'parallel' }, { name: 'forge/providers-changed', mode: 'parallel' }, { name: 'forge/review-changed', mode: 'parallel' },
  { name: 'fs/delete-intent', mode: 'waterfall' }, { name: 'fs/edit-intent', mode: 'waterfall' }, { name: 'fs/observed', mode: 'emit' },
  { name: 'fs/write-intent', mode: 'waterfall' }, { name: 'goal/activation-changed', mode: 'emit' }, { name: 'goal/changed', mode: 'emit' },
  { name: 'hmr/change', mode: 'emit' }, { name: 'hmr/reload', mode: 'emit' }, { name: 'llm-pi-ai/request-headers', mode: 'waterfall' },
  { name: 'llm/adapters-updated', mode: 'emit' }, { name: 'llm/models-updated', mode: 'emit' }, { name: 'llm/stream', mode: 'waterfall' },
  { name: 'mcp-manager/status', mode: 'parallel' }, { name: 'permission-presets/catalog-changed', mode: 'emit' }, { name: 'plugin-manager/changed', mode: 'emit' },
  { name: 'plugin-manager/install-log', mode: 'emit' }, { name: 'plugin-manager/install-state', mode: 'emit' }, { name: 'plugin-manager/operation', mode: 'parallel' },
  { name: 'plugin-manager/update-state', mode: 'emit' }, { name: 'plugin-market/changed', mode: 'emit' }, { name: 'schedule/changed', mode: 'emit' },
  { name: 'schedule/resolve-agent', mode: 'waterfall' }, { name: 'session-telemetry/record', mode: 'waterfall' }, { name: 'session/created', mode: 'emit' },
  { name: 'session/disposed', mode: 'emit' }, { name: 'session/event', mode: 'emit' }, { name: 'session/flush', mode: 'parallel' },
  { name: 'settings/document-updated', mode: 'emit' }, { name: 'skills/change', mode: 'emit' }, { name: 'subagent/end', mode: 'emit' },
  { name: 'subagent/provider-added', mode: 'emit' }, { name: 'subagent/provider-removed', mode: 'emit' }, { name: 'subagent/start', mode: 'emit' },
  { name: 'system-prompt/assemble', mode: 'waterfall' }, { name: 'system-prompt/change', mode: 'emit' }, { name: 'timeline/priority', mode: 'emit' },
  { name: 'tools/change', mode: 'emit' }, { name: 'tools/execute', mode: 'waterfall' }, { name: 'tools/post-execute', mode: 'waterfall' },
  { name: 'tools/pre-execute', mode: 'waterfall' }, { name: 'tools/ptc-dispatch-log', mode: 'waterfall' }, { name: 'tools/result', mode: 'emit' },
  { name: 'user-questions/request', mode: 'waterfall' }, { name: 'web/providers-changed', mode: 'emit' }, { name: 'webserver/authorize', mode: 'bail' },
  { name: 'webserver/entry-url', mode: 'emit' }, { name: 'webserver/index-inject', mode: 'emit' }, { name: 'webserver/request', mode: 'waterfall' },
  { name: 'webserver/upgrade', mode: 'waterfall' }, { name: 'workflow/agent-end', mode: 'emit' }, { name: 'workflow/agent-start', mode: 'emit' },
  { name: 'workflow/end', mode: 'emit' }, { name: 'workflow/log', mode: 'emit' }, { name: 'workflow/phase', mode: 'emit' },
  { name: 'workflow/start', mode: 'emit' }, { name: 'working-directory/access', mode: 'waterfall' }, { name: 'workspace/session-activity', mode: 'waterfall' },
  { name: 'workspace/session-archived', mode: 'parallel' }, { name: 'workspace/session-stop', mode: 'parallel' }, { name: 'workspace/session-unarchiving', mode: 'parallel' },
  { name: 'worktree/cleanup', mode: 'emit' },
];
