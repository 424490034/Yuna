/**
 * cordisServiceCatalogExtra — 服务目录的补充分级事实表（L2/L3 显式缺失项）。
 *
 * 与主目录的分工：主目录收录宿主已落地实现（L1）与少量关键缺口；
 * 本表收录依赖树内**尚无可用官方实现**的其余服务键，按官方提供包标注分级，
 * 使诊断链路能解释「插件为何未激活」而不必猜测。
 *
 * 口径：
 *   - L2：官方实现存在且可在宿主桥接（需适配层，尚未接线）
 *   - L3：官方实现不在依赖树，或必须以部署侧配置/渲染层上下文构造
 *   - 本表只保存事实（键 / 级别 / 官方提供包 / 说明），不含任何官方实现代码
 */
import type { CordisServiceCatalogEntry } from './cordisServiceCatalog';

/** 补充服务分级条目（与主目录同形，便于合并） */
export const EXTRA_SERVICE_CATALOG: readonly CordisServiceCatalogEntry[] = [
  // info 会话与上下文：官方实现存在，需接入 IDE 会话数据源
  { key: 'sessionController', level: 'L2', providedBy: 'api/session-controller', summary: '会话控制面（宿主以 chatRpc 等价提供）' },
  { key: 'sessionSkillCatalog', level: 'L2', providedBy: 'api/session-controller', summary: '会话技能目录' },
  { key: 'sessionStatus', level: 'L2', providedBy: 'client/ui-session-status', summary: '会话状态视图（渲染层）' },
  { key: 'sessionProjectionCache', level: 'L1', providedBy: '@deepseek-ai/dsh-session-projection-cache（bundle 基础行 session-projection-cache）', summary: '投影缓存（官方基础行已挂载）' },
  { key: 'sessionLogDeepSeek', level: 'L2', providedBy: 'session/session-log-deepseek', summary: '会话日志远端同步' },
  { key: 'sessionTelemetry', level: 'L2', providedBy: 'session/session-telemetry', summary: '会话遥测' },
  { key: 'sessionTitle', level: 'L3', providedBy: '(未提供)', summary: '会话标题生成（官方构造需强制配置）' },
  { key: 'sessionReferenceResolver', level: 'L2', providedBy: 'context/session-reference', summary: '会话引用解析' },
  { key: 'sessionAutoResume', level: 'L2', providedBy: 'session/session-auto-resume', summary: '会话自动恢复策略' },
  // info rc.1 新服务键：会话数据所有权面（AgentLoop inject 硬键；宿主自有轮次以 L2 桥接会话存储）
  // info rc.1 新服务键：会话数据所有权面（官方基础行已启用，L1 声明参与预检兜底）
  { key: 'sessionData', level: 'L1', providedBy: '@deepseek-ai/dsh-session-data（bundle 基础行 session-data）', summary: '会话数据创建/打开（官方基础行已挂载）' },
  { key: 'sessionDataPersisted', level: 'L1', providedBy: '@deepseek-ai/dsh-session-data-persisted（bundle 基础行 session-data-persisted）', summary: '持久化会话数据实现（官方基础行已挂载）' },
  { key: 'sessionStore', level: 'L1', providedBy: '@deepseek-ai/dsh-session-store（bundle 基础行 session）', summary: '会话存储（官方基础行已挂载；ctx.sessions 由它提供）' },
  { key: 'fileReferences', level: 'L2', providedBy: 'context/file-reference', summary: '文件引用（宿主 @ 引用等价）' },
  { key: 'profileContext', level: 'L3', providedBy: 'experimental/webworker-runtime', summary: '配置档上下文（渲染层 worker）' },
  // info 工作区与文件
  { key: 'workspaceRegistry', level: 'L2', providedBy: 'workspace/workspace', summary: '工作区注册表（宿主工作区体系可桥接）' },
  { key: 'workspaceController', level: 'L2', providedBy: 'api/workspace-controller', summary: '工作区控制面' },
  { key: 'workspaceFiles', level: 'L2', providedBy: 'api/workspace-files', summary: '工作区文件面' },
  { key: 'workspaceChanges', level: 'L2', providedBy: 'deliverables/workspace-changes', summary: '工作区变更视图' },
  { key: 'worktrees', level: 'L2', providedBy: 'experimental/worktree', summary: '工作树管理（宿主 worktree 能力可桥接）' },
  { key: 'worktreeUi', level: 'L3', providedBy: 'client/ui-worktree', summary: '工作树客户端视图（渲染层）' },
  { key: 'directoryPicker', level: 'L3', providedBy: 'host/directory-picker', summary: '目录选择器（需桌面窗口句柄）' },
  { key: 'directoryPickerController', level: 'L3', providedBy: 'api/workspace-controller', summary: '目录选择控制面' },
  { key: 'desktopFiles', level: 'L2', providedBy: 'host/desktop-files', summary: '桌面文件打开与定位' },
  // info 工具与执行扩展
  { key: 'agentLoop', level: 'L2', providedBy: 'core/agent-loop', summary: 'agent 轮次循环（宿主自有轮次体系）' },
  // info 官方包已随宿主无条件挂载（dsh-host-webserver / dsh-agent-default-model），升级 L1
  { key: 'agentDefaultModel', level: 'L1', providedBy: '@deepseek-ai/dsh-agent-default-model', summary: '代理默认模型服务（会话默认模型选择）' },
  { key: 'agentPresets', level: 'L1', providedBy: '@deepseek-ai/dsh-agent-preset-registry（bundle 行 agent-preset-registry，缺省预设 gui）', summary: 'agent 预设注册表（GUI 会话经官方 mount 绑定预设）' },
  { key: 'agentTeams', level: 'L3', providedBy: 'team/agent-team', summary: 'agent 团队编排' },
  { key: 'auxiliaryModel', level: 'L2', providedBy: '@deepseek-ai/dsh-auxiliary-model（bundle 行 auxiliary-model）', summary: '辅助任务槽位与模型选择' },
  { key: 'modelController', level: 'L2', providedBy: 'api/model-controller', summary: '模型目录控制面（宿主可选挂载）' },
  { key: 'piAiProviders', level: 'L3', providedBy: 'llm/pi-ai', summary: 'Pi AI 供应方注册' },
  { key: 'subagentModelSelection', level: 'L2', providedBy: 'subagent/tool-subagent', summary: '子代理模型选择策略' },
  { key: 'planMode', level: 'L3', providedBy: 'plan/plan-mode', summary: '计划模式（官方构造需强制 section 配置）' },
  { key: 'permissionPresets', level: 'L2', providedBy: 'interaction/permission-presets', summary: '审批档位预设（宿主审批策略面可桥接）' },
  { key: 'actionCards', level: 'L3', providedBy: 'interaction/action-cards', summary: '动作卡渲染（渲染层）' },
  { key: 'messageFeedback', level: 'L2', providedBy: 'feedback/message-feedback', summary: '消息反馈' },
  { key: 'sessionFeedback', level: 'L2', providedBy: 'feedback/command-feedback', summary: '命令反馈' },
  { key: 'jobController', level: 'L2', providedBy: 'api/job-controller', summary: '后台任务控制面（宿主任务表可桥接）' },
  { key: 'terminalController', level: 'L2', providedBy: 'api/terminal-controller', summary: '终端控制面' },
  { key: 'schedule', level: 'L2', providedBy: 'schedule/schedule', summary: '定时任务' },
  { key: 'execHostOption', level: 'L3', providedBy: 'exec-host/exec-host', summary: '执行主机选项提供' },
  { key: 'execHostPolicy', level: 'L3', providedBy: 'exec-host/exec-host', summary: '执行主机策略' },
  { key: 'execHosts', level: 'L3', providedBy: 'exec-host/exec-host', summary: '执行主机注册与控制面' },
  // info 网络与连接
  { key: 'web', level: 'L1', providedBy: '@deepseek-ai/dsh-web（bundle 行 web，仅注册表；默认 provider 与工具行保持禁用）', summary: '网络能力提供方注册表（生态插件可注册 search/fetch provider）' },
  { key: 'webServer', level: 'L1', providedBy: '@deepseek-ai/dsh-host-webserver', summary: '插件 Web 服务器（官方包承载插件 HTTP 面板与静态资源）' },
  { key: 'webApp', level: 'L3', providedBy: 'bundle/web-app', summary: 'Web 应用装配' },
  { key: 'webhookRuntime', level: 'L2', providedBy: 'experimental/webhook', summary: 'Webhook 运行时' },
  { key: 'remoteAccess', level: 'L3', providedBy: 'api/remote-access', summary: '远程访问（需跨设备连接面）' },
  { key: 'remoteConfig', level: 'L3', providedBy: 'api/remote-config', summary: '远端配置快照' },
  { key: 'connectors', level: 'L3', providedBy: 'connector/connector', summary: '连接器注册与生命周期' },
  { key: 'im', level: 'L3', providedBy: 'im/im', summary: '即时通讯消息接入' },
  { key: 'imConnector', level: 'L3', providedBy: 'im/im-connector', summary: '即时通讯连接器' },
  { key: 'imConnectorController', level: 'L3', providedBy: 'api/im-connector-controller', summary: '即时通讯连接器控制面' },
  { key: 'sidechat', level: 'L3', providedBy: 'experimental/sidechat', summary: '会话侧聊' },
  { key: 'deviceHub', level: 'L3', providedBy: 'device/device-hub', summary: '设备发现与配对' },
  { key: 'ssh', level: 'L3', providedBy: 'ssh/ssh', summary: 'SSH 连接' },
  { key: 'liveshareShares', level: 'L3', providedBy: 'experimental/liveshare', summary: '实时共享' },
  // info typert / typertGateway 已由官方行（dsh-typert-registry / dsh-api-gateway）实际挂载，
  //      归入主表 L1 目录，避免与主表重复登记
  // info 账号与连接器（cliAccounts / upstreamSkills / mcpManager 由宿主可选导入并按 schema 构造）
  { key: 'cliAccounts', level: 'L1', providedBy: '@deepseek-ai/dsh-cli-account', summary: 'CLI 账户登记与调用（装入官方包后自动挂载）' },
  { key: 'connectorAccounts', level: 'L3', providedBy: 'connector/connector-account', summary: '连接器账户（官方包不在依赖树）' },
  { key: 'upstreamSkills', level: 'L1', providedBy: '@deepseek-ai/dsh-upstream-skills', summary: '上游技能源（装入官方包后自动挂载）' },
  { key: 'deepseekAccount', level: 'L2', providedBy: 'account/deepseek-account', summary: '账户信息（宿主账户体系可桥接）' },
  { key: 'deepseekAuth', level: 'L2', providedBy: 'account/deepseek-auth', summary: '账户鉴权（宿主鉴权体系可桥接）' },
  { key: 'credentialsController', level: 'L2', providedBy: 'api/settings-controller', summary: '凭据管理控制面' },
  { key: 'settingsController', level: 'L2', providedBy: 'api/settings-controller', summary: '设置控制面（宿主设置体系可桥接）' },
  { key: 'configEditor', level: 'L2', providedBy: 'boot/config-editor', summary: '配置编辑' },
  // info MCP
  { key: 'mcpManager', level: 'L1', providedBy: '@deepseek-ai/dsh-mcp-manager', summary: 'MCP 服务器管理（装入官方包后自动挂载）' },
  { key: 'mcpClientHost', level: 'L2', providedBy: 'mcp/mcp-client', summary: 'MCP 客户端宿主' },
  { key: 'mcpAccounts', level: 'L3', providedBy: 'mcp/mcp-account', summary: 'MCP 账户' },
  { key: 'mcpResources', level: 'L2', providedBy: 'mcp/mcp-resources', summary: 'MCP 资源面' },
  // info 平台能力（渲染层/桌面专属）
  { key: 'browserUse', level: 'L3', providedBy: 'browser-use/browser-use', summary: '浏览器自动化（需渲染层浏览器上下文）' },
  // info 桌面控制（官方行提供）：provider 单槽 + 访问面 + 程序表 + 帧转发/预览
  { key: 'computerUse', level: 'L1', providedBy: '@deepseek-ai/dsh-computer-use', summary: '桌面控制 provider 单槽（cua-runtime 组首行提供）' },
  { key: 'cuaEnabled', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '桌面控制开关（关闭时该键视为未提供）' },
  { key: 'cuaInputPreference', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '系统键鼠拦截偏好' },
  { key: 'cuaPreviewPreference', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '窗口预览偏好' },
  { key: 'cuaAnimationPreference', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '操作动画偏好' },
  { key: 'cuaAccess', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '桌面控制访问面（权限/应用/窗口/输入）' },
  { key: 'cuaPrograms', level: 'L1', providedBy: '@deepseek-ai/dsh-cua', summary: '桌面控制程序表（PTC 程序生命周期）' },
  { key: 'frameForwarding', level: 'L1', providedBy: '@deepseek-ai/dsh-frame-forwarding', summary: '窗口帧转发通道' },
  { key: 'appCast', level: 'L1', providedBy: '@deepseek-ai/dsh-app-cast', summary: '窗口预览与会话应用流' },
  { key: 'appCastOverlays', level: 'L3', providedBy: 'client/app-cast-overlays', summary: '桌面预览叠加层（渲染层）' },
  { key: 'sharedTexture', level: 'L1', providedBy: '@deepseek-ai/dsh-shared-texture', summary: '共享纹理桥（客户端纹理面）' },
  { key: 'cuaCompanionLauncher', level: 'L3', providedBy: 'computer-use/companion-launcher', summary: '桌面控制伴随程序启动器' },
  { key: 'textToSpeech', level: 'L2', providedBy: 'speech/text-to-speech', summary: '语音合成' },
  { key: 'readAloud', level: 'L2', providedBy: 'speech/read-aloud', summary: '朗读状态与播放控制' },
  { key: 'speechToText', level: 'L3', providedBy: 'experimental/speech-to-text', summary: '语音转写' },
  { key: 'speechController', level: 'L3', providedBy: 'experimental/api-speech-to-text', summary: '语音控制面' },
  { key: 'lsp', level: 'L3', providedBy: 'lsp/lsp', summary: '语言服务（宿主 LSP 体系自有）' },
  { key: 'forge', level: 'L3', providedBy: 'experimental/forge', summary: '产物生成' },
  { key: 'forgePanel', level: 'L3', providedBy: 'experimental/client-ui-forge', summary: '产物面板（渲染层）' },
  { key: 'forgeSession', level: 'L3', providedBy: 'experimental/forge-session', summary: '产物会话' },
  { key: 'officeKit', level: 'L3', providedBy: 'document/office-kit', summary: '办公文档工具集' },
  { key: 'inspector', level: 'L3', providedBy: 'experimental/inspector', summary: '调试检查器' },
  { key: 'hmr', level: 'L3', providedBy: 'boot/hmr', summary: '插件热更新（本仓按需重启加载）' },
  { key: 'headlessStartup', level: 'L3', providedBy: '(未定位)', summary: '无头启动装配' },
  { key: 'cotTranslation', level: 'L3', providedBy: 'experimental/client-ui-cot-translation', summary: '思维链翻译（渲染层）' },
  { key: 'translator', level: 'L3', providedBy: 'experimental/translator', summary: '翻译服务' },
  { key: 'deepseekChatImport', level: 'L3', providedBy: 'experimental/deepseek-chat-import', summary: '聊天记录导入' },
  { key: 'claudeCodeMods', level: 'L3', providedBy: 'experimental/claude-code-mods', summary: 'CLI 模式扩展' },
  // info 存储与配额
  { key: 'storage', level: 'L2', providedBy: 'storage/storage', summary: '通用存储（宿主 electron-store 可桥接）' },
  { key: 'storageDomain', level: 'L2', providedBy: 'storage/storage-domain', summary: '分域存储' },
  { key: 'spillStore', level: 'L3', providedBy: 'spill/spill', summary: '溢出存储（工具结果外置策略）' },
  { key: 'otel', level: 'L3', providedBy: 'telemetry/otel', summary: 'OpenTelemetry 上报' },
  { key: 'productTelemetry', level: 'L2', providedBy: 'host/product-telemetry-otel', summary: '产品遥测（宿主可关闭）' },
  { key: 'productAnalytics', level: 'L3', providedBy: 'client/product-analytics', summary: '产品分析（渲染层）' },
  // info 管理面与插件体系
  { key: 'pluginManager', level: 'L2', providedBy: 'boot/plugin-manager', summary: '插件管理（宿主插件面板自有）' },
  { key: 'pluginInventory', level: 'L1', providedBy: '@deepseek-ai/dsh-host-plugin-inventory', summary: 'Loader 插件清单投影（渲染层读取原生 provider 启用态）' },
  { key: 'pluginMarket', level: 'L3', providedBy: 'boot/plugin-market', summary: '插件市场' },
  { key: 'pluginRecommendations', level: 'L3', providedBy: 'extensions/plugin-recommendations', summary: '插件推荐' },
  { key: 'pluginRegistryProbe', level: 'L3', providedBy: 'client/plugin-registry-probe', summary: '插件注册探测（渲染层）' },
  { key: 'clientModules', level: 'L3', providedBy: 'client/modules', summary: '客户端模块装载（渲染层）' },
  { key: 'config', level: 'L3', providedBy: 'client/modules', summary: '客户端配置（渲染层）' },
  { key: 'fileUploads', level: 'L3', providedBy: 'client/ui-attachment', summary: '文件上传（渲染层）' },
  { key: 'remoteConnection', level: 'L3', providedBy: 'client/remote-connection', summary: '远程连接（渲染层）' },
];
