export enum IpcMainKey {
  IpcExample = 'ipc-example',
  // 本地 LLM 管理窗口订阅状态推送
  LocalLlmSubscribe = 'local-llm:subscribe',
  // 本地 LLM 管理窗口退订状态推送
  LocalLlmUnsubscribe = 'local-llm:unsubscribe',
  // 本地 LLM 管理窗口主动拉取快照
  LocalLlmSnapshotRequest = 'local-llm:snapshot:request',
  // 本地 LLM 主进程向订阅窗口推送快照
  LocalLlmSnapshotChanged = 'local-llm:snapshot:changed',
  // 打开本地 LLM 模块文件夹选择框
  LocalLlmPickModuleFolder = 'local-llm:module:pick-folder',
  // 打开本地 LLM 模块文件选择框
  LocalLlmPickModuleFile = 'local-llm:module:pick-file',
  // 打开本地 LLM 数据集输入文件选择框
  LocalLlmPickDatasetInput = 'local-llm:dataset:pick-input',
  // 打开 Super Agent 模块文件夹选择框
  SuperAgentPickModuleFolder = 'super-agent:module:pick-folder',
  MinMainWindow = 'min-main-window',
  MaxMainWindow = 'max-main-window',
  RestoreWindow = 'restore-window',
  ExitMainWindow = 'exit-main-window',
  // info 桌宠拖动开始（渲染层 -> 主进程；记录光标与窗口起点）
  PetDragStart = 'pet:drag-start',
  // info 桌宠拖动位移（渲染层 -> 主进程；按光标位移移动实体小窗并跨屏夹取）
  PetMoveWindow = 'pet:move-window',
  // info 桌宠拖动落定（渲染层 invoke -> 主进程贴边判定并返回宠物位置）
  PetFinishDrag = 'pet:finish-drag',
  // info 桌宠贴边唤出（渲染层 invoke -> 主进程回到贴边前位置）
  PetWakeWindow = 'pet:wake-window',
  // info 桌宠窗口尺寸同步（渲染层 invoke -> 主进程按宠物尺寸/看板模式重算边界）
  PetSetWindowSize = 'pet:set-window-size',
  // info 桌宠铺放布局推送（主进程 -> 渲染层；宠物/看板窗口内坐标）
  PetBoardLayout = 'pet:board-layout',
  // info 桌宠窗口跟随（渲染层 -> 主进程；按本体屏幕坐标设置该实例窗口内容区边界）
  PetSetContentBounds = 'pet:set-content-bounds',
  // info 桌宠跨窗碰撞站场（主进程 -> 渲染层；全部实例屏幕坐标/速度广播）
  PetFlightStates = 'pet:flight-states',
  // info 桌宠碰撞结果转发（渲染层 -> 主进程；命中方把动量转给目标窗口）
  PetCollideResult = 'pet:collide-result',
  // info 桌宠被撞通知（主进程 -> 渲染层；目标窗口接收动量）
  PetHit = 'pet:hit',
  // info 桌宠屏幕几何（渲染层 invoke -> 主进程；显示器工作区并集/逐屏列表）
  PetScreenGeometry = 'pet:screen-geometry',
  // info 桌宠碎碎念跨窗触发（主实例调度 -> 主进程转发 -> 目标实例窗口执行）
  PetWhisperTrigger = 'pet:whisper-trigger',
  // info 桌宠可交互矩形上报（渲染层 -> 主进程；光标轮询穿透判定数据源）
  PetHitArea = 'pet:hit-area',
  // info 桌宠设置补拉（渲染层订阅就绪后请求主进程补推快照，消除 ready-to-show 竞态丢推）
  PetSettingsSync = 'pet:settings-sync',
  // info 桌宠工作态补发（渲染层工作事件订阅就绪后请求主进程补推进行中任务，消除启动竞态）
  PetWorkStateSync = 'pet:work-state-sync',
  // info 桌宠实例状态快照上报（渲染层 500ms 周期 -> 主进程缓存；对外 state 长轮询数据源）
  PetStateReport = 'pet:state-report',
  // info 桌宠托盘动作下发（主进程 -> 渲染层；渲染层转 pet-menu:action 总线消费）
  PetTrayAction = 'pet:tray-action',
  // info 主窗口主题变化上报（渲染层 -> 主进程；主进程缓存并转发给桌宠窗口）
  PetDesktopTheme = 'pet:desktop-theme',
  // info 桌宠窗口主题补拉（渲染层 -> 主进程；订阅就绪后请求补发当前主题）
  PetDesktopThemeSync = 'pet:desktop-theme-sync',
  // info 后端服务就绪信号（主进程 -> 渲染进程推送）
  BackendReady = 'backend:ready',
  // info 查询后端服务是否就绪（渲染进程 invoke -> 主进程应答）
  BackendIsReady = 'backend:is-ready',
  EdgeWindowOpen = 'edge-window-open',
  EdgeWindowMinimize = 'edge-window-minimize',
  EdgeWindowToggleMaximize = 'edge-window-toggle-maximize',
  EdgeWindowClose = 'edge-window-close',
  EdgeWindowIsMaximized = 'edge-window-is-maximized',
  EdgeWindowGetBounds = 'edge-window-get-bounds',
  EdgeWindowSetBounds = 'edge-window-set-bounds',
  TerminalIntegrationWindowOpen = 'terminal-integration-window-open',
  TerminalIntegrationWindowMinimize = 'terminal-integration-window-minimize',
  TerminalIntegrationWindowToggleMaximize = 'terminal-integration-window-toggle-maximize',
  TerminalIntegrationWindowClose = 'terminal-integration-window-close',
  TerminalIntegrationWindowIsMaximized = 'terminal-integration-window-is-maximized',
  TerminalIntegrationWindowGetBounds = 'terminal-integration-window-get-bounds',
  TerminalIntegrationWindowSetBounds = 'terminal-integration-window-set-bounds',
  // info 终端集成窗口新增 Pane
  TerminalIntegrationPaneOpen = 'terminal-integration-pane-open',
  IdeWindowOpen = 'ide-window-open',
  // info Super-agent（OSA vendored）窗口打开（与 IDE 平级的独立应用窗口）
  OsaWindowOpen = 'osa-window-open',
  // info Super-agent 窗口移动：渲染层头部手动拖动时按光标屏幕坐标差增量移动（无边框窗口的拖动兜底）
  OsaWindowMove = 'osa-window-move',
  // info Super-agent 窗口自身的窗框控制（最小化 / 最大化切换 / 关闭）
  OsaWindowMinimize = 'osa-window-minimize',
  OsaWindowToggleMaximize = 'osa-window-toggle-maximize',
  OsaWindowClose = 'osa-window-close',
  IdeWindowMinimize = 'ide-window-minimize',
  IdeWindowToggleMaximize = 'ide-window-toggle-maximize',
  IdeWindowClose = 'ide-window-close',
  IdeWindowIsMaximized = 'ide-window-is-maximized',
  IdeWindowGetBounds = 'ide-window-get-bounds',
  IdeWindowSetBounds = 'ide-window-set-bounds',
  // info 拖出编辑器开新窗（渲染层 invoke -> 主进程创建窗口）
  IdeEditorWindowCreate = 'ide-editor-window-create',
  // info IDE 窗口打开参数推送（单例复用窗口时联动切换工作区）
  IdeWindowOpenParams = 'ide-window-open-params',
  NodeSocketMessage = 'node-socket-message',
  OpenFileDialog = 'open-file-dialog',
  OpenSeleteFile = 'open-selete-file',
  OpenFile = 'open-file',
  OpenFileInFolder = 'open-file-in-folder',
  DialogOpen = 'dialog:open',
  ShellOpenPath = 'shell:openPath',
  ShellOpenExternal = 'shell:openExternal',
  ShellShowItemInFolder = 'shell:showItemInFolder',
  // info 子任务缩略图执行
  ThumbnailChildWork = 'thumbnail-child-work',
  // info cmd终端执行
  TerminalCreate = 'terminal-create',
  // info 创建共享终端会话
  TerminalSessionCreate = 'terminal-session-create',
  // info 挂载共享终端会话
  TerminalSessionAttach = 'terminal-session-attach',
  // info 卸载共享终端会话
  TerminalSessionDetach = 'terminal-session-detach',
  // info 写入共享终端会话
  TerminalSessionInput = 'terminal-session-input',
  // info 调整共享终端会话尺寸
  TerminalSessionResize = 'terminal-session-resize',
  // info 关闭共享终端会话
  TerminalSessionClose = 'terminal-session-close',
  // info 共享终端会话输出
  TerminalSessionOutput = 'terminal-session-output',
  // info 共享终端会话退出
  TerminalSessionExit = 'terminal-session-exit',
  // info 指令执行监听
  CodeListen = 'code-listen',
  // info 指令拉取执行终端
  CodeRunStart = 'code-run-start',
  // info 通过右键菜单打开软件
  FileOpened = 'file-opened',
  // info 监听后台调用软件内终端
  windowTerminalOrder = 'window-terminal-order',
  // info 监听视频转码结束时通信
  VideoTaskFormatListen = 'video-task-format-listen',

