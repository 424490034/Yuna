// todo 带/socket/为socket专属路由 会自动注册
export enum NodeIPCServerUrl {
  Message = '/message',
  ListenToResponder = '/listen/to/responder',

  // info 系统全局配置接口
  SystemGlobalQuery = '/system/global/query',
  // info 开启/关闭桌面应用快捷键注册
  SystemGlobalUpdateAppShortcut = '/system/global/update/appShortcut',
  // info 查询子 agent 活动尾流（transcript 增量行窗口）
  SystemGlobalGetActivityTail = '/system/global/get/activity/tail',

  // info AI配置相关接口
  AIControlQuery = '/ai/control/query',
  AIControlEdit = '/ai/control/edit',
  // info 模型账号账户/目录 RPC
  AiModelAccount = '/ai/model-account',

  // info OpenClaw配置相关接口
  OpenClawControlQuery = '/ai/openclawControl/query',
  OpenClawControlEdit = '/ai/openclawControl/edit',

  // info AI对话相关接口
  AIAudioTTS = '/ai/audio/tts',
  AIAudioSTT = '/ai/audio/stt',
  AIAudioSTTEndpoint = '/ai/audio/sttEndpoint',
  AIAudioSTTPreview = '/ai/audio/sttPreview',
  /** dsh 语音模型状态（SenseVoice 就绪判定 + 准备快照） */
  AIAudioDshSpeechStatus = '/ai/audio/dshSpeechStatus',
  /** dsh 语音模型准备（宿主 speechToText 服务 prepare 幂等入口） */
  AIAudioDshSpeechPrepare = '/ai/audio/dshSpeechPrepare',
  /** dsh 语音模型准备取消（下载中可中断） */
  AIAudioDshSpeechCancel = '/ai/audio/dshSpeechCancel',
  /** 语音讨论设置测试连接 */
  AiDiscussionVoiceTest = '/ai/discussion/voiceTest',
  /** 语音讨论会话指令（start/end/depth/setMuted） */
  AiDiscussionSession = '/ai/discussion/session',
  /** 语音讨论音频上行 */
  AiDiscussionAudio = '/ai/discussion/audio',
  /** 语音讨论 SSE 事件流（仅 GET，EventSource 只支持 GET） */
  AiDiscussionEvents = '/ai/discussion/events',

  // info AI会话管理（featureType 区分 Edge/Terminal/Desktop/Wallpaper）
  AISessionsList = '/ai/sessions/list',
  AISessionsGet = '/ai/sessions/get',
  AISessionsCreate = '/ai/sessions/create',
  AISessionsRename = '/ai/sessions/rename',
  AISessionsClear = '/ai/sessions/clear',
  AISessionsClearAll = '/ai/sessions/clearAll',

  // info AI知识库相关接口
  AIKnowledgeCreate = '/ai/knowledge/create',
  AIKnowledgeList = '/ai/knowledge/list',
  AIKnowledgeDetail = '/ai/knowledge/detail',
  AIKnowledgeEdit = '/ai/knowledge/edit',
  AIKnowledgeDel = '/ai/knowledge/del',
  AIKnowledgeItemList = '/ai/knowledge/item/list',
  AIKnowledgeItemSearch = '/ai/knowledge/item/search',
  AIKnowledgeChunkList = '/ai/knowledge/chunk/list',
  AIKnowledgeReindex = '/ai/knowledge/reindex',
  AIKnowledgeItemStats = '/ai/knowledge/item/stats',
  AIKnowledgeItemAdd = '/ai/knowledge/item/add',
  AIKnowledgeItemAddFile = '/ai/knowledge/item/addFile',
  AIKnowledgeScanDirectory = '/ai/knowledge/scan-directory',
  AIKnowledgeGroupCreate = '/ai/knowledge/group/create',
  AIKnowledgeGroupList = '/ai/knowledge/group/list',
  AIKnowledgeGroupRename = '/ai/knowledge/group/rename',
  AIKnowledgeGroupDelete = '/ai/knowledge/group/delete',
  AIKnowledgeRestore = '/ai/knowledge/restore',
  AIKnowledgeConflictDetect = '/ai/knowledge/conflict/detect',
  AIKnowledgeItemDel = '/ai/knowledge/item/del',
  AIKnowledgeSearch = '/ai/knowledge/search',
  AIKnowledgeProgress = '/ai/knowledge/progress',
  AIKnowledgeItemProgress = '/ai/knowledge/progress/item',
  // info 知识库挂载（项目/会话级）
  AIKnowledgeMountList = '/ai/knowledge/mount/list',
  AIKnowledgeMountSave = '/ai/knowledge/mount/save',
  AIKnowledgeMountDelete = '/ai/knowledge/mount/delete',
  // info 知识库召回/回写设置
  AIKnowledgeSettings = '/ai/knowledge/settings',
  // info 知识回写候选审核与任务
  AIKnowledgeWritebackCandidateList = '/ai/knowledge/writeback/candidate/list',
  AIKnowledgeWritebackCandidateReview = '/ai/knowledge/writeback/candidate/review',
  AIKnowledgeWritebackJobList = '/ai/knowledge/writeback/job/list',
  AIKnowledgeWritebackJobRetry = '/ai/knowledge/writeback/job/retry',
  // info 向量模型配置管理
  AIKnowledgeVectorModelList = '/ai/knowledge/vector-model/list',
  AIKnowledgeVectorModelCreate = '/ai/knowledge/vector-model/create',
  AIKnowledgeVectorModelEdit = '/ai/knowledge/vector-model/edit',
  AIKnowledgeVectorModelDel = '/ai/knowledge/vector-model/del',
  AIKnowledgeVectorModelTest = '/ai/knowledge/vector-model/test',

  // info AI 桌宠窗口管理相关接口
  PetDesktopStatus = '/ai/petDesktop/status',
  PetDesktopOpen = '/ai/petDesktop/open',
  PetDesktopShow = '/ai/petDesktop/show',
  PetDesktopHide = '/ai/petDesktop/hide',
  // info 桌宠右键「退出」：彻底销毁窗口（hide 仅隐藏可再唤出）
  PetDesktopClose = '/ai/petDesktop/close',
  PetDesktopBoundsSet = '/ai/petDesktop/bounds/set',
  // info 桌宠点击气泡跳转 ide 会话
  PetDesktopFocusThread = '/ai/petDesktop/focus-thread',
  // info 桌宠右键跳转 ide 设置页桌宠区块
  PetDesktopOpenSettings = '/ai/petDesktop/open-settings',
  PetDesktopVoiceStatus = '/ai/petDesktop/voice-status',
  // info 桌宠用量报表即时构建（看板打开时刷新）
  PetDesktopUsageReport = '/ai/petDesktop/usage-report',
  PetSettingsUpdate = '/ai/petDesktop/settings/update',
  // info 桌宠对话记忆读写删（轮次成对删除/残留清理/专属线程映射）
  PetChatMemory = '/ai/petDesktop/chat-memory',
  // info 桌宠环境天气（IP 定位 + Open-Meteo 实况，30 分钟缓存）
  PetApiEnvironment = '/ai/petDesktop/environment',
  // info 桌宠图片附件保存/删除/解析（sha256 命名的本机落盘引用）
  PetAttachment = '/ai/petDesktop/attachment',
  // info 桌宠待办 CRUD（userData/pet-todos 落盘；排序/提醒档位由渲染层轮询消费）
  PetTodos = '/ai/petDesktop/todos',
  // info 桌宠对外 API 状态长轮询（叶子化 sections/pets + since 计数器）
  PetApiState = '/ai/petApi/state',
  // info 桌宠对外 API 说话通道（whisper / broadcast / bubble-clear）
  PetApiSay = '/ai/petApi/say',
  // info 桌宠对外 API 对话通道（send / read / delete / clear）
  PetApiChat = '/ai/petApi/chat',
  // info 桌宠对外 API 记忆残留（residual / residual-clear）
  PetApiChatMemory = '/ai/petApi/chat/memory',
  // info 桌宠对外 API 动作与位置（anim / playback / position / throw）
  PetApiMotion = '/ai/petApi/motion',
  // info 桌宠对外 API 睡眠与外部数据（sleep/wake/work-status/balance/environment/focus-session/reload）
  PetApiState2 = '/ai/petApi/state2',
  // info 桌宠对外 API 第三方菜单（item 注册 / events 读取即消费）
  PetApiMenu = '/ai/petApi/menu',
  // info 桌宠对外 API 占用锁（acquire / release / status）
  PetApiLock = '/ai/petApi/lock',
  // info 桌宠素材包市场（list / install / uninstall / cancel / status）
  PetPackMarket = '/ai/petDesktop/pack-market',

  // info 视频剪辑合成接口
  VideoClipAudioLoopToVideo = '/video/clip/audio/loop/to/video',
  VideoClipToMergeAudio = '/video/clip/to/merge/audio',
  VideoClipImageToVideo = '/video/clip/image/to/video',
  VideoClipImagesToVideo = '/video/clip/images/to/video',
  VideoClipAudiosToAudio = '/video/clip/audios/to/audio',
  VideoClipImageAndDynamicAudioMerge = '/video/clip/images/and/dynamic/audio/merge',
  VideoClipVideoAndDynamicAudioMerge = '/video/clip/video/and/dynamic/audio/merge',

  // info 系统工具接口
  FileToolFileScan = '/file/tool/fileScan',
  FileToolImageFormat = '/file/tool/imageFormat',
  FileToolFolderVerify = '/file/tool/folder/verify',
  FileToolImageCompress = '/file/tool/image/compress',
  FileToolVideoInfoTake = '/file/tool/video/infoTake',
  FileToolBatchVideoInfoTake = '/file/tool/batch/video/infoTake',

  // info 系统硬件模块信息
  ComputerBasicsConfig = '/computer/basicsInfo',
  CpuInfo = '/computer/cpu/info',
  GpuInfo = '/computer/gpu/info',
  NetworkInfo = '/computer/network/info',
  MemoryInfo = '/computer/memory/info',
  BatteryInfo = '/computer/battery/info',
  SystemInfo = '/computer/system/info',
  SystemFolderPaths = '/computer/system/folder/paths',

  // info 系统模块 - 扫描模块
  SystemScanYuanPlatformStart = '/system/scan/yuan-platform/start',
  SystemScanYuanPlatformStop = '/system/scan/yuan-platform/stop',
  SystemScanYuanPlatformInfo = '/system/scan/yuan-platform/info',

  // info 系统模块 快捷键模块
  SystemShortcutAppAdd = '/system/shortcut/app/add',
  SystemShortcutAppEdit = '/system/shortcut/app/edit',
  SystemShortcutAppQuery = '/system/shortcut/app/query',
  SystemShortcutAppDel = '/system/shortcut/app/del',
  SystemShortcutAppDetail = '/system/shortcut/app/detail',

  // info 系统模块 声音模块
  SystemVolumeUpdate = '/computer/loudness/update',
  SystemVolumeBasics = '/computer/loudness/query',
  SystemVolumeMute = '/computer/loudness/mute',

  // info 系统模块 电源模块
  SystemPowerUpdate = '/computer/power/update',
  SystemPowerQuery = '/computer/power/query',

  // info 系统模块 显示器模块
  SystemMonitorUpdate = '/computer/monitor/update',
  SystemMonitorQuery = '/computer/monitor/query',

  // info 系统模块 麦克风模块
  SystemMicrophoneUpdate = '/computer/microphone/update',
  SystemMicrophoneQuery = '/computer/microphone/query',

  // info 系统右键菜单 - 功能模块
  ContextMenuOpenCmd = '/contextMenu/basicsOrder/openCmd',
  ContextMenuOpenExplorer = '/contextMenu/basicsOrder/openExplorer',
  ContextMenuOpenPowerShell = '/contextMenu/basicsOrder/openPowerShell',
  ContextMenuOpenCodeCli = '/contextMenu/basicsOrder/openCodeCli',
  ContextMenuOpenVscode = '/contextMenu/basicsOrder/openVscode',
  ContextMenuOpenWeChat = '/contextMenu/basicsOrder/openWeChat',
  ContextMenuOpenIdea = '/contextMenu/basicsOrder/openIdea',
  ContextMenuOpenAndroidStudio = '/contextMenu/basicsOrder/openAndroidStudio',
  ContextMenuQueryProjectOrderOptions = '/contextMenu/project/queryOrderOptions',
  ContextMenuOpenProjectOrder = '/contextMenu/project/openProjectOrder',
  // info 系统右键菜单 - 桌面调用功能模块
  ContextMenuOpenDesktopApp = '/contextMenu/project/openDesktopApp',
  ContextMenuOpenDesktopExplorer = '/contextMenu/project/openDesktopExplorer',

  // info 项目管理全局配置相关接口地址
  ProjectControlQuery = '/project/control/query',
  ProjectControlEdit = '/project/control/edit',

  // info 项目管理相关接口地址
  ProjectNewBasicsInfoGet = '/project/newBasicsInfo/stat/info',
  ProjectLocalBasicsInfoGet = '/project/newBasicsInfo/stat/localInfo',
  CreateProject = '/project/newBasicsInfo/create',
  EditProject = '/project/newBasicsInfo/edit',
  ProjectTop = '/project/newBasicsInfo/top',
  DelProject = '/project/newBasicsInfo/del',
  BasicsProjectStat = '/project/statistics/stat',
  ProjectList = '/project/newBasicsInfo/query',
  CleanInvalidProject = '/project/newBasicsInfo/cleanInvalid',
  ProjectOrderOptions = '/project/newBasicsInfo/queryOrderOptions',
  ProjectPackage = '/project/newBasicsInfo/queryPackage',
  EditProjectQuickStartConfig = '/project/newBasicsInfo/editQuickStartConfig',
  ProjectDetail = '/project/newBasicsInfo/detail',
  // info 项目集相关接口地址
  ProjectGroupCreate = '/project/group/create',
  ProjectGroupQuery = '/project/group/query',
  ProjectGroupDetail = '/project/group/detail',
  ProjectGroupEdit = '/project/group/edit',
  ProjectGroupDel = '/project/group/del',
  ProjectGroupTop = '/project/group/top',
  // info 项目管理相关git接口地址
  ProjectGitCommitDiffQuery = '/project/newBasicsInfo/git/commitDiffQuery',
  ProjectGitBasicsQuery = '/project/newBasicsInfo/git/basicsQuery',
  ProjectGitFileQuery = '/project/newBasicsInfo/git/fileQuery',
  ProjectGitFileCodeQuery = '/project/newBasicsInfo/git/codeQuery',
  ProjectGitCommitsQuery = '/project/newBasicsInfo/git/commitsQuery',
  ProjectGitCommitsStat = '/project/newBasicsInfo/git/commitsStat',

