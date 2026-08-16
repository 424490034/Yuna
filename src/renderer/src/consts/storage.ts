export { StoreStorageKey } from '../../../main/consts';

export enum StorageKey {
  Token = 'TOKEN',
  /** 外部终端 WS token（TOTP 验证后颁发） */
  WsToken = 'WS_TOKEN',
  ProjectFoldEnables = 'PROJECT_FOLDENABLES',
  MacOSTheme = 'MACOS_THEME',
  MacOSBrightness = 'MACOS_BRIGHTNESS',
  MacOSQuickDockItems = 'MACOS_QUICK_DOCK_ITEMS',
  MacOSIconSize = 'MACOS_ICON_SIZE',
  MacOSShowDesktopIcons = 'MACOS_SHOW_DESKTOP_ICONS',
  MacOSPureWallpaperMode = 'MACOS_PURE_WALLPAPER_MODE',
  MacOSPerformanceMonitorEnabled = 'MACOS_PERFORMANCE_MONITOR_ENABLED',
  MacOSAudioVisualizationEnabled = 'MACOS_AUDIO_VISUALIZATION_ENABLED',
  MacOSAudioVisualizationVariant = 'MACOS_AUDIO_VISUALIZATION_VARIANT',
  MacOSAudioVisualizationAudioSource = 'MACOS_AUDIO_VISUALIZATION_AUDIO_SOURCE',
  MacOSKKOrbFixedPositionEnabled = 'MACOS_KK_ORB_FIXED_POSITION_ENABLED',
  MacOSKKOrbPosition = 'MACOS_KK_ORB_POSITION',
  MacOSKKOrbEnabled = 'MACOS_KK_ORB_ENABLED',
  MacOSKKOrbVoiceEnabled = 'MACOS_KK_ORB_VOICE_ENABLED',
  MacOSKKOrbVoiceEngine = 'MACOS_KK_ORB_VOICE_ENGINE',

  /** 记事本编辑器主题 */
  NotepadTheme = 'NOTEPAD_EDITOR_THEME',

  /** AI 面板局部主题（深/浅色） */
  AiSharedTheme = 'AI_SHARED_THEME',
  /** AI 面板右侧面板开合状态 */
  AiRightPanelOpen = 'AI_RIGHT_PANEL_OPEN',
  /** AI 面板右侧面板活跃面板 ID */
  AiRightPanelActivePanelId = 'AI_RIGHT_PANEL_ACTIVE_PANEL_ID',
  /** AI 面板思考过程显隐 */
  AiShowThinking = 'AI_SHOW_THINKING',
  /** AI 面板工具调用显隐 */
  AiShowTools = 'AI_SHOW_TOOLS',
  /** Chat Composer 上次选择的模型 ID */
  ChatLastSelectedModel = 'CHAT_LAST_SELECTED_MODEL',
  /** AI 助手运行时设置（按 agentId 索引的会话级偏好：Web 搜索/思考强度/知识库） */
  AiAssistantRuntimeSettings = 'AI_ASSISTANT_RUNTIME_SETTINGS',
}