  // info 下载相关
  HandleDownload = 'handle-download',
  DownloadProgress = 'download-progress',
  DownloadCompleted = 'download-completed',
  DownloadFailed = 'download-failed',
  // info Edge/Terminal AI 流式 chunk/done/error 事件通道
  EdgeAIStreamChunk = 'edge-ai-stream:chunk',
  EdgeAIStreamDone = 'edge-ai-stream:done',
  EdgeAIStreamError = 'edge-ai-stream:error',
  AIHelperV2EventSubscribe = 'ai-helper-v2-event-subscribe',
  AIHelperV2EventUnsubscribe = 'ai-helper-v2-event-unsubscribe',
  AIHelperV2Event = 'ai-helper-v2-event',
  AIHelperV2TaskSkillsSnapshot = 'ai-helper-v2-task-skills-snapshot',
  AIHelperV2TaskProgress = 'ai-helper-v2-task-progress',
  // info AIHelper V2 状态查询
  AIHelperV2ProfileRotationStatus = 'ai-helper-v2-profile-rotation-status',
  AIHelperV2FailoverStatus = 'ai-helper-v2-failover-status',
  AIHelperV2SubagentEvents = 'ai-helper-v2-subagent-events',
  AIHelperV2SkillsRefreshStatus = 'ai-helper-v2-skills-refresh-status',
  AIHelperV2FollowupQueueStatus = 'ai-helper-v2-followup-queue-status',
  AIHelperV2LogFiles = 'ai-helper-v2-log-files',
  AIHelperV2LogContent = 'ai-helper-v2-log-content',
  AIHelperV2LogPrune = 'ai-helper-v2-log-prune',
  AIHelperV2ConfigSnapshots = 'ai-helper-v2-config-snapshots',
  AIHelperV2ConfigSnapshotCreate = 'ai-helper-v2-config-snapshot-create',
  AIHelperV2ConfigSnapshotRestore = 'ai-helper-v2-config-snapshot-restore',
  AIHelperV2ConfigSnapshotDelete = 'ai-helper-v2-config-snapshot-delete',
  AIHelperV2SecurityAudit = 'ai-helper-v2-security-audit',
  AIHelperV2SecurityScore = 'ai-helper-v2-security-score',
  AIHelperV2TraceCurrent = 'ai-helper-v2-trace-current',
  AIHelperV2InjectMessage = 'ai-helper-v2-inject-message',
  AIHelperV2DiagnosticEvent = 'ai-helper-v2-diagnostic-event',
  AIHelperV2DiagnosticSubscribe = 'ai-helper-v2-diagnostic-subscribe',
  AIHelperV2DiagnosticUnsubscribe = 'ai-helper-v2-diagnostic-unsubscribe',
  AIInteractiveToolConfirm = 'ai-interactive-tool-confirm',