  // info 项目内置指令相关接口逻辑
  ProjectOpenCmd = '/project/basicsOrder/openCmd',
  ProjectOpenExplorer = '/project/basicsOrder/openExplorer',
  ProjectOpenPowerShell = '/project/basicsOrder/openPowerShell',
  ProjectOpenVscode = '/project/basicsOrder/openVscode',
  ProjectOpenTrae = '/project/basicsOrder/openTrae',
  ProjectOpenCursor = '/project/basicsOrder/openCursor',
  ProjectOpenWeChat = '/project/basicsOrder/openWeChat',
  ProjectOpenIdea = '/project/basicsOrder/openIdea',
  ProjectOpenAndroidStudio = '/project/basicsOrder/openAndroidStudio',

  // info 视频转码模块 - 视频转码配置相关
  VideoConfigQuery = '/video/task/config/query',
  VideoConfigEdit = '/video/task/config/add',

  // info DLNA 上传配置相关
  DLNAUploadConfigQuery = '/dlna/upload/config/query',
  DLNAUploadConfigEdit = '/dlna/upload/config/edit',
  // info DLNA 手机遥控器 - 查询连接码
  DLNARemoteQueryConnectionCode = '/dlna/remote/connection-code/query',
  // info DLNA 手机遥控器 - 编辑连接码
  DLNARemoteEditConnectionCode = '/dlna/remote/connection-code/edit',
  // info DLNA 手机遥控器 - 重置连接码
  DLNARemoteRegenerateConnectionCode = '/dlna/remote/connection-code/regenerate',
  // info DLNA 手机遥控器 - 创建会话
  DLNARemoteCreateSession = '/dlna/remote/session/create',
  // info DLNA 手机遥控器 - 编辑远程配置
  DLNARemoteEditConfig = '/dlna/remote/config/edit',
  // info DLNA 手机遥控器 - 查询远程配置
  DLNARemoteQueryConfig = '/dlna/remote/config/query',

  // info 视频转码模块 - 视频转码列表相关
  VideoTaskAdd = '/video/task/add',
  VideoTaskQuery = '/video/task/query',
  VideoTaskEdit = '/video/task/edit',
  VideoTaskDel = '/video/task/del',

  // info 视频转码模块 - 视频转码进度相关
  VideoFormatStart = '/video/format/start',
  VideoFormatQuery = '/video/format/query',
  VideoFormatProgress = '/socket/video/format/progress',
  VideoFfmpegStatus = '/video/ffmpeg/status',

  // info 视频拼装模块（视频+音频+字幕）
  VideoComposeConfigQuery = '/video/compose/config/query',
  VideoComposeConfigEdit = '/video/compose/config/edit',
  VideoComposeTaskAdd = '/video/compose/task/add',
  VideoComposeTaskQuery = '/video/compose/task/query',
  VideoComposeTaskEdit = '/video/compose/task/edit',
  VideoComposeTaskDel = '/video/compose/task/del',
  VideoComposeStart = '/video/compose/start',
  VideoComposeProgressQuery = '/video/compose/progress/query',
  VideoComposeProgress = '/socket/video/compose/progress',

  // info 乐享壁纸模块
  WallpaperQuery = '/wallpaper/query',
  WallpaperStartup = '/wallpaper/startup',
  // info 壁纸 AI 接口
  WallpaperAISkills = '/wallpaper/ai/skills',
  WallpaperAIRecommend = '/wallpaper/ai/recommend',
  WallpaperAIStyleMatch = '/wallpaper/ai/styleMatch',
  WallpaperAIKeywords = '/wallpaper/ai/keywords',
  VideoScreenshot = '/VideoScreenshot/get',
  VideoBatchScreenshot = '/VideoScreenshot/batch/get',

  // info 截图相关接口
  ScreenshotCapture = '/screenshot/capture',
  ScreenshotSave = '/screenshot/save',
  ScreenshotCopy = '/screenshot/copy',
  ScreenshotCancel = '/screenshot/cancel',
  ScreenshotGetDisplays = '/screenshot/displays',
  ScreenshotWindows = '/screenshot/windows',

  // info 全屏录制相关接口
  RecorderFullOpen = '/recorder/full/open',
  RecorderFullClose = '/recorder/full/close',
  RecorderFullShow = '/recorder/full/show',
  RecorderFullHide = '/recorder/full/hide',
  RecorderFullDownloadVideo = '/recorder/full/download/video',
  // 获取桌面捕获源（主显示器）
  RecorderFullGetDesktopSource = '/recorder/full/get/desktop/source',

  // info 乐享壁纸模块 - 列表增删改查
  DesktopWallpaperAdd = '/desktop/wallpaper/add',
  DesktopWallpaperBatchAdd = '/desktop/wallpaper/batch/add',
  DesktopWallpaperDel = '/desktop/wallpaper/del',
  DesktopWallpaperEdit = '/desktop/wallpaper/edit',
  DesktopWallpaperQuery = '/desktop/wallpaper/query',
  DesktopWallpaperDetail = '/desktop/wallpaper/detail',
  // info 乐享壁纸模块 - 配置器
  DesktopPlayControlQuery = '/desktop/play/control/query',
  DesktopPlayControlEdit = '/desktop/play/control/edit',
  // info 乐享壁纸模块 - 壁纸窗口通信
  // DesktopWallpaperBackVideo = '/desktop/wallpaper/back/video',
  DesktopWallpaperFastForwardVideo = '/desktop/wallpaper/fastForward',
  DesktopWallpaperLastVideo = '/desktop/wallpaper/last/video',
  DesktopWallpaperNextVideo = '/desktop/wallpaper/next/video',
  DesktopWallpaperEditControl = '/desktop/wallpaper/edit/control',
  DesktopWallpaperPlayVideo = '/desktop/wallpaper/play/video',
  DesktopWallpaperAssignPlayVideo = '/desktop/wallpaper/assign/play/video',
  DesktopWallpaperOpenOrClose = '/desktop/wallpaper/openOrClose',
  DesktopWallpaperEditAssignVolume = '/desktop/wallpaper/edit/assign/volume',
  DesktopWallpaperEditPlayerList = '/desktop/wallpaper/edit/playerList',
  // info 乐享壁纸模块 - 视频播放列表组
  DesktopWallpaperPlayListAdd = '/desktop/wallpaper/playList/add',
  DesktopWallpaperPlayListEdit = '/desktop/wallpaper/playList/edit',
  DesktopWallpaperPlayListDel = '/desktop/wallpaper/playList/del',
  DesktopWallpaperPlayListQuery = '/desktop/wallpaper/playList/query',
  DesktopWallpaperPlayListDelAssignVideo = '/desktop/wallpaper/playList/del/assign/video',
  DesktopWallpaperPlayListBindAssignVideo = '/desktop/wallpaper/playList/bind/assign/video',

  // info 乐享壁纸模块 - 壁纸窗口附加配置
  DesktopWallpaperAttachConfigQuery = '/desktop/wallpaper/attachConfig/query',
  DesktopWallpaperAttachConfigEdit = '/desktop/wallpaper/attachConfig/edit',
  DesktopWallpaperAttachConfigDiagnostic = '/desktop/wallpaper/attachConfig/diagnostic',
  DesktopWallpaperAttachConfigRebuildWindow = '/desktop/wallpaper/attachConfig/rebuildWindow',
  DesktopWallpaperWindowsVersionQuery = '/desktop/wallpaper/attachConfig/windowsVersion',

  // info 乐享壁纸模块 - 壁纸窗口列表
  DesktopWallpaperWindowsQuery = '/desktop/wallpaper/windows/query',

  // info 系统快捷打开模块
  SystemFileQuickAdd = '/systemFile/quickAdd',
  SystemFileQuickQuery = '/systemFile/quickQuery',

  // info PowerShell模块
  PowerShellStart = '/powerShell/start',
  PowerShellStop = '/powerShell/stop',
  PowerShellNext = '/powerShell/next',
  PowerShellPrev = '/powerShell/prev',
  PowerShellGoto = '/powerShell/goto',
  PowerShellGetCurrent = '/powerShell/getCurrent',

  // info 桌面管理 AI 接口
  DesktopAISkills = '/desktop/ai/skills',
  DesktopAIOrganize = '/desktop/ai/organize',
  DesktopAIClassify = '/desktop/ai/classify',
  DesktopAIWallpaperSuggest = '/desktop/ai/wallpaperSuggest',

  // info 翻译服务接口
  AppAITranslate = '/app/ai/translate',
  // info 翻译历史记录接口
  TranslateHistoryAdd = '/translate/history/add',
  TranslateHistoryList = '/translate/history/list',
  TranslateHistoryDelete = '/translate/history/delete',
  TranslateHistoryClear = '/translate/history/clear',

  // info 翻译 - 导出到笔记
  TranslateExport = '/translate/export',
  // info 系统桌面模块
  DesktopLnk = '/desktop/lnk',
  DesktopControlPanel = '/desktop/controlPanel',
  DesktopFileExplorer = '/desktop/fileExplorer',
  DesktopMyComputer = '/desktop/myComputer',
  DesktopNetwork = '/desktop/network',
  DesktopRecycleBin = '/desktop/recycleBin',
  DesktopTrashFile = '/desktop/trashFile',
  DesktopSetting = '/desktop/setting',
  DesktopDownloads = '/desktop/downloads',
  DesktopOpenFile = '/desktop/openFile',
  CommonFilesRootPath = '/common/files/root-path',
  CommonFilesList = '/common/files/list',
  CommonFilesOpen = '/common/files/open',
  CommonFilesDelete = '/common/files/delete',
  CommonFilesDownload = '/common/files/download',
  CommonFilesUpload = '/common/files/upload',
  CommonFilesDrop = '/common/files/drop',
  CommonFilesPasteClipboard = '/common/files/paste-clipboard',

  // info 蓝牙/WLAN 设备持续监听（socket 专属）
  BluetoothWatcherStart = '/socket/bluetooth/watcher/start',
  BluetoothWatcherStop = '/socket/bluetooth/watcher/stop',
  WlanWatcherStart = '/socket/wlan/watcher/start',
  WlanWatcherStop = '/socket/wlan/watcher/stop',

  // info 局域网共享文件模块
  ShareFolderAdd = '/share/folder/add',
  ShareFolderDel = '/share/folder/del',
  ShareFolderList = '/share/folder/list',
  ShareFolderEdit = '/share/folder/edit',
  ShareFolderInfo = '/share/folder/info',
  ShareFolderEditStatus = '/share/folder/edit/status',
  ShareFolderStartAllTask = '/share/folder/start/all/task',
  ShareFolderStopAllTask = '/share/folder/stop/all/task',
  ShareFolderClearAllTask = '/share/folder/clear/all/task',
  ShareFolderEditExtendJsonStatus = '/share/folder/edit/extend/json/status',
  ShareFolderEditAutoStartStatus = '/share/folder/edit/auto/start/status',
  ShareFolderEditFolderListenStatus = '/share/folder/edit/folder/listen/status',

  // info 宿主应用级设置
  AppSettingsLoad = '/app/settings/load',
  AppSettingsSave = '/app/settings/save',
  AppRestart = '/app/restart',

  // info Aria2下载管理模块
  // 应用管理接口
  Aria2LoadConfig = '/aria2/app/load/config',
  Aria2LoadPreferences = '/aria2/app/load/preferences',
  Aria2LoadDirectoryPreferences = '/aria2/app/load/directory-preferences',
  Aria2SavePreference = '/aria2/app/save/preference',
  Aria2SaveDirectoryPreferences = '/aria2/app/save/directory-preferences',
  Aria2SaveRestartPreference = '/aria2/app/save/restart-preference',
  Aria2GetAppInfo = '/aria2/app/info',
  Aria2OpenAppFolder = '/aria2/app/open-folder',
  Aria2OpenTaskFolder = '/aria2/task/folder/open',
  Aria2OpenExternalLink = '/aria2/app/open-external',
  Aria2GetAdvancedInfo = '/aria2/advanced/info',
  Aria2RevealRpcSecret = '/aria2/advanced/rpc-secret/reveal',
  Aria2ResetRpcSecret = '/aria2/advanced/rpc-secret/reset',
  Aria2SaveEnginePersistence = '/aria2/advanced/engine-persistence',

  // 任务管理接口 - 添加任务
  Aria2PreflightUrlTask = '/aria2/task/preflight/url',
  Aria2AddUriTask = '/aria2/task/add/uri',
  Aria2AddTorrentTask = '/aria2/task/add/torrent',

  // 任务管理接口 - 任务控制
  Aria2PauseTask = '/aria2/task/pause',
  Aria2ResumeTask = '/aria2/task/resume',
  Aria2RestartTask = '/aria2/task/restart',
  Aria2RemoveTask = '/aria2/task/remove',
  Aria2ForcePauseTask = '/aria2/task/force/pause',
  Aria2BatchPauseTask = '/aria2/task/batch/pause',
  Aria2BatchResumeTask = '/aria2/task/batch/resume',
  Aria2BatchRemoveTask = '/aria2/task/batch/remove',
  Aria2PauseAllTask = '/aria2/task/pause/all',
  Aria2ResumeAllTask = '/aria2/task/resume/all',

  // 任务管理接口 - 任务查询
  Aria2GetTaskStatus = '/aria2/task/status',
  Aria2GetActiveTaskList = '/aria2/task/active/list',
  Aria2GetWaitingTaskList = '/aria2/task/waiting/list',
  Aria2GetStoppedTaskList = '/aria2/task/stopped/list',
  Aria2GetTaskFiles = '/aria2/task/files',
  Aria2GetTaskOptions = '/aria2/task/options',
  Aria2GetTaskPeers = '/aria2/task/peers',
  Aria2LookupPeerGeo = '/aria2/peer/geo',
  Aria2ChangeTaskTrackers = '/aria2/task/trackers/change',
  Aria2ChangeTaskOptions = '/aria2/task/options/change',
  Aria2PurgeTaskResult = '/aria2/task/result/purge',
  Aria2RemoveTaskResult = '/aria2/task/result/remove',
  Aria2ReAddTask = '/aria2/task/readd',
  Aria2StopSeeding = '/aria2/task/seed/stop',
  Aria2CheckTaskFileExists = '/aria2/task/file/exists',
  Aria2OpenTaskFile = '/aria2/task/file/open',
  Aria2GetTaskMagnet = '/aria2/task/magnet',
  Aria2MoveTasks = '/aria2/task/move',
  Aria2BatchReAddTask = '/aria2/task/batch/readd',
  Aria2BatchStopSeeding = '/aria2/task/batch/seed/stop',
  Aria2GetTaskRequestPrefill = '/aria2/task/request/prefill',
  Aria2ChangeBtStorage = '/aria2/task/storage/change',
  Aria2GetBtStorageOperation = '/aria2/task/storage/operation',
  Aria2CancelBtStorageOperation = '/aria2/task/storage/cancel',

