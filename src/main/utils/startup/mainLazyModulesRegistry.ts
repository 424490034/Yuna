/**
 * 主进程延迟模块清单：静态只描述路径与触发点，模块本体在首次使用时加载。
 */
import { defineMainLazyModule } from './mainLazyModuleDefine';

/** 主进程延迟模块清单 */
export const mainLazyModules = {
  aria2Application: defineMainLazyModule(
    './utils/aria2/Aria2Application', '窗口就绪前提供下载配置，后端就绪后初始化下载引擎',
    () => import('../aria2/Aria2Application'),
  ),
  observability: defineMainLazyModule(
    './utils/aiRuntime/observability', '应用就绪后启动性能看门狗与 OTel',
    () => import('../aiRuntime/observability'),
  ),
  coreSession: defineMainLazyModule(
    './utils/aiRuntime/core/session', '延后阶段清理遗留 pending 消息',
    () => import('../aiRuntime/core/session'),
  ),
  coreMemory: defineMainLazyModule(
    './utils/aiRuntime/core/memory/MemoryService', '退出阶段关闭记忆服务 SQLite',
    () => import('../aiRuntime/core/memory/MemoryService'),
  ),
  knowledgeStartupRecovery: defineMainLazyModule(
    './utils/aiRuntime/core/KnowledgeStartupRecovery', '延后阶段恢复中断的知识库索引',
    () => import('../aiRuntime/core/KnowledgeStartupRecovery'),
  ),
  repositoryJobManager: defineMainLazyModule(
    './utils/ai/tools/repository/JobManager', '延后阶段恢复知识库任务队列',
    () => import('../ai/tools/repository/JobManager'),
  ),
  knowledgeSearchService: defineMainLazyModule(
    './utils/ai/tools/repository/KnowledgeSearchService', '延后阶段初始化知识库检索服务',
    () => import('../ai/tools/repository/KnowledgeSearchService'),
  ),
  aiKnowledgeStore: defineMainLazyModule(
    './utils/nodeServer/store/ai/knowledge', '退出阶段销毁知识库存储',
    () => import('../nodeServer/store/ai/knowledge'),
  ),
  openclawStartup: defineMainLazyModule(
    './utils/openclaw/utils/startup', '延后阶段部署技能并拉起 Gateway',
    () => import('../openclaw/utils/startup'),
  ),
  goalBoot: defineMainLazyModule(
    './utils/aiRuntime/ide/goals/goalBoot', '延后阶段恢复后台目标框架',
    () => import('../aiRuntime/ide/goals/goalBoot'),
  ),
  binaryUnpacker: defineMainLazyModule(
    './utils/binary/binaryUnpacker', '延后阶段初始化二进制依赖管理',
    () => import('../binary/binaryUnpacker'),
  ),
  uvEnv: defineMainLazyModule(
    './utils/openclaw/utils/uv-env', '延后阶段预热网络环境',
    () => import('../openclaw/utils/uv-env'),
  ),
  openclawUpdater: defineMainLazyModule(
    './utils/openclaw/updater', '主窗口创建末尾装配更新器',
    () => import('../openclaw/updater'),
  ),
  desktopWindow: defineMainLazyModule(
    './utils/desktopWindow', '首帧后桌面/壁纸联动与系统事件',
    () => import('../desktopWindow'),
  ),
  tray: defineMainLazyModule(
    './utils/tray', '主窗口可见后注册托盘与退出销毁',
    () => import('../tray'),
  ),
  formatControl: defineMainLazyModule(
    './utils/nodeServer/store/video/format/formatControl', '主窗口关闭时清理格式控制状态',
    () => import('../nodeServer/store/video/format/formatControl'),
  ),
  electronControl: defineMainLazyModule(
    './utils/nodeServer/store/electron/control', '锁屏/解锁与 Explorer 崩溃监控',
    () => import('../nodeServer/store/electron/control'),
  ),
  videoInfoCache: defineMainLazyModule(
    './utils/nodeServer/store/video/info/videoInfoCache', '全部窗口关闭时清理视频缓存定时器',
    () => import('../nodeServer/store/video/info/videoInfoCache'),
  ),
  downloadBridge: defineMainLazyModule(
    './utils/downloadBridge', '延后阶段启动/退出阶段停止下载桥',
    () => import('../downloadBridge'),
  ),
  browserRelayBoot: defineMainLazyModule(
    './utils/aiRuntime/ide/browser/browserRelayBoot', '应用就绪后自动连接与退出清理',
    () => import('../aiRuntime/ide/browser/browserRelayBoot'),
  ),
  gatewayInstance: defineMainLazyModule(
    './utils/nodeServer/server/openclaw/instance', '退出阶段停止 Gateway',
    () => import('../nodeServer/server/openclaw/instance'),
  ),
  languageSupportBootstrap: defineMainLazyModule(
    './utils/aiRuntime/ide/lsp/languageSupportBootstrap', '延后阶段加载语言支持',
    () => import('../aiRuntime/ide/lsp/languageSupportBootstrap'),
  ),
  lspDiagnosticsPush: defineMainLazyModule(
    './utils/aiRuntime/ide/lsp/lspDiagnosticsPush', '应用就绪后推送 LSP 诊断',
    () => import('../aiRuntime/ide/lsp/lspDiagnosticsPush'),
  ),
  edgeIpcBridge: defineMainLazyModule(
    './utils/aiRuntime/agents/edge/edgeIpcBridge', '应用就绪后注册 Edge 控制通道',
    () => import('../aiRuntime/agents/edge/edgeIpcBridge'),
  ),
  edgeViewRegistry: defineMainLazyModule(
    './utils/aiRuntime/agents/edge/edgePlaywright/edgeViewRegistry', '应用就绪后初始化 Edge 视图注册表',
    () => import('../aiRuntime/agents/edge/edgePlaywright/edgeViewRegistry'),
  ),
  screenshotWin: defineMainLazyModule(
    './utils/routerWin/screenshot/win', '生产环境主窗口可见后初始化截图',
    () => import('../routerWin/screenshot/win'),
  ),
  kkDesktopWin: defineMainLazyModule(
    './utils/routerWin/kkDesktop/win', '后端就绪后按配置拉起桌宠窗口',
    () => import('../routerWin/kkDesktop/win'),
  ),
  ideWin: defineMainLazyModule(
    './utils/routerWin/ide/win', 'IDE 调试会话或工作区文件参数打开窗口',
    () => import('../routerWin/ide/win'),
  ),
  yunaAppWindow: defineMainLazyModule(
    './utils/routerWin/ide/yunaAppWindow', '主窗口注册为 yuna 平台窗口并生成加载地址',
    () => import('../routerWin/ide/yunaAppWindow'),
  ),
  yunaQuitState: defineMainLazyModule(
    './utils/routerWin/ide/yunaQuitState', '全部窗口关闭时判断 IDE 退出标记',
    () => import('../routerWin/ide/yunaQuitState'),
  ),
  clipboardManager: defineMainLazyModule(
    './utils/clipboard/ClipboardManager', '后端就绪后初始化剪贴板单例',
    () => import('../clipboard/ClipboardManager'),
  ),
  desktopTrayLnk: defineMainLazyModule(
    './utils/nodeServer/store/desktopLnk/trayLnk', '延后阶段扫描桌面快捷方式托盘',
    () => import('../nodeServer/store/desktopLnk/trayLnk'),
  ),
  desktopLnkScanProgress: defineMainLazyModule(
    './utils/nodeServer/utils/desktopLnkScanProgress', '关键阶段注册桌面链接扫描进度 IPC',
    () => import('../nodeServer/utils/desktopLnkScanProgress'),
  ),
  cacheStore: defineMainLazyModule(
    './utils/nodeServer/utils/cacheStore', '主窗口可见后清理过期缓存',
    () => import('../nodeServer/utils/cacheStore'),
  ),
  nodeServer: defineMainLazyModule(
    './utils/nodeServer', '关键阶段启动 Express 服务',
    () => import('../nodeServer'),
  ),
  basicsStore: defineMainLazyModule(
    './utils/nodeServer/store/basicsModel', '关键阶段同步下载 CLI endpoint',
    () => import('../nodeServer/store/basicsModel'),
  ),
  legacyThreadMigration: defineMainLazyModule(
    './utils/nodeServer/server/ideAsync/legacyThreadMigration', '主窗口加载前归集历史会话',
    () => import('../nodeServer/server/ideAsync/legacyThreadMigration'),
  ),
  aria2CliEndpoint: defineMainLazyModule(
    './utils/aria2/cliEndpoint', '关键阶段写入/退出阶段清理 CLI endpoint',
    () => import('../aria2/cliEndpoint'),
  ),
  downloadCliIntegration: defineMainLazyModule(
    './utils/aria2/downloadCliIntegration', '应用就绪后注册下载中心 CLI 集成 IPC',
    () => import('../aria2/downloadCliIntegration'),
  ),
  fileType: defineMainLazyModule(
    './utils/fileType', '主窗口就绪与第二实例处理文件参数',
    () => import('../fileType'),
  ),
  petSettingsStore: defineMainLazyModule(
    './utils/petDesktop/petSettingsStore', '后端就绪后读取桌宠联动配置',
    () => import('../petDesktop/petSettingsStore'),
  ),
  programData: defineMainLazyModule(
    './utils/programData', '关键阶段创建程序目录',
    () => import('../programData'),
  ),
  nodeUtils: defineMainLazyModule(
    './utils/node/utils', '主窗口关闭与退出阶段清理目录/日志',
    () => import('../node/utils'),
  ),
  extHostNodeProcess: defineMainLazyModule(
    './utils/aiRuntime/ide/extensions/extHostNodeProcess', '应用就绪后注册扩展宿主 IPC',
    () => import('../aiRuntime/ide/extensions/extHostNodeProcess'),
  ),
  ncmDecodeModule: defineMainLazyModule(
    './utils/ncmDecode', '第二实例打开 .ncm 文件时解码',
    () => import('../ncmDecode'),
  ),
  mainGlobalShortcut: defineMainLazyModule(
    './utils/mainGlobalShortcut', '关键阶段后注册全局快捷键',
    () => import('../mainGlobalShortcut'),
  ),
  menuBuilder: defineMainLazyModule(
    './menu', '主窗口创建末尾构建应用菜单',
    () => import('../../menu'),
  ),
} as const;