  // ! Gateway 服务
  // info 启动 Gateway 服务
  GatewayStart = 'gateway-start',
  // info 停止 Gateway 服务
  GatewayStop = 'gateway-stop',
  // info 获取 Gateway 状态
  GatewayStatus = 'gateway-status',
  // info 广播事件
  GatewayBroadcast = 'gateway-broadcast',
  // info 更新 Gateway 配置
  GatewayConfigUpdate = 'gateway-config-update',
  // info 探测 Gateway
  GatewayProbe = 'gateway-probe',
  // info 获取 Gateway 快照
  GatewaySnapshot = 'gateway-snapshot',
  // info 检查 Gateway 就绪状态
  GatewayReadiness = 'gateway-readiness',

  // ! Channel 服务
  // info 获取 Channel 状态
  ChannelStatus = 'channel-status',
  // info 启动 Channel
  ChannelStart = 'channel-start',
  // info 停止 Channel
  ChannelStop = 'channel-stop',
  // info 工具审批响应统一通道（F36）
  AIToolApprovalRespond = 'ai:tool-approval:respond',

  // ! 壁纸窗口
  // info 音量调节
  WallpaperVideoMuted = 'wallpaper-video-muted',
  // info 指定窗口音量调节
  AssignWallpaperVideoMuted = 'assign-wallpaper-video-muted',
  // info 上一曲
  WallpaperVideoLastCheckout = 'wallpaper-video-last-checkout',
  // info 下一曲
  WallpaperVideoNextCheckout = 'wallpaper-video-next-checkout',
  // info 播放/暂停
  WallpaperVideoPlayOrPause = 'wallpaper-video-play-or-pause',
  // info 壁纸运行态挂起/恢复通知（锁屏、息屏等场景）
  WallpaperVisibilityChange = 'wallpaper-visibility-change',
  // info 快进/后退
  WallpaperVideoFastForwardOrBack = 'wallpaper-video-fast-forward-or-back',
  // info 指定播放
  WallpaperVideoAssignedPlay = 'wallpaper-video-assigned-play',
  // info 合辑切换逻辑
  WallpaperVideoPlayerListCheckout = 'wallpaper-video-player-list-checkout',
  // info 通知主窗口刷新配置
  WallpaperPostToMainRefreshControl = 'wallpaper-post-to-main-refresh-control',

  // info 截图
  ShotScreenHideWin = 'shot-screen-hide-win',
  ShotScreenShowWin = 'shot-screen-show-win',
  ShotScreenFocusDisplay = 'shot-screen-focus-display',
  // info 截图渲染层已挂载（主进程据此补投当前截图载荷，规避按需建窗时的首帧竞态）
  ShotScreenRendererReady = 'shot-screen-renderer-ready',

  // info macOS壁纸设置变更通知
  MacOSSettingsChanged = 'macos-settings-changed',
  WallpaperAttachConfigChanged = 'wallpaper-attach-config-changed',
  // info macOS快捷方式变更通知
  MacOSQuickDockChanged = 'macos-quick-dock-changed',

  // info 日志相关
  LoggerDebug = 'logger-debug',
  LoggerInfo = 'logger-info',
  LoggerWarn = 'logger-warn',
  LoggerError = 'logger-error',

  // info 录全屏
  RecorderFullScreenDownloadVideo = 'recorder-full-screen-download-video',
  // info 录音文件保存
  RecordingFileSave = 'recording-file-save',
  // info 录音文件转码为MP3并保存
  RecordingFileConvertToMp3 = 'recording-file-convert-to-mp3',

  // ! OpenClaw 模块 IPC
  // info Gateway 管理
  OpenClawGatewayStart = 'openclaw-gateway-start',
  OpenClawGatewayStop = 'openclaw-gateway-stop',
  OpenClawGatewayStatus = 'openclaw-gateway-status',
  OpenClawGatewayRestart = 'openclaw-gateway-restart',
  OpenClawGatewayInfo = 'openclaw-gateway-info',
  OpenClawGatewayHealth = 'openclaw-gateway-health',

  // info Agent 管理
  OpenClawAgentsList = 'openclaw-agents-list',
  OpenClawAgentsDetail = 'openclaw-agents-detail',
  OpenClawAgentsCreate = 'openclaw-agents-create',
  OpenClawAgentsEdit = 'openclaw-agents-edit',
  OpenClawAgentsDel = 'openclaw-agents-del',