  // 配置管理接口
  Aria2ChangeGlobalOptions = '/aria2/config/global/options/change',
  Aria2SpeedLimitGetState = '/aria2/speed-limit/state',
  Aria2SpeedLimitSetTurtle = '/aria2/speed-limit/turtle',
  Aria2SpeedLimitSetProfile = '/aria2/speed-limit/profile',
  Aria2SpeedLimitEstimateFromPeak = '/aria2/speed-limit/estimate-from-peak',
  Aria2SpeedLimitRunSpeedTest = '/aria2/speed-limit/speed-test',
  Aria2ProxyImportSystem = '/aria2/proxy/import-system',
  Aria2ProxyValidate = '/aria2/proxy/validate',
  Aria2ProxyGetApplied = '/aria2/proxy/applied',
  Aria2GetCompletionShutdown = '/aria2/shutdown/get-state',
  Aria2SetCompletionShutdown = '/aria2/shutdown/set-enabled',
  Aria2CancelCompletionShutdown = '/aria2/shutdown/cancel',
  Aria2DownloadPluginsList = '/aria2/plugins/list',
  Aria2DownloadPluginToggle = '/aria2/plugins/toggle',
  Aria2DownloadPluginConfig = '/aria2/plugins/config',
  Aria2DownloadPluginOrder = '/aria2/plugins/order',
  Aria2DownloadPluginLogs = '/aria2/plugins/logs',
  Aria2DownloadPluginInstall = '/aria2/plugins/install',
  Aria2DownloadPluginUpdate = '/aria2/plugins/update',
  Aria2DownloadPluginUninstall = '/aria2/plugins/uninstall',
  Aria2DownloadPluginDiagnostics = '/aria2/plugins/diagnostics',
  Aria2DownloadPluginCommand = '/aria2/plugins/command',
  Aria2DownloadPluginPermissions = '/aria2/plugins/permissions',
  Aria2DownloadPluginMarketplace = '/aria2/plugins/marketplace',
  Aria2DownloadPluginMarketplaceSource = '/aria2/plugins/marketplace/source',
  Aria2DownloadPluginMarketplaceRemote = '/aria2/plugins/marketplace/remote',
  Aria2DownloadPluginMarketplaceRemoteRefresh = '/aria2/plugins/marketplace/remote/refresh',
  Aria2DownloadPluginMarketplaceRemoteInstall = '/aria2/plugins/marketplace/remote/install',
  Aria2DownloadPluginMarketplaceRemoteUpdate = '/aria2/plugins/marketplace/remote/update',
  Aria2MediaDownloads = '/aria2/media/downloads',
  Aria2MediaCreate = '/aria2/media/create',
  Aria2MediaDownloadCancel = '/aria2/media/cancel',
  Aria2MediaDownloadPause = '/aria2/media/pause',
  Aria2MediaDownloadResume = '/aria2/media/resume',
  Aria2MediaDownloadRetry = '/aria2/media/retry',
  Aria2MediaDownloadClear = '/aria2/media/clear',
  Aria2MediaMergeSegments = '/aria2/media/merge/segments',
  Aria2MediaMerge = '/aria2/media/merge',
  Aria2GetGlobalStats = '/aria2/stats/global',
  Aria2ForceShutdownEngine = '/aria2/engine/shutdown/force',
  Aria2GetVersion = '/aria2/version',
  Aria2GetSessionInfo = '/aria2/session/info',

  // 引擎控制接口
  Aria2GetEngineStatus = '/aria2/engine/status',
  Aria2RestartEngine = '/aria2/engine/restart',
  Aria2ResetRpcPort = '/aria2/engine/rpc-port/reset',

  // 下载中心监控接口
  Aria2QueryActivity = '/aria2/activity/query',
  Aria2QueryTaskActivity = '/aria2/activity/task',
  Aria2QueryTransferStats = '/aria2/stats/transfer',
  Aria2QueryNotifications = '/aria2/notification/list',
  Aria2MarkNotificationRead = '/aria2/notification/read',
  Aria2MarkAllNotificationsRead = '/aria2/notification/read/all',
  Aria2RemoveNotification = '/aria2/notification/remove',
  Aria2ClearNotifications = '/aria2/notification/clear',
  Aria2GetSystemNotificationStatus = '/aria2/notification/system-status',
  Aria2GetTrackerState = '/aria2/tracker/state',
  Aria2SyncTrackers = '/aria2/tracker/sync',
  Aria2SaveTrackerBlacklist = '/aria2/tracker/blacklist/save',
  Aria2ProbeTrackers = '/aria2/tracker/probe',
  Aria2GetTrackerList = '/aria2/tracker/list',
  Aria2RetryTrackerSources = '/aria2/tracker/sources/retry',
  Aria2RefreshTrackers = '/aria2/tracker/refresh',
  Aria2SaveTrackerSettings = '/aria2/tracker/settings/save',
  Aria2GetNatStatus = '/aria2/nat/status',
  Aria2RefreshNatMapping = '/aria2/nat/refresh',
  Aria2GetNatExternalAddress = '/aria2/nat/external-address',
  Aria2GetNatCapabilities = '/aria2/nat/capabilities',
  Aria2RunNatDiagnostic = '/aria2/nat/diagnostic/run',
  Aria2GetNatDiagnostics = '/aria2/nat/diagnostic/state',
  Aria2ExportNatDiagnostics = '/aria2/nat/diagnostic/export',
  Aria2GetSettingsDomains = '/aria2/settings/domains',
  Aria2SaveSettingsDomains = '/aria2/settings/domains/save',
  Aria2GetGeoIpStatus = '/aria2/geoip/status',
  Aria2UpdateGeoIpDatabase = '/aria2/geoip/update',
  Aria2BatchDeleteFiles = '/aria2/task/batch/delete/files',
  Aria2ParseTorrent = '/aria2/torrent/parse',
  Aria2PickTorrentSource = '/aria2/torrent/pick-source',
  Aria2CreateTorrent = '/aria2/torrent/create',
  Aria2QueryTorrentJob = '/aria2/torrent/query',
  Aria2CancelTorrentJob = '/aria2/torrent/cancel',
  Aria2ExportTorrent = '/aria2/torrent/export',

  // info 浏览器下载接管扩展 - 本地配对与提交
  DownloadBridgePairStart = '/download-bridge/pair/start',
  DownloadBridgePairStatus = '/download-bridge/pair/status',
  DownloadBridgeClientsList = '/download-bridge/clients/list',
  DownloadBridgeClientsRevoke = '/download-bridge/clients/revoke',
  DownloadBridgeHealth = '/download-bridge/health',
  DownloadBridgeNativeHostStatus = '/download-bridge/native-host/status',
  DownloadBridgeNativeHostInstall = '/download-bridge/native-host/install',
  DownloadBridgeNativeHostUninstall = '/download-bridge/native-host/uninstall',
  DownloadBridgeDesktopIntegrationStatus = '/download-bridge/desktop-integration/status',
  DownloadBridgeDesktopIntegrationInstall = '/download-bridge/desktop-integration/install',
  DownloadBridgeDesktopIntegrationUninstall = '/download-bridge/desktop-integration/uninstall',

  // info LTC歌词转换工具相关接口
  LTCCallTool = '/ltc/call/tool',
  LTCGetVersion = '/ltc/get/version',
  LTCGetHelp = '/ltc/get/help',
  LTCConfigQuery = '/ltc/config/query',
  LTCConfigEdit = '/ltc/config/edit',

  // info NowPlaying 媒体控制相关接口
  NowPlayingGet = '/nowPlaying/get',
  NowPlayingPause = '/nowPlaying/pause',
  NowPlayingResume = '/nowPlaying/resume',
  NowPlayingToggle = '/nowPlaying/toggle',
  NowPlayingNext = '/nowPlaying/next',
  NowPlayingPrevious = '/nowPlaying/previous',

  // info 蓝牙模块
  BluetoothScan = '/bluetooth/scan',
  BluetoothConnect = '/bluetooth/connect',
  BluetoothDisconnect = '/bluetooth/disconnect',
  BluetoothDeviceInfo = '/bluetooth/device/info',
  BluetoothConnected = '/bluetooth/connected',
  BluetoothEnabled = '/bluetooth/enabled',
  BluetoothSetEnabled = '/bluetooth/set/enabled',
  // info WLAN 模块
  WlanScan = '/wlan/scan',
  WlanConnect = '/wlan/connect',
  WlanDisconnect = '/wlan/disconnect',
  WlanNetworkInfo = '/wlan/network/info',
  WlanConnected = '/wlan/connected',
  WlanEnabled = '/wlan/enabled',
  WlanSetEnabled = '/wlan/set/enabled',
  // 判断当前网络连接类型（无线/有线）
  WlanConnectionType = '/wlan/connection/type',
  // info DLNA 媒体投屏相关接口
  DLNADiscoverDevices = '/dlna/discover/devices',
  DLNACastMedia = '/dlna/cast/media',
  DLNAControlPlayback = '/dlna/control/playback',
  DLNAGetPlaybackStatus = '/dlna/playback/status',
  DLNAGetDevices = '/dlna/devices',
  DLNADeviceStatus = '/dlna/device/status',
  DLNAGetServerIP = '/dlna/server/ip',
  DLNASetVolume = '/dlna/volume/set',
  DLNAGetVolume = '/dlna/volume/get',
  DLNAAdjustVolume = '/dlna/volume/adjust',
  // 播放列表与队列管理
  DLNACastPlaylist = '/dlna/cast/playlist',
  DLNAPlaylistNext = '/dlna/playlist/next',
  DLNAPlaylistPrev = '/dlna/playlist/prev',
  // 媒体URL解析
  DLNAResolveMediaUrls = '/dlna/resolve/mediaurls',
  // 播放列表状态查询
  DLNAGetPlaylistStatus = '/dlna/playlist/status',
  // 视频集管理
  VideoCollectionAdd = '/video/collection/add',
  VideoCollectionEdit = '/video/collection/edit',
  VideoCollectionDel = '/video/collection/del',
  VideoCollectionQuery = '/video/collection/query',
  VideoCollectionDetail = '/video/collection/detail',
  VideoCollectionBindAssignVideo = '/video/collection/bind/assign/video',
  VideoCollectionDelAssignVideo = '/video/collection/del/assign/video',
  VideoCollectionEditAssignVideo = '/video/collection/edit/assign/video',
  // info 任务栏模块
  TaskbarInfo = '/taskbar/info',
  TaskbarSetAutoHide = '/taskbar/set/autoHide',

  // info 性能监控模块
  PerformanceCpu = '/performance/cpu',
  PerformanceMemory = '/performance/memory',
  PerformanceNetwork = '/performance/network',
  PerformanceDisk = '/performance/disk',
  PerformanceGpu = '/performance/gpu',

  // info 剪贴板相关接口
  ClipboardHistory = '/clipboard/history',
  ClipboardReplay = '/clipboard/replay',
  ClipboardWriteFiles = '/clipboard/write/files',
  ClipboardWriteImage = '/clipboard/write/image',
  ClipboardReadFilePaths = '/clipboard/read/file-paths',
  ClipboardWriteFilePaths = '/clipboard/write/file-paths',

  // ! OpenClaw 模块接口
  // info Gateway 管理
  OpenClawGatewayStart = '/openclaw/gateway/start',
  OpenClawGatewayStop = '/openclaw/gateway/stop',
  OpenClawGatewayStatus = '/openclaw/gateway/status',
  OpenClawGatewayRestart = '/openclaw/gateway/restart',
  OpenClawGatewayInfo = '/openclaw/gateway/info',
  OpenClawGatewayHealth = '/openclaw/gateway/health',
  OpenClawGatewayControlUI = '/openclaw/gateway/control-ui',

  // info Agent 管理
  OpenClawAgentsList = '/openclaw/agents/list',
  OpenClawAgentsDetail = '/openclaw/agents/detail',
  OpenClawAgentsCreate = '/openclaw/agents/create',
  OpenClawAgentsEdit = '/openclaw/agents/edit',
  OpenClawAgentsDel = '/openclaw/agents/del',
  OpenClawAgentsBindChannel = '/openclaw/agents/bindChannel',
  OpenClawAgentsUnbindChannel = '/openclaw/agents/unbindChannel',
  OpenClawAgentsToolsCatalog = '/openclaw/agents/toolsCatalog',

  // info Channel 管理
  OpenClawChannelsList = '/openclaw/channels/list',
  OpenClawChannelsDetail = '/openclaw/channels/detail',
  OpenClawChannelsCreate = '/openclaw/channels/create',
  OpenClawChannelsEdit = '/openclaw/channels/edit',
  OpenClawChannelsDel = '/openclaw/channels/del',
  OpenClawChannelsConnect = '/openclaw/channels/connect',
  OpenClawChannelsDisconnect = '/openclaw/channels/disconnect',
  OpenClawChannelsStatus = '/openclaw/channels/status',
  OpenClawChannelsForm = '/openclaw/channels/form',
  OpenClawChannelsQrCode = '/openclaw/channels/qrcode',

  // info Session 管理
  OpenClawSessionsList = '/openclaw/sessions/list',
  OpenClawSessionsDetail = '/openclaw/sessions/detail',
  OpenClawSessionsHistory = '/openclaw/sessions/history',
  OpenClawSessionsDel = '/openclaw/sessions/del',
  OpenClawSessionsPatch = '/openclaw/sessions/patch',
  OpenClawSessionsSummaries = '/openclaw/sessions/summaries',

  // info Models 模型目录
  OpenClawModelsList = '/openclaw/models/list',
  OpenClawModelsCatalog = '/openclaw/models/catalog',