  // info Channel 管理
  OpenClawChannelsList = 'openclaw-channels-list',
  OpenClawChannelsDetail = 'openclaw-channels-detail',
  OpenClawChannelsCreate = 'openclaw-channels-create',
  OpenClawChannelsEdit = 'openclaw-channels-edit',
  OpenClawChannelsDel = 'openclaw-channels-del',
  OpenClawChannelsConnect = 'openclaw-channels-connect',
  OpenClawChannelsDisconnect = 'openclaw-channels-disconnect',
  OpenClawChannelsStatus = 'openclaw-channels-status',

  // info Session 管理
  OpenClawSessionsList = 'openclaw-sessions-list',
  OpenClawSessionsDetail = 'openclaw-sessions-detail',
  OpenClawSessionsHistory = 'openclaw-sessions-history',
  OpenClawSessionsDel = 'openclaw-sessions-del',

  // info Skill 管理
  OpenClawSkillsList = 'openclaw-skills-list',
  OpenClawSkillsInstall = 'openclaw-skills-install',
  OpenClawSkillsUninstall = 'openclaw-skills-uninstall',
  OpenClawSkillsUpdate = 'openclaw-skills-update',
  OpenClawSkillsConfig = 'openclaw-skills-config',

  // info Provider 管理
  OpenClawProvidersList = 'openclaw-providers-list',
  OpenClawProvidersUpsert = 'openclaw-providers-upsert',
  OpenClawProvidersDel = 'openclaw-providers-del',

  // info Settings 管理
  OpenClawSettingsGet = 'openclaw-settings-get',
  OpenClawSettingsSet = 'openclaw-settings-set',

  // info Host API 代理
  HostApiFetch = 'openclaw-host-api-fetch',
  HostApiToken = 'openclaw-host-api-token',

  // ! Exec Approval 审批相关
  /** 获取审批队列 */
  OpenClawExecApprovalGetQueue = 'openclaw-exec-approval-get-queue',
  /** 解决审批 */
  OpenClawExecApprovalResolve = 'openclaw-exec-approval-resolve',
  /** 订阅审批事件流 */
  OpenClawExecApprovalSubscribe = 'openclaw-exec-approval-subscribe',
  /** 取消订阅审批事件流 */
  OpenClawExecApprovalUnsubscribe = 'openclaw-exec-approval-unsubscribe',
  /** 审批事件推送（主进程 -> 渲染进程） */
  OpenClawExecApprovalEvent = 'openclaw-exec-approval-event',

  // ! OpenClaw CLI 终端相关
  /** 检测 OpenClaw CLI 环境 */
  OpenClawCliDetect = 'openclaw-cli-detect',
  /** 创建 CLI 会话 */
  OpenClawCliSessionCreate = 'openclaw-cli-session-create',
  /** 销毁 CLI 会话 */
  OpenClawCliSessionDestroy = 'openclaw-cli-session-destroy',
  /** 发送输入到 CLI 会话 */
  OpenClawCliSessionInput = 'openclaw-cli-session-input',
  /** CLI 会话输出事件 */
  OpenClawCliSessionOutput = 'openclaw-cli-session-output',
  /** CLI 会话退出事件 */
  OpenClawCliSessionExit = 'openclaw-cli-session-exit',

  /** 显示保存文件对话框 */
  ShowSaveDialog = 'show-save-dialog',

  // ! 本地模型下载
  /** 本地模型下载进度推送（主进程 -> 渲染进程） */
  LocalModelDownloadProgress = 'local-model-download-progress',

  // ! MCP 工具调用
  McpToolCallProgress = 'mcp-tool-call-progress',
  /** MCP 连接状态事件推送（主进程 -> 渲染进程；替代每窗口常驻 SSE 长连接） */
  McpStatusChanged = 'mcp-status-changed',
  /** 查询 MCP 状态快照（渲染进程 invoke -> 主进程，消除订阅建立前的首帧竞态） */
  McpStatusSnapshot = 'mcp-status-snapshot',
  /** 渲染进程内存遥测上报（渲染进程 invoke -> 主进程；每窗口周期采样，落盘供崩溃回溯） */
  RendererMemoryReport = 'renderer-memory-report',

  // ! 本地 TTS 连续 PCM 流
  /** PCM 流帧推送（主进程 -> 渲染进程；替代每窗口常驻 SSE 长连接） */
  IdeVoicePcmFrame = 'ide-voice-pcm-frame',
  /** 声明订阅 PCM 流（渲染进程 invoke -> 主进程；仅需要播放时订阅，避免常态占用） */
  IdeVoicePcmAttach = 'ide-voice-pcm-attach',
  /** 解除 PCM 流订阅（渲染进程 invoke -> 主进程） */
  IdeVoicePcmDetach = 'ide-voice-pcm-detach',

  // ! dsh 插件远端流（Host 服务 async generator 端点）
  /** 打开一条远端流（渲染进程 invoke -> 主进程；args 末尾由主进程补 signal） */
  DshRemoteStreamAttach = 'dsh-remote-stream-attach',
  /** 关闭一条远端流（渲染进程 invoke -> 主进程） */
  DshRemoteStreamDetach = 'dsh-remote-stream-detach',
  /** 远端流帧推送（主进程 -> 渲染进程；{streamId,seq,value} 或 {streamId,done,error}） */
  DshRemoteStreamFrame = 'dsh-remote-stream-frame',

  // ! 语音讨论事件流 IPC（替代渲染层常驻 SSE 长连接）
  /** 声明订阅讨论事件流（渲染进程 invoke -> 主进程；首帧回快照，随后逐事件推送） */
  DiscussionEventsAttach = 'ai-discussion-events-attach',
  /** 解除讨论事件流订阅（渲染进程 invoke -> 主进程） */
  DiscussionEventsDetach = 'ai-discussion-events-detach',
  /** 讨论事件帧推送（主进程 -> 渲染进程；{streamId, event} 或 {streamId, done, error}） */
  DiscussionEventsFrame = 'ai-discussion-events-frame',

  // ! 协作 guest 事件流 IPC（替代渲染层 fetch 常驻 SSE 流）
  /** 声明订阅协作事件流（渲染进程 invoke -> 主进程；首帧补快照帧，随后逐帧推送） */
  CollabEventsAttach = 'ide-collab-events-attach',
  /** 解除协作事件流订阅（渲染进程 invoke -> 主进程） */
  CollabEventsDetach = 'ide-collab-events-detach',
  /** 协作事件帧推送（主进程 -> 渲染进程；{streamId, payload} 或 {streamId, done, error}） */
  CollabEventsFrame = 'ide-collab-events-frame',

  // ! dsh 共享纹理渲染层桥
  /** 主进程向渲染层发送共享纹理传输（主进程 -> 渲染层） */
  SharedTexture = 'dsh-shared-texture',
  /** 渲染层回传纹理导入结果（渲染层 -> 主进程） */
  SharedTextureImported = 'dsh-shared-texture-imported',
  /** 渲染层回传纹理引用释放（渲染层 -> 主进程） */
  SharedTextureReleased = 'dsh-shared-texture-released',

  // ! 桌面应用扫描
  /** 扫描进度推送（主进程 -> 渲染进程） */
  DesktopLnkScanProgress = 'desktop-lnk-scan-progress',
  /** 查询扫描状态（渲染进程 invoke -> 主进程） */
  DesktopLnkScanState = 'desktop-lnk-scan-state',

  // ! 编码 CLI 工具变更广播
  /** 二进制工具安装/升级/卸载变更推送（主进程 -> 渲染进程刷新版本状态） */
  BinaryToolChanged = 'binary-tool-changed',
  /** 托管进程状态变更推送（DSH / Hermes Dashboard 运行态，替代渲染层轮询） */
  ManagedToolStatusChanged = 'managed-tool-status-changed',
  /** 知识库索引任务进度推送（状态/进度变化时推送，渲染层合帧刷新，替代 1.5s/2s 轮询） */
  KnowledgeProgressChanged = 'yuna-shell:knowledgeProgress',

  /** 下载引擎监控事件推送（任务/速度/引擎/通知/Tracker/NAT） */
  Aria2MonitorEvent = 'aria2-monitor-event',
  /** 外部下载协议请求 */
  Aria2ProtocolUrl = 'aria2-protocol-url',
  /** 下载中心系统入口事件（主进程 -> 渲染进程） */
  DownloadCenterIngress = 'download-center-ingress',
  /** 下载中心系统入口消费就绪（渲染进程 -> 主进程） */
  DownloadCenterIngressReady = 'download-center-ingress-ready',
  DownloadCenterCommandState = 'download-center-command-state',
}