  // info 图片生成管理
  OpenClawImageGenerationConfig = '/openclaw/image-generation/config',
  OpenClawImageGenerationSave = '/openclaw/image-generation/save',
  OpenClawImageGenerationStatus = '/openclaw/image-generation/status',
  OpenClawImageGenerationProviders = '/openclaw/image-generation/providers',
  OpenClawImageGenerationTest = '/openclaw/image-generation/test',

  // info Skill 管理
  OpenClawSkillsList = '/openclaw/skills/list',
  OpenClawSkillsSearch = '/openclaw/skills/search',
  OpenClawSkillsInstall = '/openclaw/skills/install',
  OpenClawSkillsUninstall = '/openclaw/skills/uninstall',
  OpenClawSkillsUpdate = '/openclaw/skills/update',
  OpenClawSkillsConfig = '/openclaw/skills/config',
  OpenClawSkillsQuickAccess = '/openclaw/skills/quick-access',
  OpenClawSkillsOpenReadme = '/openclaw/skills/openReadme',
  OpenClawSkillsOpenPath = '/openclaw/skills/openPath',
  // info 本地技能扫描(5 级来源,供 Composer 快速面板分组展示)
  OpenClawSkillsListLocal = '/openclaw/skills/list-local',
  // info ClawHub 能力探测（网络可达性 + CLI 配置齐全性）
  OpenClawSkillsClawHubCapability = '/openclaw/skills/clawhub-capability',

  // info Provider 管理
  OpenClawProvidersList = '/openclaw/providers/list',
  OpenClawProvidersDetail = '/openclaw/providers/detail',
  OpenClawProvidersValidate = '/openclaw/providers/validate',
  OpenClawProvidersUpsert = '/openclaw/providers/upsert',
  OpenClawProvidersDel = '/openclaw/providers/del',
  OpenClawProvidersVendors = '/openclaw/providers/vendors',
  OpenClawProvidersOAuth = '/openclaw/providers/oauth',

  // info Settings 管理
  OpenClawSettingsQuery = '/openclaw/settings/query',
  OpenClawSettingsEdit = '/openclaw/settings/edit',
  OpenClawSettingsReset = '/openclaw/settings/reset',

  // info Cron 管理
  OpenClawCronList = '/openclaw/cron/list',
  OpenClawCronCreate = '/openclaw/cron/create',
  OpenClawCronUpdate = '/openclaw/cron/update',
  OpenClawCronDel = '/openclaw/cron/del',
  OpenClawCronToggle = '/openclaw/cron/toggle',
  OpenClawCronTrigger = '/openclaw/cron/trigger',
  OpenClawCronHistory = '/openclaw/cron/history',

  // info File 管理
  OpenClawFilesStagePaths = '/openclaw/files/stagePaths',
  OpenClawFilesStageBuffer = '/openclaw/files/stageBuffer',
  OpenClawFilesThumbnails = '/openclaw/files/thumbnails',
  OpenClawFilesSaveImage = '/openclaw/files/saveImage',
  OpenClawFilesResolveAttachment = '/openclaw/files/resolveAttachment',
  OpenClawFilesOpenAttachment = '/openclaw/files/openAttachment',

  // info Diagnostics
  OpenClawDiagnosticsSnapshot = '/openclaw/diagnostics/snapshot',

  // info Usage & Logs
  OpenClawUsageStats = '/openclaw/usage/stats',
  OpenClawLogsQuery = '/openclaw/logs/query',
  OpenClawLogsDir = '/openclaw/logs/dir',
  OpenClawLogsFiles = '/openclaw/logs/files',

  // info Chat
  OpenClawChatSend = '/openclaw/chat/send',
  OpenClawChatSendWithMedia = '/openclaw/chat/sendWithMedia',

  // info ACP 聊天运行时
  ACPLoadSession = '/openclaw/acp/load',
  ACPSendPrompt = '/openclaw/acp/prompt',
  ACPCancelSession = '/openclaw/acp/cancel',
  ACPRespondPermission = '/openclaw/acp/permission',

  // info App 工具接口
  OpenClawAppGatewayInfo = '/openclaw/app/gateway-info',
  OpenClawAppDoctor = '/openclaw/app/doctor',

  // info Provider 账户管理
  OpenClawProviderAccountsDefault = '/openclaw/provider-accounts/default',
  OpenClawProviderAccounts = '/openclaw/provider-accounts',
  OpenClawProviderSnapshot = '/openclaw/provider-accounts/snapshot',

  // info Channel 扩展接口
  OpenClawChannelsTargets = '/openclaw/channels/targets',
  OpenClawChannelsAccounts = '/openclaw/channels/accounts',
  OpenClawChannelsCancel = '/openclaw/channels/cancel',
  OpenClawChannelsCredentialsValidate = '/openclaw/channels/credentials/validate',
  OpenClawChannelsStart = '/openclaw/channels/start',
  OpenClawChannelsConfig = '/openclaw/channels/config',
  OpenClawChannelsClearBinding = '/openclaw/channels/clearBinding',
  OpenClawChannelsBinding = '/openclaw/channels/binding',

  // info Usage 扩展接口
  OpenClawUsageRecentTokenHistory = '/openclaw/usage/recent-token-history',

  // info 设备管理接口
  OpenClawDevicesList = '/openclaw/devices/list',
  OpenClawDevicesApprove = '/openclaw/devices/approve',
  OpenClawDevicesReject = '/openclaw/devices/reject',
  OpenClawDevicesExecSecurity = '/openclaw/devices/exec-security',

  // info 子智能体监控接口
  OpenClawSubagentsList = '/openclaw/subagents/list',
  OpenClawSubagentsDetail = '/openclaw/subagents/detail',
  OpenClawSubagentsStats = '/openclaw/subagents/stats',
  OpenClawSubagentsTerminate = '/openclaw/subagents/terminate',
  OpenClawSubagentsTerminateAll = '/openclaw/subagents/terminate-all',
  OpenClawSubagentsGraph = '/openclaw/subagents/graph',
  OpenClawSubagentsSteer = '/openclaw/subagents/steer',

  // info 消息路由绑定接口
  OpenClawBindingsList = '/openclaw/bindings/list',
  OpenClawBindingsDetail = '/openclaw/bindings/detail',
  OpenClawBindingsCreate = '/openclaw/bindings/create',
  OpenClawBindingsEdit = '/openclaw/bindings/edit',
  OpenClawBindingsDel = '/openclaw/bindings/del',
  OpenClawBindingsToggle = '/openclaw/bindings/toggle',
  OpenClawBindingsGraph = '/openclaw/bindings/graph',
  OpenClawBindingsTest = '/openclaw/bindings/test',
  OpenClawBindingsStats = '/openclaw/bindings/stats',
  OpenClawBindingsChannels = '/openclaw/bindings/channels',
  OpenClawBindingsPriorities = '/openclaw/bindings/priorities',

  // info 梦境系统接口
  OpenClawDreamingStatus = '/openclaw/dreaming/status',
  OpenClawDreamingDiary = '/openclaw/dreaming/diary',
  OpenClawDreamingToggle = '/openclaw/dreaming/toggle',
  OpenClawDreamingAction = '/openclaw/dreaming/action',

  // info macOS壁纸设置模块
  MacOSWallpaperSettingsQuery = '/wallpaper/macos-settings/query',
  MacOSWallpaperSettingsUpdate = '/wallpaper/macos-settings/update',
  MacOSWallpaperSettingsReset = '/wallpaper/macos-settings/reset',
  MacOSWallpaperSettingsSyncToggle = '/wallpaper/macos-settings/sync/toggle',
  MacOSQuickDockQuery = '/wallpaper/macos-quick-dock/query',
  MacOSQuickDockAdd = '/wallpaper/macos-quick-dock/add',
  MacOSQuickDockRemove = '/wallpaper/macos-quick-dock/remove',
  MacOSQuickDockReorder = '/wallpaper/macos-quick-dock/reorder',

  // info 录音模块
  WallpaperRecordingConfigQuery = '/wallpaper/recording/config/query',
  WallpaperRecordingConfigUpdate = '/wallpaper/recording/config/update',
  WallpaperRecordingHistoryQuery = '/wallpaper/recording/history/query',
  WallpaperRecordingHistoryCreate = '/wallpaper/recording/history/create',
  WallpaperRecordingHistoryDelete = '/wallpaper/recording/history/delete',
  // info Edge书签相关接口
  EdgeBookmarksQuery = '/edge/bookmarks/query',
  EdgeBookmarksSave = '/edge/bookmarks/save',
  EdgeBookmarksFolderCreate = '/edge/bookmarks/folder/create',
  EdgeBookmarksFolderUpdate = '/edge/bookmarks/folder/update',
  EdgeBookmarksDelete = '/edge/bookmarks/delete',
  EdgeBookmarksReorder = '/edge/bookmarks/reorder',
  EdgeBookmarksImport = '/edge/bookmarks/import',
  // info Edge历史记录相关接口
  EdgeHistoryQuery = '/edge/history/query',
  EdgeHistoryRecord = '/edge/history/record',
  EdgeHistoryDelete = '/edge/history/delete',
  EdgeHistoryClear = '/edge/history/clear',
  // info Edge Electron设置相关接口
  EdgeElectronSettingsQuery = '/edge/electron/settings/query',
  EdgeElectronSettingsUpdate = '/edge/electron/settings/update',
  EdgeElectronSettingsReset = '/edge/electron/settings/reset',
  // info Edge Favicon缓存相关接口
  EdgeFaviconQuery = '/edge/favicon/query',
  EdgeFaviconQueryBatch = '/edge/favicon/queryBatch',
  EdgeFaviconRefresh = '/edge/favicon/refresh',
  EdgeFaviconBatchRefresh = '/edge/favicon/batchRefresh',
  EdgeFaviconCancelBatch = '/edge/favicon/cancelBatch',
  EdgeFaviconCleanup = '/edge/favicon/cleanup',
  EdgeFaviconStats = '/edge/favicon/stats',
  EdgeSearchSuggest = '/edge/search/suggest',
  EdgeAIIntent = '/edge/ai/intent',
  EdgeAIBookmarkMeta = '/edge/ai/bookmarkMeta',

  // info 通用文件保存接口（弹窗另存为）
  FileSaveAs = '/file/saveAs',
  // info 通用文件直接写入接口（指定路径）
  FileWrite = '/file/write',
  // info Composer 文件选择对话框（打开系统文件对话框）
  FileSelect = '/file/select',
  // info Composer 粘贴图片保存（接收 base64 图片，保存到应用存储目录）
  FileSavePastedImage = '/file/save-pasted-image',
  // info Composer 临时文件创建（长文本转文件）
  FileCreateTemp = '/file/create-temp',
  // info Composer 文件元数据获取
  FileGet = '/file/get',
  // info Composer 文件上传（含哈希去重）
  FileUpload = '/file/upload',

  // info 终端 AI 相关接口
  TerminalAISkills = '/terminal/ai/skills',
  TerminalAISessionsList = '/terminal/ai/sessions/list',
  TerminalAISessionsGet = '/terminal/ai/sessions/get',
  TerminalAISessionsClear = '/terminal/ai/sessions/clear',
  TerminalAISessionsClearAll = '/terminal/ai/sessions/clearAll',
  TerminalAISessionsCreate = '/terminal/ai/sessions/create',
  TerminalAISessionsRename = '/terminal/ai/sessions/rename',

  // info AI消息路由
  // info 群聊房间管理
  OpenClawGroupChatRoomCreate = '/openclaw/groupchat/room/create',
  OpenClawGroupChatRoomList = '/openclaw/groupchat/room/list',
  OpenClawGroupChatRoomDetail = '/openclaw/groupchat/room/detail',
  OpenClawGroupChatRoomUpdate = '/openclaw/groupchat/room/update',
  OpenClawGroupChatRoomDelete = '/openclaw/groupchat/room/delete',
  OpenClawGroupChatRoomPause = '/openclaw/groupchat/room/pause',
  OpenClawGroupChatRoomResume = '/openclaw/groupchat/room/resume',
  // info 群聊成员管理
  OpenClawGroupChatMemberList = '/openclaw/groupchat/member/list',
  OpenClawGroupChatMemberAdd = '/openclaw/groupchat/member/add',
  OpenClawGroupChatMemberRemove = '/openclaw/groupchat/member/remove',
  OpenClawGroupChatMemberChangeRole = '/openclaw/groupchat/member/change-role',
  OpenClawGroupChatMemberSetAdmin = '/openclaw/groupchat/member/set-admin',
  OpenClawGroupChatMemberUpdateConfig = '/openclaw/groupchat/member/update-config',
  OpenClawGroupChatMemberStatuses = '/openclaw/groupchat/member/statuses',
  OpenClawGroupChatMemberMute = '/openclaw/groupchat/member/mute',
  // info 角色管理接口
  OpenClawGroupChatRoleCreate = '/openclaw/groupchat/role/create',
  OpenClawGroupChatRoleBatchCreate = '/openclaw/groupchat/role/batch-create',
  OpenClawGroupChatRoleList = '/openclaw/groupchat/role/list',
  OpenClawGroupChatRoleUpdate = '/openclaw/groupchat/role/update',
  OpenClawGroupChatRoleDelete = '/openclaw/groupchat/role/delete',
  OpenClawGroupChatRoleTemplateList = '/openclaw/groupchat/role/template/list',
  // info Agent绑定接口
  OpenClawGroupChatAgentBind = '/openclaw/groupchat/agent/bind',
  OpenClawGroupChatAgentUnbind = '/openclaw/groupchat/agent/unbind',
  OpenClawGroupChatAgentBindingList = '/openclaw/groupchat/agent/binding/list',
  OpenClawGroupChatAgentBindingUpdate = '/openclaw/groupchat/agent/binding/update',

  // info 群聊消息接口
  OpenClawGroupChatMessageSend = '/openclaw/groupchat/message/send',
  OpenClawGroupChatMessageHistory = '/openclaw/groupchat/message/history',
  OpenClawGroupChatMessageSearch = '/openclaw/groupchat/message/search',

  // info 公司管理接口
  OpenClawGroupChatCompanyCreate = '/openclaw/groupchat/company/create',
  OpenClawGroupChatCompanyList = '/openclaw/groupchat/company/list',
  OpenClawGroupChatCompanyDetail = '/openclaw/groupchat/company/detail',
  OpenClawGroupChatCompanyUpdate = '/openclaw/groupchat/company/update',
  OpenClawGroupChatCompanyDelete = '/openclaw/groupchat/company/delete',
  OpenClawGroupChatCompanyTemplateList = '/openclaw/groupchat/company/template/list',
  OpenClawGroupChatCompanyInitEnvironment = '/openclaw/groupchat/company/init-environment',