export enum StoreStorageKey {
  Token = 'TOKEN',
  ProjectName = 'PROJECTNAME',
  // info 本地数据缓存专属key
  LocalCacheStore = 'LOCAL_CACHE_STORE',
  // info 本地服务端口
  LocalServePort = 'LOCAL_SERVE_PORT',
  // info Yuna 独立浏览器窗口配置（UA/代理/指纹等）
  YunaBrowserConfigStore = 'YUNA_BROWSER_CONFIG_STORE',
  // info IDE Yuna 应用设置（语言/配色/编辑器等，独立窗口共享）
  IdeYunaSettingsStore = 'IDE_YUNA_SETTINGS_STORE',
  // info IDE Yuna 通用偏好键值（原渲染层 localStorage 全量迁移目标）
  IdeYunaPreferencesStore = 'IDE_YUNA_PREFERENCES_STORE',
  // info IDE Yuna 内置 agent 会话（线程/消息持久化）
  IdeYunaChatStore = 'IDE_YUNA_CHAT_STORE',
  // info IDE Yuna 工作区状态（当前目录/最近列表持久化）
  IdeYunaWorkspaceStore = 'IDE_YUNA_WORKSPACE_STORE',
  // info DSH 官方工作区登记、归档与成员顺序（与 IDE 当前工作区快照分开演进）
  IdeYunaDshWorkspaceRegistry = 'IDE_YUNA_DSH_WORKSPACE_REGISTRY',
  // info IDE Yuna Token 用量事件（用量统计面板数据源）
  IdeYunaUsageStore = 'IDE_YUNA_USAGE_STORE',
  // info IDE Yuna 插件容器（已安装/市场/自定义根目录）
  IdeYunaPluginStore = 'IDE_YUNA_PLUGIN_STORE',
  // info IDE Yuna 已知市场记录（多源市场缓存元数据）
  IdeYunaMarketplaceStore = 'IDE_YUNA_MARKETPLACE_STORE',
  // info IDE Yuna 插件 MCP overrides（server id → 启停/自启覆盖）
  IdeYunaPluginMcpOverrides = 'IDE_YUNA_PLUGIN_MCP_OVERRIDES',
  // info IDE Yuna 插件配置（规范化安装目录 → 插件配置对象）
  IdeYunaPluginConfig = 'IDE_YUNA_PLUGIN_CONFIG',
  // info IDE Yuna 宿主组合行配置（行 id → 配置对象；如 ui-cua 开关与偏好）
  IdeYunaHostRowConfig = 'IDE_YUNA_HOST_ROW_CONFIG',
  // info IDE Yuna 宿主组合行一次性迁移标记（迁移 id → 是否已完成）
  IdeYunaHostRowConfigMigrations = 'IDE_YUNA_HOST_ROW_CONFIG_MIGRATIONS',
  // info IDE Yuna 插件市场自动更新模式（off/notify/auto）
  IdeYunaPluginAutoUpdate = 'IDE_YUNA_PLUGIN_AUTO_UPDATE',
  // info IDE Yuna dsh 版本豁免（pkg@version → 宿主版线；安装闸门放行记录）
  IdeYunaDshExemptions = 'IDE_YUNA_DSH_EXEMPTIONS',
  // info IDE Yuna 插件构建放行选择（市场:插件名 → allow/deny）
  IdeYunaPluginBuildApprovals = 'IDE_YUNA_PLUGIN_BUILD_APPROVALS',
  // info IDE Yuna 工作区级设置覆盖层（按工作区身份键覆盖全局设置）
  IdeYunaSettingsWorkspaceStore = 'IDE_YUNA_SETTINGS_WORKSPACE_STORE',
  IdeYunaTeamStore = 'IDE_YUNA_TEAM_STORE',
  IdeYunaAgentSnapshots = 'IDE_YUNA_AGENT_SNAPSHOTS',
  // info IDE Yuna 会话置顶标识列表（按会话 id 持久化，跨重启恢复）
  IdeYunaSessionPins = 'IDE_YUNA_SESSION_PINS',
  // info Yuna 浏览器抓包 AI 分析记录（最近分析列表持久化）
  YunaBrowserAnalysisStore = 'YUNA_BROWSER_ANALYSIS_STORE',
  // info 软件基础配置
  ElectronControlStore = 'ELECTRONCONTROLSTORE',
  // info 项目基础配置
  ProjectControlStore = 'PROJECTCONTROLSTORE',
  // info AI配置
  AIControlStore = 'AICONTROLSTORE',
  AIAuthProfilesStore = 'AI_AUTH_PROFILES_STORE',
  // info OpenClaw配置
  OpenClawControlStore = 'OPENCLAW_CONTROL_STORE',
  // info Binary 工具偏好存储（customTools / toolStates）
  BinaryPreferenceStore = 'BINARY_PREFERENCE_STORE',
  // info AI对话主表
  AIConversationStore = 'AI_CONVERSATION_STORE',
  // info AI对话消息子表
  AIMessageStore = 'AI_MESSAGE_STORE',
  // info AI知识库表
  AIKnowledgeStore = 'AI_KNOWLEDGE_STORE',
  // info AI知识库 - 知识项表
  AIKnowledgeItemStore = 'AI_KNOWLEDGE_ITEM_STORE',
  // info AI知识库 - 知识块表
  AIKnowledgeChunkStore = 'AI_KNOWLEDGE_CHUNK_STORE',
  // info AI知识库 - 分组表
  AIKnowledgeGroupStore = 'AI_KNOWLEDGE_GROUP_STORE',
  // info AI知识库 - 幂等性表
  AIKnowledgeIdempotencyStore = 'AI_KNOWLEDGE_IDEMPOTENCY_STORE',
  // info AI知识库 - 挂载表（项目/会话级）
  AIKnowledgeMountStore = 'AI_KNOWLEDGE_MOUNT_STORE',
  // info AI知识库 - 回写提取任务表（outbox）
  AIKnowledgeWritebackJobStore = 'AI_KNOWLEDGE_WRITEBACK_JOB_STORE',
  // info AI知识库 - 回写候选表（审核写入）
  AIKnowledgeWritebackCandidateStore = 'AI_KNOWLEDGE_WRITEBACK_CANDIDATE_STORE',
  // info AI知识库 - 知识项版本表（仅 AI 沉淀 note 项）
  AIKnowledgeItemVersionStore = 'AI_KNOWLEDGE_ITEM_VERSION_STORE',
  // info AI知识库 - 相似度阈值默认值一次性迁移标记
  AIKnowledgeRagDefaultsMigrated = 'AI_KNOWLEDGE_RAG_DEFAULTS_MIGRATED',

  // info Skills 管理器配置
  SkillManagerStore = 'SKILL_MANAGER_STORE',
  // info Skills 安装器 - 技能主表
  SkillStore = 'SKILL_STORE',
  // info Skills 安装器 - Agent 技能关联表
  SkillAgentStore = 'SKILL_AGENT_STORE',