  // info 任务管理接口
  OpenClawGroupChatTaskPublish = '/openclaw/groupchat/task/publish',
  OpenClawGroupChatTaskList = '/openclaw/groupchat/task/list',
  OpenClawGroupChatTaskDetail = '/openclaw/groupchat/task/detail',
  OpenClawGroupChatTaskConfirmDecomposition = '/openclaw/groupchat/task/confirm/decomposition',
  OpenClawGroupChatTaskCancel = '/openclaw/groupchat/task/cancel',
  OpenClawGroupChatSubTaskUpdateStatus = '/openclaw/groupchat/subtask/update/status',
  OpenClawGroupChatMentionForceResponse = '/openclaw/groupchat/mention/force-response',
  OpenClawGroupChatMentionEvents = '/openclaw/groupchat/mention/events',
  OpenClawGroupChatMentionMarkRead = '/openclaw/groupchat/mention/mark-read',
  OpenClawGroupChatMentionUnreadCount = '/openclaw/groupchat/mention/unread-count',
  OpenClawGroupChatOrchestrationStart = '/openclaw/groupchat/orchestration/start',
  OpenClawGroupChatOrchestrationStatus = '/openclaw/groupchat/orchestration/status',
  OpenClawGroupChatOrchestrationRetry = '/openclaw/groupchat/orchestration/retry',
  OpenClawGroupChatOrchestrationSkip = '/openclaw/groupchat/orchestration/skip',
  OpenClawGroupChatOrchestrationCancel = '/openclaw/groupchat/orchestration/cancel',
  OpenClawGroupChatOrchestrationManualTrigger = '/openclaw/groupchat/orchestration/manual-trigger',
  OpenClawGroupChatOrchestrationInjectContext = '/openclaw/groupchat/orchestration/inject-context',
  OpenClawGroupChatOrchestrationReplan = '/openclaw/groupchat/orchestration/replan',
  OpenClawGroupChatOrchestrationRemoveNode = '/openclaw/groupchat/orchestration/remove-node',
  OpenClawGroupChatOrchestrationAddDependency = '/openclaw/groupchat/orchestration/add-dependency',
  OpenClawGroupChatOrchestrationRemoveDependency = '/openclaw/groupchat/orchestration/remove-dependency',
  OpenClawGroupChatOrchestrationContextBySlidingWindow = '/openclaw/groupchat/orchestration/context/sliding-window',
  OpenClawGroupChatOrchestrationContextByTokenBudget = '/openclaw/groupchat/orchestration/context/token-budget',
  OpenClawGroupChatOrchestrationContextBySummary = '/openclaw/groupchat/orchestration/context/summary',
  OpenClawGroupChatOrchestrationDelegateTask = '/openclaw/groupchat/orchestration/delegate-task',
  OpenClawGroupChatOrchestrationHandoff = '/openclaw/groupchat/orchestration/handoff',
  OpenClawGroupChatOrchestrationSnapshotSave = '/openclaw/groupchat/orchestration/snapshot/save',
  OpenClawGroupChatOrchestrationSnapshotLatest = '/openclaw/groupchat/orchestration/snapshot/latest',
  OpenClawGroupChatOrchestrationSnapshotList = '/openclaw/groupchat/orchestration/snapshot/list',
  OpenClawGroupChatOrchestrationSnapshotRestore = '/openclaw/groupchat/orchestration/snapshot/restore',
  OpenClawGroupChatSummaryTrigger = '/openclaw/groupchat/summary/trigger',
  OpenClawGroupChatSummaryArchitectStart = '/openclaw/groupchat/summary/architect-start',
  OpenClawGroupChatSummaryPmStart = '/openclaw/groupchat/summary/pm-start',
  OpenClawGroupChatSummaryAccept = '/openclaw/groupchat/summary/accept',
  OpenClawGroupChatSummaryRevision = '/openclaw/groupchat/summary/revision',
  OpenClawGroupChatSummaryStatus = '/openclaw/groupchat/summary/status',
  OpenClawGroupChatWorkflowRecordArchive = '/openclaw/groupchat/workflow-record/archive',
  OpenClawGroupChatWorkflowRecordList = '/openclaw/groupchat/workflow-record/list',
  OpenClawGroupChatWorkflowRecordLatest = '/openclaw/groupchat/workflow-record/latest',
  OpenClawGroupChatStrategyList = '/openclaw/groupchat/strategy/list',
  OpenClawGroupChatStrategyCurrent = '/openclaw/groupchat/strategy/current',
  OpenClawGroupChatStrategySwitch = '/openclaw/groupchat/strategy/switch',
  OpenClawGroupChatStrategyPreview = '/openclaw/groupchat/strategy/preview',
  OpenClawGroupChatStrategyHistory = '/openclaw/groupchat/strategy/history',

  // info Agent仓库批量导入接口
  OpenClawGroupChatRepoScan = '/openclaw/groupchat/repo/scan',

  // info Skills 管理器
  SkillManagerList = '/skill-manager/list',
  SkillManagerSetInherit = '/skill-manager/set-inherit',
  SkillManagerSetSkillEnabled = '/skill-manager/set-skill-enabled',
  SkillManagerInstall = '/skill-manager/install',
  SkillManagerUninstall = '/skill-manager/uninstall',
  SkillManagerListFiles = '/skill-manager/list-files',
  SkillManagerReadFile = '/skill-manager/read-file',
  SkillManagerCheckUpdate = '/skill-manager/check-update',
  SkillManagerToggle = '/skill-manager/toggle',
  SkillManagerRefreshHash = '/skill-manager/refresh-hash',
  SkillManagerSearch = '/skill-manager/search',
  SkillManagerDetail = '/skill-manager/detail',
  // info 系统技能发现与导入
  SkillManagerDiscoverSystem = '/skill-manager/discover-system',
  SkillManagerImportSystem = '/skill-manager/import-system',

  // info MCP 管理器
  McpListServers = '/mcp/list-servers',
  McpAddServer = '/mcp/add-server',
  McpUpdateServer = '/mcp/update-server',
  McpRemoveServer = '/mcp/remove-server',
  McpConnect = '/mcp/connect',
  McpDisconnect = '/mcp/disconnect',
  McpImportConfig = '/mcp/import-config',
  McpListTools = '/mcp/list-tools',
  McpListResources = '/mcp/list-resources',
  McpReadResource = '/mcp/read-resource',
  McpListPrompts = '/mcp/list-prompts',
  McpGetPrompt = '/mcp/get-prompt',
  McpGetServerLogs = '/mcp/get-server-logs',
  McpAbortTool = '/mcp/abort-tool',
  McpBuiltinListSettings = '/mcp/builtin-list-settings',
  McpBuiltinUpdateSetting = '/mcp/builtin-update-setting',
  // info 按需内置 server 启用/停用
  McpBuiltinSetEnabled = '/mcp/builtin-set-enabled',
  // info gh CLI 设备码登录（发起登录 / 查询登录状态）
  McpGhAuthStart = '/mcp/gh-auth-start',
  McpGhAuthStatus = '/mcp/gh-auth-status',
  // info 模型自主安装设置读取/更新
  McpGetBuiltinSettings = '/mcp/get-builtin-settings',
  McpSetBuiltinSettings = '/mcp/set-builtin-settings',
  McpRetry = '/mcp/retry',
  McpRestart = '/mcp/restart',
  McpTrustServer = '/mcp/trust-server',
  McpNpmSearch = '/mcp/npm-search',
  McpGetDescription = '/mcp/get-description',
  McpUploadPackage = '/mcp/upload-package',
  McpReorderServers = '/mcp/reorder-servers',
  // info 远程 server 授权治理（重新授权 / 取消授权）
  McpReauthorize = '/mcp/reauthorize',
  McpUnauthorize = '/mcp/unauthorize',
  McpMount = '/mcp/mount',
  McpUnmount = '/mcp/unmount',
  McpMountList = '/mcp/mount-list',
  McpDescribe = '/mcp/describe',

  // info Feature 设置
  FeatureListSettings = '/ai/feature/list-settings',
  FeatureUpdateSetting = '/ai/feature/update-setting',
  FeatureSetDisableAll = '/ai/feature/set-disable-all',
  FeatureResetSettings = '/ai/feature/reset-settings',

  // info 渠道管理
  // info 渠道日志
  ChannelsLogs = '/ai/channels/logs',

  // info OneBot 进阶功能风险确认
  OnebotRiskState = '/ai/channels/onebot/risk/state',

  // info OneBot 风险确认写入
  OnebotRiskAcknowledge = '/ai/channels/onebot/risk/acknowledge',

  // info OneBot webhook 推送
  OnebotWebhook = '/ai/channels/onebot/webhook',

  // info 自主任务调度器
  SchedulerTasksList = '/ai/scheduler/tasks/list',
  SchedulerTaskSave = '/ai/scheduler/tasks/save',
  SchedulerTaskDelete = '/ai/scheduler/tasks/delete',
  SchedulerTaskToggle = '/ai/scheduler/tasks/toggle',
  SchedulerTaskRunNow = '/ai/scheduler/tasks/run-now',
  SchedulerTargetsList = '/ai/scheduler/targets/list',

  // info 通用定时提示
  SchedulerPromptsList = '/ai/scheduler/prompts/list',
  SchedulerPromptAdd = '/ai/scheduler/prompts/add',
  SchedulerPromptCancel = '/ai/scheduler/prompts/cancel',

  // info API 网关管理
  GatewayApiKeyList = '/ai/gateway/api-key/list',
  GatewayApiKeyCreate = '/ai/gateway/api-key/create',
  GatewayApiKeyRevoke = '/ai/gateway/api-key/revoke',
  GatewayModelAliasList = '/ai/gateway/model-alias/list',
  GatewayModelAliasUpsert = '/ai/gateway/model-alias/upsert',
  GatewayModelAliasDelete = '/ai/gateway/model-alias/delete',
  GatewayUsageQuery = '/ai/gateway/usage/query',

  // info 本地模型网关管理（多网关增删改查与启停）
  LocalModelGatewayList = '/ai/local-model-gateway/list',
  LocalModelGatewayCreate = '/ai/local-model-gateway/create',
  LocalModelGatewayUpdate = '/ai/local-model-gateway/update',
  LocalModelGatewayRemove = '/ai/local-model-gateway/remove',
  LocalModelGatewayStart = '/ai/local-model-gateway/start',
  LocalModelGatewayStop = '/ai/local-model-gateway/stop',
  LocalModelGatewayResetProvider = '/ai/local-model-gateway/reset-provider',

  // info 本地 LLM 管理接口（与共享契约路径一致）
  LocalLlmSnapshot = '/local-llm/snapshot',
  LocalLlmSelectModule = '/local-llm/module/select',
  LocalLlmClearModule = '/local-llm/module/clear',
  LocalLlmScanModels = '/local-llm/models/scan',
  LocalLlmModelsEstimate = '/local-llm/models/estimate',
  LocalLlmLoadInstance = '/local-llm/instances/load',
  LocalLlmUnloadInstance = '/local-llm/instances/unload',
  LocalLlmDistributionList = '/local-llm/module/distribution',
  LocalLlmInstallModule = '/local-llm/module/install',
  LocalLlmLogTail = '/local-llm/logs/tail',
  LocalLlmGatewayRequestLog = '/local-llm/gateway-requests',
  LocalLlmDiscoverModels = '/local-llm/discover/search',
  LocalLlmDiscoverFiles = '/local-llm/discover/files',
  LocalLlmDiscoverDownload = '/local-llm/discover/download',
  LocalLlmNetworkProbe = '/local-llm/network/probe',
  LocalLlmNetworkOrder = '/local-llm/network/order',
  LocalLlmCacheScan = '/local-llm/cache/scan',
  LocalLlmCacheClean = '/local-llm/cache/clean',
  LocalLlmModelScopeSearch = '/local-llm/modelscope/search',
  LocalLlmModelScopeFiles = '/local-llm/modelscope/files',
  LocalLlmModelsImport = '/local-llm/models/import',
  LocalLlmMonitorSample = '/local-llm/metrics/sample',
  LocalLlmDiagnoseLastFault = '/local-llm/diagnose/last-fault',
  LocalLlmDiscoverResolve = '/local-llm/discover/resolve',
  LocalLlmVisionResolveRepo = '/local-llm/vision/resolve-repo',
  LocalLlmVisionPickMedia = '/local-llm/vision/pick-media',
  LocalLlmVisionExtractFrames = '/local-llm/vision/extract-frames',
  LocalLlmVisionChat = '/local-llm/vision/chat',
  LocalLlmVisionGatewayStatus = '/local-llm/vision/gateway-status',
  LocalLlmVisionGatewayStart = '/local-llm/vision/gateway-start',
  LocalLlmVisionGatewayStop = '/local-llm/vision/gateway-stop',
  LocalLlmVisionSkillInstall = '/local-llm/vision/skill-install',
  LocalLlmDocumentPickText = '/local-llm/document/pick-text',
  LocalLlmVisionClientConfigInstall = '/local-llm/vision/client-config-install',
  LocalLlmDiscoverDownloadStatus = '/local-llm/discover/download/status',
  LocalLlmDiscoverDownloadCancel = '/local-llm/discover/download/cancel',
  LocalLlmDownloadsList = '/local-llm/downloads/list',
  LocalLlmDownloadsPause = '/local-llm/downloads/pause',
  LocalLlmDownloadsResume = '/local-llm/downloads/resume',
  LocalLlmDiscoverModelUpdates = '/local-llm/discover/updates',
  LocalLlmBenchmark = '/local-llm/benchmark',
  LocalLlmAutoGpuLayers = '/local-llm/models/auto-gpu-layers',
  LocalLlmQuantize = '/local-llm/quantize',
  LocalLlmQuantizeStatus = '/local-llm/quantize/status',
  LocalLlmQuantizeCancel = '/local-llm/quantize/cancel',
  LocalLlmGenerateImatrix = '/local-llm/imatrix',
  LocalLlmImatrixStatus = '/local-llm/imatrix/status',
  LocalLlmImatrixCancel = '/local-llm/imatrix/cancel',
  LocalLlmConvertHfToGguf = '/local-llm/convert',
  LocalLlmConvertHfStatus = '/local-llm/convert/status',
  LocalLlmConvertHfCancel = '/local-llm/convert/cancel',
  LocalLlmLlamaBuild = '/local-llm/llama-build',
  LocalLlmLlamaBuildSet = '/local-llm/llama-build/set',
  LocalLlmModelBuild = '/local-llm/model-build',
  LocalLlmModelBuildSet = '/local-llm/model-build/set',
  LocalLlmGpuSweep = '/local-llm/gpu-sweep',
  LocalLlmGpuSweepStatus = '/local-llm/gpu-sweep/status',
  LocalLlmConvertLora = '/local-llm/lora-convert',
  LocalLlmConvertLoraStatus = '/local-llm/lora-convert/status',
  LocalLlmConvertLoraCancel = '/local-llm/lora-convert/cancel',
  LocalLlmModeDefaults = '/local-llm/mode-defaults',
  LocalLlmModeDefaultsSet = '/local-llm/mode-defaults/set',
  LocalLlmAdventureList = '/local-llm/adventure/list',
  LocalLlmAdventureGet = '/local-llm/adventure/get',
  LocalLlmAdventureCreate = '/local-llm/adventure/create',
  LocalLlmAdventureUpdateSetup = '/local-llm/adventure/update-setup',
  LocalLlmAdventureSetCurrent = '/local-llm/adventure/set-current',
  LocalLlmAdventureEdit = '/local-llm/adventure/edit',
  LocalLlmAdventureDelete = '/local-llm/adventure/delete',
  LocalLlmAdventureDeleteBranch = '/local-llm/adventure/delete-branch',
  LocalLlmAdventurePlay = '/local-llm/adventure/play',
  LocalLlmAdventureRetry = '/local-llm/adventure/retry',
  LocalLlmAdventureJobs = '/local-llm/adventure/jobs',
  LocalLlmAdventureAbort = '/local-llm/adventure/abort',
  LocalLlmAdventureDismiss = '/local-llm/adventure/dismiss',
  LocalLlmAdventureStarters = '/local-llm/adventure/starters',
  LocalLlmAdventureModels = '/local-llm/adventure/models',
  LocalLlmAdventureExport = '/local-llm/adventure/export',
  LocalLlmBuildUpdateCheck = '/local-llm/build-update/check',
  LocalLlmBuildUpdateStatus = '/local-llm/build-update/status',
  LocalLlmBuildUpdateStart = '/local-llm/build-update/start',
  LocalLlmBuildUpdateCancel = '/local-llm/build-update/cancel',
  LocalLlmBuildUpdateSwitch = '/local-llm/build-update/switch',
  LocalLlmBuildUpdateCleanupList = '/local-llm/build-update/cleanup-list',
  LocalLlmBuildUpdateCleanup = '/local-llm/build-update/cleanup',
  LocalLlmWritingList = '/local-llm/writing/list',
  LocalLlmWritingGet = '/local-llm/writing/get',
  LocalLlmWritingCreate = '/local-llm/writing/create',
  LocalLlmWritingUpdate = '/local-llm/writing/update',
  LocalLlmWritingSaveOutline = '/local-llm/writing/save-outline',
  LocalLlmWritingSaveScene = '/local-llm/writing/save-scene',
  LocalLlmWritingDelete = '/local-llm/writing/delete',
  LocalLlmWritingStart = '/local-llm/writing/start',
  LocalLlmWritingJobs = '/local-llm/writing/jobs',
  LocalLlmWritingAbort = '/local-llm/writing/abort',
  LocalLlmWritingDismiss = '/local-llm/writing/dismiss',
  LocalLlmWritingBibleList = '/local-llm/writing/bible-list',
  LocalLlmWritingBibleCreate = '/local-llm/writing/bible-create',
  LocalLlmWritingBibleSave = '/local-llm/writing/bible-save',
  LocalLlmWritingBibleDelete = '/local-llm/writing/bible-delete',
  LocalLlmWritingStateList = '/local-llm/writing/state-list',
  LocalLlmWritingStateAdd = '/local-llm/writing/state-add',
  LocalLlmWritingStateEnd = '/local-llm/writing/state-end',
  LocalLlmWritingStateDelete = '/local-llm/writing/state-delete',
  LocalLlmWritingStateUpdateSuggest = '/local-llm/writing/state-update-suggest',
  LocalLlmWritingCheck = '/local-llm/writing/check',
  LocalLlmWritingChecks = '/local-llm/writing/checks',
  LocalLlmWritingCheckDismiss = '/local-llm/writing/check-dismiss',
  LocalLlmWritingHistoryList = '/local-llm/writing/history-list',
  LocalLlmWritingHistoryRead = '/local-llm/writing/history-read',
  LocalLlmWritingHistoryRestore = '/local-llm/writing/history-restore',
  LocalLlmWritingGuidedGet = '/local-llm/writing/guided-get',
  LocalLlmWritingGuidedSave = '/local-llm/writing/guided-save',
  LocalLlmWritingGuidedPlanChapters = '/local-llm/writing/guided-plan-chapters',
  LocalLlmWritingGuidedPlanActs = '/local-llm/writing/guided-plan-acts',
  LocalLlmWritingGuidedPlanScenes = '/local-llm/writing/guided-plan-scenes',
  LocalLlmWritingTrashList = '/local-llm/writing/trash-list',
  LocalLlmWritingTrashRestore = '/local-llm/writing/trash-restore',
  LocalLlmWritingTrashPurge = '/local-llm/writing/trash-purge',
  LocalLlmWritingStyleSave = '/local-llm/writing/style-save',
  LocalLlmWritingInterview = '/local-llm/writing/interview',
  LocalLlmWritingExport = '/local-llm/writing/export',
  LocalLlmDatasetList = '/local-llm/dataset/list',
  LocalLlmDatasetGet = '/local-llm/dataset/get',
  LocalLlmDatasetCreate = '/local-llm/dataset/create',
  LocalLlmDatasetStart = '/local-llm/dataset/start',
  LocalLlmDatasetStop = '/local-llm/dataset/stop',
  LocalLlmDatasetMark = '/local-llm/dataset/mark',
  LocalLlmDatasetRetry = '/local-llm/dataset/retry',
  LocalLlmDatasetDelete = '/local-llm/dataset/delete',
  LocalLlmDatasetExport = '/local-llm/dataset/export',
  LocalLlmWebSettingsGet = '/local-llm/web/settings-get',
  LocalLlmWebSettingsSave = '/local-llm/web/settings-save',
  LocalLlmPromptsList = '/local-llm/prompts/list',
  LocalLlmPromptsSave = '/local-llm/prompts/save',
  LocalLlmPromptsDelete = '/local-llm/prompts/delete',
  LocalLlmPromptsUsed = '/local-llm/prompts/used',
  LocalLlmPromptsImport = '/local-llm/prompts/import',
  LocalLlmPromptsExport = '/local-llm/prompts/export',
  LocalLlmJudgeStart = '/local-llm/judge/start',
  LocalLlmJudgeStop = '/local-llm/judge/stop',
  LocalLlmJudgeActive = '/local-llm/judge/active',
  LocalLlmJudgeVerdicts = '/local-llm/judge/verdicts',
  LocalLlmWbenchList = '/local-llm/wbench/list',
  LocalLlmWbenchGet = '/local-llm/wbench/get',
  LocalLlmWbenchSave = '/local-llm/wbench/save',
  LocalLlmWbenchDelete = '/local-llm/wbench/delete',
  LocalLlmWbenchPrompts = '/local-llm/wbench/prompts',
  LocalLlmWbenchSavePrompts = '/local-llm/wbench/save-prompts',
  LocalLlmWbenchStart = '/local-llm/wbench/start',
  LocalLlmWbenchStop = '/local-llm/wbench/stop',
  LocalLlmApiServerStatus = '/local-llm/api-server/status',
  LocalLlmApiServerLogs = '/local-llm/api-server/logs',
  LocalLlmApiServerSettingsGet = '/local-llm/api-server/settings-get',
  LocalLlmApiServerSettingsSave = '/local-llm/api-server/settings-save',
  LocalLlmApiServerStart = '/local-llm/api-server/start',
  LocalLlmApiServerStop = '/local-llm/api-server/stop',
  LocalLlmCloudState = '/local-llm/cloud/state',
  LocalLlmCloudSetSelection = '/local-llm/cloud/set-selection',
  LocalLlmVoiceStatus = '/local-llm/voice/status',
  LocalLlmVoiceTranscribe = '/local-llm/voice/transcribe',
  LocalLlmVoiceSpeak = '/local-llm/voice/speak',
  LocalLlmVoiceStopSpeaking = '/local-llm/voice/stop-speaking',
  LocalLlmVoiceGet = '/local-llm/voice/get',
  LocalLlmVoiceCancelGet = '/local-llm/voice/cancel-get',
  LocalLlmVoiceSettingsGet = '/local-llm/voice/settings-get',
  LocalLlmVoiceSettingsSave = '/local-llm/voice/settings-save',
  LocalLlmRagList = '/local-llm/rag/list',
  LocalLlmRagAdd = '/local-llm/rag/add',
  LocalLlmRagRemove = '/local-llm/rag/remove',
  LocalLlmRagReindex = '/local-llm/rag/reindex',
  LocalLlmRagSearch = '/local-llm/rag/search',
  LocalLlmRagSettingsGet = '/local-llm/rag/settings-get',
  LocalLlmRagSettingsSave = '/local-llm/rag/settings-save',
  LocalLlmPdfRead = '/local-llm/pdf/read',
  LocalLlmPythonSettingsGet = '/local-llm/python/settings-get',
  LocalLlmPythonSettingsSave = '/local-llm/python/settings-save',
  LocalLlmPythonRun = '/local-llm/python/run',
  LocalLlmPhoneStatus = '/local-llm/phone/status',
  LocalLlmPhoneSetEnabled = '/local-llm/phone/set-enabled',
  LocalLlmPhonePairing = '/local-llm/phone/pairing',
  LocalLlmPhoneNewToken = '/local-llm/phone/new-token',
  LocalLlmPhoneDisconnect = '/local-llm/phone/disconnect',
  LocalLlmVastStatus = '/local-llm/vast/status',
  LocalLlmVastSetKey = '/local-llm/vast/set-key',
  LocalLlmVastOffers = '/local-llm/vast/offers',
  LocalLlmVastInstances = '/local-llm/vast/instances',
  LocalLlmVastInstanceAction = '/local-llm/vast/instance-action',
  LocalLlmVastMachines = '/local-llm/vast/machines',
  LocalLlmVastMarkMachine = '/local-llm/vast/mark-machine',
  LocalLlmVastUnmarkMachine = '/local-llm/vast/unmark-machine',
  LocalLlmVastRent = '/local-llm/vast/rent',
  LocalLlmVastRentals = '/local-llm/vast/rentals',
  LocalLlmVastAttach = '/local-llm/vast/attach',
  LocalLlmVastDetach = '/local-llm/vast/detach',
  LocalLlmRemoteProbe = '/local-llm/remote/probe',
  LocalLlmRemoteForgetHostkey = '/local-llm/remote/forget-hostkey',
  LocalLlmRemoteOpsStart = '/local-llm/remote/ops-start',
  LocalLlmRemoteOpsStatus = '/local-llm/remote/ops-status',
  LocalLlmRemoteTunnelOpen = '/local-llm/remote/tunnel-open',
  LocalLlmRemoteTunnelClose = '/local-llm/remote/tunnel-close',
  LocalLlmRemoteTunnelList = '/local-llm/remote/tunnel-list',
  LocalLlmRemoteModelFiles = '/local-llm/remote/model-files',
  LocalLlmWritingRecordsInfo = '/local-llm/writing/records-info',
  LocalLlmWritingRecordsExport = '/local-llm/writing/records-export',
  LocalLlmWritingRecordsClear = '/local-llm/writing/records-clear',
  LocalLlmOfficeRead = '/local-llm/office/read',
  LocalLlmWritingAssist = '/local-llm/writing/assist',
  LocalLlmReTools = '/local-llm/re/tools',
  LocalLlmReSessions = '/local-llm/re/sessions',
  LocalLlmReSessionGet = '/local-llm/re/session-get',
  LocalLlmReSessionCreate = '/local-llm/re/session-create',
  LocalLlmReSessionDelete = '/local-llm/re/session-delete',
  LocalLlmReTurn = '/local-llm/re/turn',
  LocalLlmReSessionUpdate = '/local-llm/re/session-update',
  LocalLlmReTraces = '/local-llm/re/traces',
  LocalLlmReOverview = '/local-llm/re/overview',
  LocalLlmReTracesExport = '/local-llm/re/traces-export',
  LocalLlmReBatchStart = '/local-llm/re/batch-start',
  LocalLlmReBatchStop = '/local-llm/re/batch-stop',
  LocalLlmReBatchStatus = '/local-llm/re/batch-status',
  LocalLlmReSettingsGet = '/local-llm/re/settings-get',
  LocalLlmReSettingsSave = '/local-llm/re/settings-save',
  LocalLlmRePracticeList = '/local-llm/re/practice-list',
  LocalLlmRePracticeGrade = '/local-llm/re/practice-grade',
  LocalLlmCodingChat = '/local-llm/coding/chat',
  LocalLlmReChat = '/local-llm/re/chat',
  LocalLlmLoadedPreset = '/local-llm/loaded-preset',

  // info Super Agent 外部模块加载管理接口
  SuperAgentModuleSnapshot = '/super-agent/module/snapshot',
  SuperAgentModuleSelect = '/super-agent/module/select',
  SuperAgentModuleClear = '/super-agent/module/clear',
  SuperAgentModuleStart = '/super-agent/module/start',

  // info Notepad 编辑器 - 文件读写
  NotepadReadFile = '/notepad/read-file',
  NotepadWriteFile = '/notepad/write-file',

  // info 本地模型管理
  LocalModelStatus = '/ai/local-model/status',
  LocalModelDownload = '/ai/local-model/download',
  LocalModelCancel = '/ai/local-model/cancel',
  LocalModelRemove = '/ai/local-model/remove',
  LocalModelSettingsGet = '/ai/local-model/settings/get',
  LocalModelSettingsSave = '/ai/local-model/settings/save',
  LocalModelReset = '/ai/local-model/reset',
  LocalModelImport = '/ai/local-model/import',
  LocalModelClearExternal = '/ai/local-model/clear-external',
  LocalModelPackStatus = '/ai/local-model/pack/status',
  LocalModelPackImport = '/ai/local-model/pack/import',
  LocalModelPackClear = '/ai/local-model/pack/clear',
  GptSovitsAction = '/ai/gptsovits/action',