  // info MCP 服务器配置
  McpServerStore = 'MCP_SERVER_STORE',
  // info MCP 内置 server 全局设置
  McpBuiltinSettingsStore = 'MCP_BUILTIN_SETTINGS_STORE',
  // info Feature 设置
  FeatureSettingsStore = 'FEATURE_SETTINGS_STORE',
  // info 本地模型设置（下载源等）
  LocalModelsSettingsStore = 'LOCAL_MODELS_SETTINGS_STORE',
  // info 本地模型整合包配置（根目录、挂载记录与接管资源）
  LocalModelPackSettingsStore = 'LOCAL_MODEL_PACK_SETTINGS_STORE',
  // info Filee 文件转换设置（运行时安装目录等）
  FileeSettingsStore = 'FILEE_SETTINGS_STORE',
  // info GPT-SoVITS 本地语音合成设置（引擎目录/数据目录/语速等）
  GptSovitsSettingsStore = 'GPTSOVITS_SETTINGS_STORE',

  // info 业务项目数据库
  ProjectManageStore = 'PROJECTMANAGESTORE',
  // info 业务项目数据库 - 子表 => 项目自定义指令
  ProjectManageCustomOrdersStore = 'PROJECT_MANAGE_CUSTOM_ORDERS_STORE',
  // info 业务项目数据库 - 子表 => 项目快捷启动指令
  ProjectManageQuickStartStore = 'PROJECT_MANAGE_QUICK_START_STORE',
  // info 业务项目数据库 - 子表 => 项目前端项目专属表
  ProjectManageWebStore = 'PROJECT_MANAGE_WEB_STORE',
  // info 业务项目数据库 - 子表 => 项目集主表
  ProjectGroupStore = 'PROJECT_GROUP_STORE',
  // info 业务项目数据库 - 子表 => 项目集成员关联表
  ProjectGroupMemberStore = 'PROJECT_GROUP_MEMBER_STORE',

  // info 剪贴板历史数据库
  ClipboardHistoryStore = 'CLIPBOARD_HISTORY_STORE',
  // info 项目埋点数据库
  ProjectEventTrackStore = 'EVENTTRACKSTORE',
  // info 视频转码任务数据库
  VideoTaskListStore = 'VIDEOTASKLISTSTORE',
  // info 视频转码配置数据库
  VideoTaskConfigStore = 'VIDEOTASKCONFIGSTORE',
  // info 视频转码进度数据库
  VideoFormatPregoressStore = 'VIDEOFORMATPREGORESSSTORE',
  // info 通用任务进度数据库（uuid 键控）
  GeneralProgressStore = 'GENERAL_PROGRESS_STORE',
  // info 视频基本信息缓存快捷
  VideoInfoCacheStore = 'VIDEO_INFO_CACHE_STORE',
  // info 系统快捷展开数据库
  SystemQuickOpenStore = 'SYSTEMQUICKOPENSTORE',
  // info 桌面/系统快捷应用数据库
  ShortcutAppDataBase = 'SHORTCUT-APP-DATA-BASE',
  // info 桌面图标数据快照
  WindowDesktopLnkStore = 'WINDOW_DESKTOP_LNK_STORE',
  // info 乐享壁纸数据库
  WallpaperDataBase = 'WALLPAPER-DATA-BASE',
  // info 乐享壁纸配置库
  WallpaperPlayControl = 'WALLPAPER-PLAY-CONTROL',
  // info 乐享壁纸播放列表组
  WallpaperVideoPlayList = 'WALLPAPER-VIDEO-PLAY-LIST',
  // info 乐享壁纸播放列表绑定关系表
  WallpaperVideoPlayToList = 'WALLPAPER-VIDEO-PLAY-TO-LIST',
  // info DLNA 上传配置库
  DLNAUploadConfigStore = 'DLNA_UPLOAD_CONFIG_STORE',
  // info DLNA 手机遥控上传记录库
  DLNARemoteUploadRecordStore = 'DLNA_REMOTE_UPLOAD_RECORD_STORE',
  // info DLNA 手机遥控连接码配置库
  DLNARemoteConnectionCodeStore = 'DLNA_REMOTE_CONNECTION_CODE_STORE',
  // info 乐享壁纸窗口附加配置
  WallpaperAttachConfig = 'WALLPAPER_ATTACH_CONFIG',
  // info 桌面托盘图标数据快照
  WindowDesktopTrayLnkStore = 'WINDOW_DESKTOP_TRAY_LNK_STORE',
  // info 桌面应用扫描签名缓存
  WindowDesktopScanCache = 'WINDOW_DESKTOP_SCAN_CACHE',

  // info 共享文件-任务数据库
  ShareFileTaskStore = 'SHARE_FILE_TASK_STORE',

  // info 监听 - 软件应答机
  ListenToResponderStore = 'LISTEN_TO_RESPONDER_STORE',
  // info LTC歌词工具配置
  LTCConfigStore = 'LTC_CONFIG_STORE',
  // info 视频集主表
  VideoCollectionStore = 'VIDEO_COLLECTION_STORE',
  // info 视频集绑定子表
  VideoToCollectionStore = 'VIDEO_TO_COLLECTION_STORE',
  // info 视频集绑定表
  VideoToCollectionAssetStore = 'VIDEO_TO_COLLECTION_ASSET_STORE',
  // info 拼装任务数据库
  VideoComposeTaskListStore = 'VIDEO_COMPOSE_TASK_LIST_STORE',
  // info 拼装配置数据库
  VideoComposeTaskConfigStore = 'VIDEO_COMPOSE_TASK_CONFIG_STORE',
  // info macOS壁纸设置数据库
  MacOSWallpaperSettingsStore = 'MACOS_WALLPAPER_SETTINGS_STORE',
  // info macOS快捷方式数据库
  MacOSQuickDockStore = 'MACOS_QUICK_DOCK_STORE',
  // info 录音全局配置数据库
  RecordingConfigStore = 'RECORDING_CONFIG_STORE',
  // info 录音历史数据库
  RecordingHistoryStore = 'RECORDING_HISTORY_STORE',
  // info Edge书签节点数据库
  EdgeBookmarkNodeStore = 'EDGE_BOOKMARK_NODE_STORE',
  // info Edge历史记录数据库
  EdgeHistoryStore = 'EDGE_HISTORY_STORE',
  // info Edge Electron设置数据库
  EdgeElectronSettingsStore = 'EDGE_ELECTRON_SETTINGS_STORE',
  // info Edge Favicon缓存数据库
  EdgeFaviconCacheStore = 'EDGE_FAVICON_CACHE_STORE',

  // info 群聊房间数据库
  GroupChatRoomStore = 'GROUP_CHAT_ROOM_STORE',
  // info 群聊成员数据库
  GroupChatMemberStore = 'GROUP_CHAT_MEMBER_STORE',
  // info 群聊角色主表
  GroupChatRoleStore = 'GROUP_CHAT_ROLE_STORE',
  // info 群聊角色绑定关系表
  GroupChatRoleBindingStore = 'GROUP_CHAT_ROLE_BINDING_STORE',
  // info 群聊消息表
  GroupChatMessageStore = 'GROUP_CHAT_MESSAGE_STORE',
  // info 群聊公司主表
  GroupChatCompanyStore = 'GROUP_CHAT_COMPANY_STORE',
  // info 群聊公司策略子表
  GroupChatCompanyPolicyStore = 'GROUP_CHAT_COMPANY_POLICY_STORE',
  // info 群聊任务主表
  GroupChatTaskStore = 'GROUP_CHAT_TASK_STORE',
  // info 群聊子任务子表
  GroupChatSubTaskStore = 'GROUP_CHAT_SUB_TASK_STORE',
  // info 群聊提及事件表
  GroupChatMentionStore = 'GROUP_CHAT_MENTION_STORE',
  // info 群聊汇总表
  GroupChatSummaryStore = 'GROUP_CHAT_SUMMARY_STORE',
  // info 群聊编排快照表
  GroupChatOrchestrationSnapshotStore = 'GROUP_CHAT_ORCHESTRATION_SNAPSHOT_STORE',
  // info 群聊工作流归档表
  GroupChatWorkflowRecordStore = 'GROUP_CHAT_WORKFLOW_RECORD_STORE',
  // info 群聊策略主表
  GroupChatStrategyStore = 'GROUP_CHAT_STRATEGY_STORE',
  // info 群聊策略变更历史表
  GroupChatStrategyHistoryStore = 'GROUP_CHAT_STRATEGY_HISTORY_STORE',

  // info 渠道配置存储
  ChannelConfigsStore = 'CHANNEL_CONFIGS_STORE',
  // info 渠道线程绑定存储
  ChannelThreadBindingStore = 'CHANNEL_THREAD_BINDING_STORE',
  // info 渠道工作区编排任务存储
  ChannelOrchestrationTaskStore = 'CHANNEL_ORCHESTRATION_TASK_STORE',
  // info API 网关 Key 存储
  GatewayApiKeysStore = 'GATEWAY_API_KEYS_STORE',
  // info 网关自动生成 API Key 存储（明文，供中间件与 CLI env 同域校验）
  GatewayAutoApiKeyStore = 'GATEWAY_AUTO_API_KEY_STORE',
  // info API 网关模型别名存储
  GatewayModelAliasesStore = 'GATEWAY_MODEL_ALIASES_STORE',
  // info API 网关用量存储
  GatewayUsageStore = 'GATEWAY_USAGE_STORE',
  // info 本地模型网关配置存储（多网关配置 + 启用态 + 展示地址选择）
  LocalModelGatewayStore = 'LOCAL_MODEL_GATEWAY_STORE',

  // info 联网搜索配置存储
  WebSearchConfigStore = 'WEB_SEARCH_CONFIG_STORE',

  // info 定时任务配置存储（定时 Agent 任务已下线，存储键保留，数据不迁移）
  ScheduledTaskStore = 'SCHEDULED_TASK_STORE',

  // info 自主任务调度器任务表存储
  SchedulerTaskStore = 'SCHEDULER_TASK_STORE',

  // info 通用定时提示任务表存储
  ScheduledPromptStore = 'SCHEDULED_PROMPT_STORE',

  // info 编码 CLI 配置存储
  CodeCliStore = 'CODE_CLI_STORE',

  // info 编码 CLI ACP 握手能力缓存存储
  AcpHandshakeCatalogStore = 'ACP_HANDSHAKE_CATALOG_STORE',

  // info TOTP 绑定存储
  TotpBindsStore = 'TOTP_BINDS_STORE',

  // info Agent 配置存储（agent 表）
  AgentStore = 'agent',
  // info 渠道配置存储（agent_channel 表）
  AgentChannelStore = 'agent_channel',
  // info 渠道任务订阅存储（agent_channel_task 表）
  AgentChannelTaskStore = 'agent_channel_task',

  // info 外部终端连接访问配置存储
  RemoteTerminalAccessStore = 'REMOTE_TERMINAL_ACCESS_STORE',

  // info OneBot 进阶功能风险确认标记
  OnebotRiskAck = 'ONEBOT_RISK_ACK',
}