  // info Filee 文件转换管理
  FileeCliStatus = '/filee/cli/status',
  FileeCliDownload = '/filee/cli/download',
  FileeCliCancelDownload = '/filee/cli/cancel-download',
  FileeCliRemove = '/filee/cli/remove',
  FileeConvert = '/filee/convert',
  FileeTaskStatus = '/filee/task/status',
  FileeTaskList = '/filee/task/list',
  FileeTaskCancel = '/filee/task/cancel',
  FileeWatch = '/filee/watch',
  FileeSettingsGet = '/filee/settings/get',
  FileeSettingsSave = '/filee/settings/save',
  FileeFormats = '/filee/formats',
  FileeEngines = '/filee/engines',
  FileeEngineInstall = '/filee/engine/install',
  FileeEngineRemove = '/filee/engine/remove',
  FileeEngineCancel = '/filee/engine/cancel',
  FileeReveal = '/filee/reveal',

  // info 文件处理器配置
  FileProcessorList = '/ai/file-processor/list',
  FileProcessorConfig = '/ai/file-processor/config',
  FileProcessorSetDefault = '/ai/file-processor/set-default',
  FileProcessorDocumentToMarkdown = '/ai/file-processor/document-to-markdown',
  FileProcessorCheckAvailability = '/ai/file-processor/check-availability',
  FileProcessorListCapabilities = '/ai/file-processor/list-capabilities',

  // info 文件处理器作业管理
  FileProcessorStartJob = '/ai/file-processor/start-job',
  FileProcessorGetJobStatus = '/ai/file-processor/get-job-status',
  FileProcessorCancelJob = '/ai/file-processor/cancel-job',
  FileProcessorListJobs = '/ai/file-processor/list-jobs',

  // info 文件处理器覆盖层配置
  FileProcessorGetOverrides = '/ai/file-processor/get-overrides',
  FileProcessorGetProcessorOverride = '/ai/file-processor/get-processor-override',
  FileProcessorUpdateProcessorOverride = '/ai/file-processor/update-processor-override',
  FileProcessorUpdateApiKeys = '/ai/file-processor/update-api-keys',
  FileProcessorUpdateCapabilityOverride = '/ai/file-processor/update-capability-override',
  FileProcessorUpdateOptions = '/ai/file-processor/update-options',
  FileProcessorGetMergedConfig = '/ai/file-processor/get-merged-config',
  FileProcessorGetAvailableProcessors = '/ai/file-processor/get-available-processors',

  // info OCR 执行
  OcrProcess = '/ai/ocr/process',

  // info 聊天附件 OCR（带缓存）
  OcrProcessChat = '/ai/ocr/process-chat',

  // info 知识库 OCR 图片识别
  AIKnowledgeOcr = '/ai/knowledge/ocr',

  // info 知识库索引健康检查 / 一键修复
  AIKnowledgeHealth = '/ai/knowledge/health',

  // info 知识项批量删除
  AIKnowledgeItemBatchDel = '/ai/knowledge/item/batchDel',

  // info 知识项批量重新索引
  AIKnowledgeItemBatchReindex = '/ai/knowledge/item/batchReindex',


  // info 联网搜索配置
  WebSearchGetConfig = '/ai/web-search/get-config',
  WebSearchSaveConfig = '/ai/web-search/save-config',
  // info 联网搜索源连接测试
  WebSearchTestProvider = '/ai/web-search/test-provider',

  // info 草稿缓存接口
  AIDraftSave = '/ai/draft/save',
  AIDraftLoad = '/ai/draft/load',
  AIDraftRemove = '/ai/draft/remove',

  // info ide-natives 原生 diff/token 接口（默认 POST）
  IdeNativesDiffLines = '/ai/ide-natives/diff/lines',
  IdeNativesDiffWords = '/ai/ide-natives/diff/words',
  IdeNativesDiffLineRuns = '/ai/ide-natives/diff/line-runs',
  IdeNativesDiffLineRunsWithin = '/ai/ide-natives/diff/line-runs-within',
  IdeNativesCountTokens = '/ai/ide-natives/count-tokens',

  // info 输入历史接口
  AIInputHistoryQuery = '/ai/input-history/query',
  AIInputHistoryRecord = '/ai/input-history/record',

  // info 消息编辑接口
  AIMessageEdit = '/ai/messages/edit',
  AIMessageFork = '/ai/messages/fork',
  AIMessageUndoEdit = '/ai/messages/undo-edit',

  // info 工具栏配置接口
  AIToolbarConfigSave = '/ai/toolbar/config/save',
  AIToolbarConfigLoad = '/ai/toolbar/config/load',

  // info 快捷短语接口
  AIQuickPhraseList = '/ai/quick-phrases/list',
  AIQuickPhraseCreate = '/ai/quick-phrases/create',
  AIQuickPhraseUpdate = '/ai/quick-phrases/update',
  AIQuickPhraseDelete = '/ai/quick-phrases/delete',

  // info 同步系统健康检查
  AISyncHealth = '/ai/sync/health',
  // info 同步系统指标
  AISyncMetrics = '/ai/sync/metrics',
  // info 同步系统批量操作
  AISyncBatch = '/ai/sync/batch',
  // info 同步系统审计日志查询
  AISyncAuditQuery = '/ai/sync/audit/query',
  // info 同步系统审计日志统计
  AISyncAuditStats = '/ai/sync/audit/stats',

  // info Web Browser 同步管理
  AIWebBrowserTabSave = '/ai/web-browser/tab/save',
  AIWebBrowserTabLoad = '/ai/web-browser/tab/load',
  AIWebBrowserTabDelete = '/ai/web-browser/tab/delete',
  AIWebBrowserTabList = '/ai/web-browser/tab/list',
  // info Web Browser 书签同步
  AIWebBrowserBookmarkSave = '/ai/web-browser/bookmark/save',
  AIWebBrowserBookmarkList = '/ai/web-browser/bookmark/list',
  AIWebBrowserBookmarkDelete = '/ai/web-browser/bookmark/delete',
  // info Web Browser 浏览历史同步
  AIWebBrowserHistorySave = '/ai/web-browser/history/save',
  AIWebBrowserHistoryQuery = '/ai/web-browser/history/query',
  AIWebBrowserHistoryDelete = '/ai/web-browser/history/delete',
  // info Web Browser 设置同步
  AIWebBrowserSettingsSave = '/ai/web-browser/settings/save',
  AIWebBrowserSettingsLoad = '/ai/web-browser/settings/load',
  AIWebBrowserSettingsReset = '/ai/web-browser/settings/reset',

  // info Web Browser 会话同步
  AIWebBrowserSessionSave = '/ai/web-browser/session/save',
  AIWebBrowserSessionLoad = '/ai/web-browser/session/load',
  AIWebBrowserSessionList = '/ai/web-browser/session/list',
  AIWebBrowserSessionDelete = '/ai/web-browser/session/delete',

  // info Web Browser 下载历史同步
  AIWebBrowserDownloadSave = '/ai/web-browser/download/save',
  AIWebBrowserDownloadQuery = '/ai/web-browser/download/query',
  AIWebBrowserDownloadDelete = '/ai/web-browser/download/delete',

  // info Web Browser Cookie 权限同步
  AIWebBrowserCookieSave = '/ai/web-browser/cookie/save',
  AIWebBrowserCookieList = '/ai/web-browser/cookie/list',
  AIWebBrowserCookieDelete = '/ai/web-browser/cookie/delete',

  // info Web Search 搜索历史同步
  AIWebSearchHistorySave = '/ai/web-search/history/save',
  AIWebSearchHistoryQuery = '/ai/web-search/history/query',
  AIWebSearchHistoryDelete = '/ai/web-search/history/delete',

  // info File Upload 文件上传历史同步
  AIFileUploadHistorySave = '/ai/file-upload/history/save',
  AIFileUploadHistoryQuery = '/ai/file-upload/history/query',
  AIFileUploadHistoryDelete = '/ai/file-upload/history/delete',

  // info Notification 通知设置同步
  AINotificationSettingsSave = '/ai/notification/settings/save',
  AINotificationSettingsLoad = '/ai/notification/settings/load',
  AINotificationSettingsReset = '/ai/notification/settings/reset',

  // info 编码 CLI 配置管理
  CodeCliGetConfig = '/ai/code-cli/get-config',
  // info 编码 CLI 轻量配置读取（仅 store 快照，供面板活跃期轮询，避免高频系统探测）
  CodeCliGetConfigLite = '/ai/code-cli/get-config-lite',
  CodeCliSaveConfig = '/ai/code-cli/save-config',
  CodeCliInstallTool = '/ai/code-cli/install-tool',
  CodeCliRemoveTool = '/ai/code-cli/remove-tool',
  CodeCliUpgradeTool = '/ai/code-cli/upgrade-tool',
  // info 编码 CLI 启动管理
  CodeCliLaunchTool = '/ai/code-cli/launch-tool',
  CodeCliGetAvailableTerminals = '/ai/code-cli/get-available-terminals',
  // info 编码 CLI Provider 配置解析
  CodeCliResolveProvider = '/ai/code-cli/resolve-provider',
  // info 编码 CLI 配置文件读写与清除
  CodeCliWriteConfigFiles = '/ai/code-cli/write-config-files',
  CodeCliReadConfigFiles = '/ai/code-cli/read-config-files',
  CodeCliClearConfig = '/ai/code-cli/clear-config',
  // info 编码 CLI 版本检测
  CodeCliCheckVersion = '/ai/code-cli/check-version',
  CodeCliGetLatestVersion = '/ai/code-cli/get-latest-version',
  // info 编码 CLI 连接对账（磁盘配置 vs 面板所选）
  CodeCliGetConnection = '/ai/code-cli/get-connection',
  // info 编码 CLI Claude 登录状态探测
  CodeCliCheckClaudeLogin = '/ai/code-cli/check-claude-login',
  // info 编码 CLI 域诊断（托管工具健康 / Claude 登录态）
  CodeCliDiagnose = '/ai/code-cli/diagnose',

  // info 诊断引擎（运行 / 状态轮询 / 取消 / 一键修复）
  DoctorRun = '/ai/doctor/run',
  DoctorState = '/ai/doctor/state',
  DoctorCancel = '/ai/doctor/cancel',
  DoctorFix = '/ai/doctor/fix',
  DoctorReport = '/ai/doctor/report',
  DoctorExport = '/ai/doctor/export',
  // info 性能看门狗诊断快照（只读）
  DoctorPerfWatchdogSnapshot = '/ai/doctor/perf-watchdog',
  // info 性能看门狗原始采样（导出 JSON/CSV）
  DoctorPerfWatchdogSamples = '/ai/doctor/perf-watchdog-samples',
  // info DeepSeek Harness（DSH）托管服务（Web UI 启动/停止/状态轮询）
  CodeCliDeepSeekHarnessStart = '/ai/code-cli/deepseek-harness/start',
  CodeCliDeepSeekHarnessStop = '/ai/code-cli/deepseek-harness/stop',
  CodeCliDeepSeekHarnessGetStatus = '/ai/code-cli/deepseek-harness/get-status',
  // info DSH 运行时资产盘点（反向读取 ~/.dsh 已装插件与技能，供插件互通面板展示）
  CodeCliDeepSeekHarnessInventory = '/ai/code-cli/deepseek-harness/inventory',
  // info Hermes Dashboard 托管服务（启动/停止/状态轮询）
  CodeCliHermesDashboardStart = '/ai/code-cli/hermes-dashboard/start',
  CodeCliHermesDashboardStop = '/ai/code-cli/hermes-dashboard/stop',
  CodeCliHermesDashboardGetStatus = '/ai/code-cli/hermes-dashboard/get-status',

  // info 编码 CLI ACP 对话（yuna 会话驱动 CLI 子进程）
  CodeCliAcpStartSession = '/ai/code-cli/acp/start-session',
  CodeCliAcpPrompt = '/ai/code-cli/acp/prompt',
  CodeCliAcpStop = '/ai/code-cli/acp/stop',
  CodeCliAcpPermissionConfirm = '/ai/code-cli/acp/permission/confirm',
  CodeCliAcpElicitation = '/ai/code-cli/acp/elicitation',
  CodeCliAcpPermissionList = '/ai/code-cli/acp/permission/list',
  CodeCliAcpConfigSet = '/ai/code-cli/acp/config/set',
  CodeCliAcpQueueManage = '/ai/code-cli/acp/queue/manage',
  CodeCliAcpWake = '/ai/code-cli/acp/wake',
  CodeCliAcpRestart = '/ai/code-cli/acp/restart',
  CodeCliAcpAuthenticate = '/ai/code-cli/acp/authenticate',
  CodeCliAcpFork = '/ai/code-cli/acp/fork',
  CodeCliAcpList = '/ai/code-cli/acp/list',
  CodeCliAcpExt = '/ai/code-cli/acp/ext',
  CodeCliAcpClose = '/ai/code-cli/acp/close',
  CodeCliAcpDeleteSession = '/ai/code-cli/acp/session/delete',
  CodeCliAcpSetEnabled = '/ai/code-cli/acp/set-enabled',
  CodeCliAcpAdapterStatus = '/ai/code-cli/acp/adapter/status',
  CodeCliAcpAdapterInstall = '/ai/code-cli/acp/adapter/install',
  CodeCliAcpHandshake = '/ai/code-cli/acp/handshake',
  // info 状态快照（T24：渲染层重载重建 state-snapshot）
  CodeCliAcpState = '/ai/code-cli/acp/state',
  // info 二进制偏好存储
  BinaryPreferenceQuery = '/binary/preference/query',
  BinaryPreferenceEdit = '/binary/preference/edit',
  BinaryPreferenceReset = '/binary/preference/reset',
  // info 二进制工具快照与自定义工具管理
  BinaryToolSnapshots = '/binary/tool-snapshots',
  BinaryCustomToolAdd = '/binary/custom-tool/add',
  BinaryCustomToolRemove = '/binary/custom-tool/remove',
  // info 查询工具运行时依赖者（卸载阻断预展示）
  BinaryToolDependents = '/binary/tool-dependents',

  // info 工具审批策略管理（始终允许工具持久化）
  AIApprovalPolicyManage = '/ai/approval-policy/manage',

  // info Web Browser 模块
  OpenClawWebBrowserNavigate = '/openclaw/webBrowser/navigate',
  OpenClawWebBrowserClearCookies = '/openclaw/webBrowser/clearCookies',
  OpenClawWebBrowserClearSiteData = '/openclaw/webBrowser/clearSiteData',
  OpenClawWebBrowserOpenExternal = '/openclaw/webBrowser/openExternal',

  // info Open-With 文件打开方式
  OpenClawFilesListOpenHandlers = '/openclaw/files/listOpenHandlers',
  OpenClawFilesOpenWith = '/openclaw/files/openWith',
  OpenClawFilesRevealInFolder = '/openclaw/files/revealInFolder',

  // info Workspace 文件沙箱操作
  OpenClawFilesResolveWorkspaceContext = '/openclaw/files/resolveWorkspaceContext',
  OpenClawFilesReadWorkspaceText = '/openclaw/files/readWorkspaceText',
  OpenClawFilesReadWorkspaceBinary = '/openclaw/files/readWorkspaceBinary',
  OpenClawFilesStatWorkspaceFile = '/openclaw/files/statWorkspaceFile',
  OpenClawFilesListWorkspaceOpenHandlers = '/openclaw/files/listWorkspaceOpenHandlers',
  OpenClawFilesOpenWorkspaceWith = '/openclaw/files/openWorkspaceWith',
  OpenClawFilesRevealWorkspaceFile = '/openclaw/files/revealWorkspaceFile',

  // info Session 轮次计时
  OpenClawSessionsTurnTimings = '/openclaw/sessions/turnTimings',

  // info Session 状态持久化
  OpenClawSessionsUpdateSettings = '/openclaw/sessions/updateSettings',

  // info Settings 工作区标签
  OpenClawSettingsWorkspaceLabels = '/openclaw/settings/workspaceLabels',
  OpenClawSettingsSetWorkspaceLabel = '/openclaw/settings/setWorkspaceLabel',

  // info 诊断 ACP 链路追踪（渲染侧上报与快照查询）
  OpenClawDiagnosticsRecordAcpTrace = '/openclaw/diagnostics/recordAcpTrace',
  OpenClawDiagnosticsAcpTraceSnapshot = '/openclaw/diagnostics/acpTraceSnapshot',

  // info TOTP 鉴权模块
  AuthTotpBind = '/auth/totp/bind',
  AuthTotpBindVerify = '/auth/totp/bind/verify',
  AuthTotpBinds = '/auth/totp/binds',
  AuthTotpBindDelete = '/auth/totp/bind/delete',
  AuthTotpValidate = '/auth/totp/validate',
  AuthTotpStatus = '/auth/totp/status',

  // info 远程终端 socket 专属路由（自动注册）
  RemoteTerminalSessionCreate = '/socket/remoteTerminal/session/create',
  RemoteTerminalSessionAttach = '/socket/remoteTerminal/session/attach',
  RemoteTerminalSessionDetach = '/socket/remoteTerminal/session/detach',
  RemoteTerminalSessionWrite = '/socket/remoteTerminal/session/write',
  RemoteTerminalSessionResize = '/socket/remoteTerminal/session/resize',
  RemoteTerminalSessionClose = '/socket/remoteTerminal/session/close',
  RemoteTerminalOutput = '/socket/remoteTerminal/output',
  RemoteTerminalExit = '/socket/remoteTerminal/exit',

  // info 远程终端访问配置（manage-api）
  RemoteTerminalAccessQuery = '/remoteTerminal/access/query',
  RemoteTerminalAccessUpdate = '/remoteTerminal/access/update',

  // info 终端会话管理 REST 路由（复用 remoteTerminalManager，支持外部 API 调用测试）
  TerminalSessionCreate = '/terminal/session/create',
  TerminalSessionList = '/terminal/session/list',
  TerminalSessionRead = '/terminal/session/read',
  TerminalSessionWrite = '/terminal/session/write',
  TerminalSessionDestroy = '/terminal/session/destroy',
  // info 终端内启动编码 CLI 命令构建
  TerminalCodeCliBuildOrder = '/terminal/code-cli/build-order',

  // info 独立窗口模块（agent/editor 布局窗口、独立浏览器窗口、独立终端窗口）
  // info 窗口创建/聚焦：newWindow / newEditorWindow / openOrFocusAgent / openOrFocusEditor / openBrowser / openTerminal
  YunaWindowOpen = '/yuna/window/open',
  // info 自窗口管理：close / minimize / toggleMaximize / getState / surfaceStatus
  YunaWindowManage = '/yuna/window/manage',
  // info 子窗口信号上报：browserReady
  YunaWindowSignal = '/yuna/window/signal',
  // info 原生对话框：open（file/directory/multi）/ save
  YunaWindowPick = '/yuna/window/pick',

  // info 独立浏览器会话级配置应用（UA/Accept-Language/代理/请求头/追踪拦截）
  YunaBrowserSession = '/yuna/browser/session',
  // info 独立浏览器环境清理（cookie/存储/缓存）
  YunaBrowserClear = '/yuna/browser/clear',
  // info 独立浏览器抓包核心（CDP 捕获/列表/详情/导出/Hook/Storage/会话 + 代理 MITM/CA + AI 分析派发）
  YunaBrowserCapture = '/yuna/browser/capture',

  // info IDE 终端后端 RPC（会话/回放/SFTP/密码/内置 profile/端口检测）
  IdeTerminalRpc = '/ide/terminal/rpc',
  // info IDE 专属 MCP RPC（临时 server 连接/断开/删除/状态查询）
  IdeMcpRpc = '/ide/mcp/rpc',
  // info IDE 浏览器跨窗口联动（打开设置/命令回执）
  IdeBrowserRpc = '/ide/browser/rpc',
  IdeBrowserRelayRpc = '/ide/browser-relay/rpc',
  // info IDE 应用设置读写（语言/配色/编辑器等，独立窗口共享）
  IdeSettingsRpc = '/ide/settings/rpc',
  // info SA 从 IDE 导入模型的数据源聚合（上游同口径账户 id + 明文 key + 模型清单）
  IdeOsaImportSourcesRpc = '/ide/osa-import/sources',
  // info SA 删除从 IDE 导入的模型服务（清网关标记/投影排除 + 重写 config.yaml + 重启 osa-server）
  IdeOsaImportRemoveRpc = '/ide/osa-import/remove',
  // info IDE 通用偏好键值（原渲染层 localStorage 迁移目标）
  IdePreferencesRpc = '/ide/preferences/rpc',
  // info IDE 内置 agent 对话 RPC（线程管理 + 流式对话派发）
  IdeChatRpc = '/ide/chat/rpc',
  // info internal-URL 补全 RPC（scheme 列表 + 单 scheme 候选）
  IdeUrlCompletionRpc = '/ide/url-completion/rpc',
  // info IDE 工作区 RPC（目录挂载/文件树/磁盘读写/选图入附件）
  IdeWorkspaceRpc = '/ide/workspace/rpc',
  /** 工作区文件原始字节 / 元信息（GET，file:// 方案按需读取） */
  IdeWorkspaceFile = '/ide/workspace/file',
  IdeMediaFile = '/ide/media/file',
  // info IDE Git RPC（状态/diff/分支/提交/推送）
  IdeGitRpc = '/ide/git/rpc',
  // info IDE 常驻服务 RPC（列举/状态/日志/停止/重启）
  IdeServiceRpc = '/ide/service/rpc',
  // info IDE 后台任务 RPC（快照列举/取消）
  IdeAsyncJobRpc = '/ide/async-job/rpc',
  // info IDE 工具步一行摘要 RPC
  IdeStepSummaryRpc = '/ide/step-summary/rpc',
  // info IDE 七期运行时 RPC（eval/webkit/专业工具/下载/启动/OVNFS/预测/小模型/聚光）
  IdePhase7RuntimeRpc = '/ide/phase7-runtime/rpc',
  // info IDE 可观测性 RPC（审批记录回放 / 用量账本范围统计）
  IdeObservabilityRpc = '/ide/observability/rpc',
  // info IDE 目标模式状态 RPC（当前线程 goal 快照）
  IdeGoalStateRpc = '/ide/goal-state/rpc',
  // info IDE 代理运行时 RPC（账户池配额统计 / worker 池统计）
  IdeAgentRuntimeRpc = '/ide/agent-runtime/rpc',
  // info IDE 会话包 RPC（导出/导入 .ypack 文件 + 子会话树/生命周期）
  IdeSessionPackRpc = '/ide/session-pack/rpc',
  // info IDE 分享上传 RPC（密封包默认本地，gist 需显式开启）
  IdeShareUploadRpc = '/ide/share-upload/rpc',
  // info IDE 图像外链托管 RPC（统计查询/缓存清理）
  IdeBlobBrokerRpc = '/ide/blob-broker/rpc',
  // info IDE 协作会话 RPC（创建/加入/离开/状态/轮询）
  IdeCollabRpc = '/ide/collab/rpc',
  // info IDE 协作 guest 事件流（SSE，长连接推送增量帧）
  IdeCollabEvents = '/ide/collab/events',
  // info IDE 全文搜索 RPC（rg 引擎内容搜索/替换）
  IdeContentSearchRpc = '/ide/content-search/rpc',
  // info IDE 安全扫描 SARIF 导入 RPC（多文件解析并写入项目隔离扫描库）
  IdeSecurityScanImport = '/ide/security-scan/import',
  // info IDE 安全扫描跨扫比较 RPC（最近两次或指定两次扫描差异）
  IdeSecurityScanCompare = '/ide/security-scan/compare',
  // info IDE 安全扫描保留列举 RPC（扫描元数据与统计）
  IdeSecurityScanList = '/ide/security-scan/list',
  // info IDE 插件容器 RPC（安装/启停/市场/运行态）
  IdePluginRpc = '/ide/plugin/rpc',
  // info IDE 插件客户端 bundle 源码分发（渲染层 fetch → Blob → import）
  IdePluginFile = '/ide/plugin/file',
  // info IDE 插件客户端组合脚本（U6 全套：多入口单请求 + 内容寻址 rev）
  IdePluginCombo = '/ide/plugin/combo',
  // info IDE 插件包资产静态分发（U-assets：media type 白名单 + nosniff/SVG CSP/etag 304）
  IdePluginAsset = '/ide/plugin/asset',
  // info IDE 自动更新 RPC（检查/下载/安装/状态）
  IdeUpdateRpc = '/ide/update/rpc',
  // info IDE 设置域扩展 RPC（模型发现/bot 工具/项目 agent 配置）
  IdeSettingsActionsRpc = '/ide/settings-actions/rpc',
  // info IDE 飞书 bot 用户授权 RPC（回调地址/授权/取消/断开）
  IdeFeishuRpc = '/ide/feishu/rpc',
  // info IDE Provider OAuth 登录 RPC（codex 等 CLI 统一登录）
  IdeProviderOauthRpc = '/ide/provider-oauth/rpc',
  // info IDE 扩展管理 RPC（市场搜索/详情/市场源/本地 vsix 安装）
  IdeExtensionsRpc = '/ide/extensions/rpc',
  // info IDE 扩展文件原始字节（扩展宿主按需 fetch 扩展代码与资源，注册阶段不预读）
  IdeExtensionFile = '/ide/extensions/file',
  // info IDE 生态 RPC（发现清单 + 工作区钩子状态/审批）
  IdeEcosystemRpc = '/ide/ecosystem/rpc',
  // info IDE 桌宠设置 RPC（读取/更新桌宠设置快照，更新后推送桌宠窗口）
  IdePetSettingsRpc = '/ide/pet-settings/rpc',
  // info 桌宠皮肤素材静态路由（GET /pet-asset/:root/:file，仅放行扫描登记的 root）
  PetAssetFile = '/pet-asset/:root/:file',
  // info 桌宠表情贴纸静态路由（GET /pet-meme/:root/:file，仅放行扫描登记的 memes 目录）
  PetMemeFile = '/pet-meme/:root/:file',
  // info 桌宠头像静态路由（GET /pet-avatar/:root，服务扫描登记的 <root>-avatar.png）
  PetAvatarFile = '/pet-avatar/:root',
  // info IDE 辅助模型批量翻译（键值文本 → 目标语言译文映射）
  IdeTranslate = '/ide/translate',
  // info IDE 语音朗读（文本入队）
  IdeVoiceSpeak = '/ide/voice/speak',
  // info IDE 语音朗读（停止并清空队列）
  IdeVoiceStop = '/ide/voice/stop',
  // info IDE 语音避让（降低当前播放增益）
  IdeVoiceDuck = '/ide/voice/duck',
  // info IDE 语音避让恢复（恢复当前播放增益）
  IdeVoiceUnduck = '/ide/voice/unduck',
  // info IDE 语音合成缓存占用统计与清理
  IdeVoiceCacheStats = '/ide/voice/cache/stats',
  IdeVoiceCacheClear = '/ide/voice/cache/clear',
  // info IDE 流式语音朗读（开始/增量/结束，首段就绪即播放）
  IdeVoiceStreamStart = '/ide/voice/stream/start',
  IdeVoiceStreamPush = '/ide/voice/stream/push',
  IdeVoiceStreamEnd = '/ide/voice/stream/end',
  // info IDE 调试会话查询（DAP 会话列表 + 活跃会话）
  IdeDapSessionList = '/ide/dap/session-list',
  // info IDE 调试栈查询（会话/线程 → stackTrace 结构化）
  IdeDapStack = '/ide/dap/stack',
  // info IDE 调试作用域查询（帧 → scopes 结构化）
  IdeDapScopes = '/ide/dap/scopes',
  // info IDE 调试变量查询（变量引用平铺 / 帧变量树）
  IdeDapVariables = '/ide/dap/variables',
  // info IDE 调试适配器清单（内置登记 + 本机可用性 + 安装提示）
  IdeDapAdapters = '/ide/dap/adapters',
  // info IDE 调试执行面（服务端审批通过后执行调试动作）
  IdeDapAction = '/ide/dap/action',
  // info IDE 调试断点面（设置/移除/列出源码断点，支持未启动会话的待应用断点）
  IdeDapBreakpoints = '/ide/dap/breakpoints',
}

export enum RequestRequestEnum {
  Get = 'GET',
  Post = 'POST',
  Put = 'PUT',
  Delete = 'DELETE',
  Patch = 'PATCH',
  Options = 'OPTIONS',
  Head = 'HEAD',
}

export enum SourceEnum {
  Socket = 'SOCKET',
  Request = 'REQUEST',
}
