// info 综合管理对外访问页面 — 受限安全 API 白名单
// info 包含只读查询 + 受限写操作（壁纸切换、文件打开、文件删除）
// info 所有写操作在后端均经过路径白名单校验与扩展名白名单校验，防止越权访问
import { NodeIPCServerUrl } from './router';

// info manage-api 允许暴露的 NodeIPCServerUrl 白名单
// info 每个条目对应一个已注册的 LogicStrategyPattern 处理函数
export const ManageApiWhitelist: NodeIPCServerUrl[] = [
  // info macOS 壁纸设置
  NodeIPCServerUrl.MacOSWallpaperSettingsQuery,
  NodeIPCServerUrl.MacOSWallpaperSettingsUpdate,
  NodeIPCServerUrl.MacOSWallpaperSettingsReset,
  NodeIPCServerUrl.MacOSWallpaperSettingsSyncToggle,
  // info macOS 快捷栏（Dock 快捷方式）
  NodeIPCServerUrl.MacOSQuickDockQuery,
  NodeIPCServerUrl.MacOSQuickDockAdd,
  NodeIPCServerUrl.MacOSQuickDockRemove,
  NodeIPCServerUrl.MacOSQuickDockReorder,
  // info 壁纸查询与启动
  NodeIPCServerUrl.WallpaperQuery,
  NodeIPCServerUrl.WallpaperStartup,
  // info 壁纸全量查询（乐享壁纸画廊）
  NodeIPCServerUrl.DesktopWallpaperQuery,
  // info 壁纸合辑列表查询（乐享壁纸画廊）
  NodeIPCServerUrl.DesktopWallpaperPlayListQuery,
  // info 壁纸播放控制
  NodeIPCServerUrl.DesktopWallpaperEditControl,
  NodeIPCServerUrl.DesktopWallpaperLastVideo,
  NodeIPCServerUrl.DesktopWallpaperNextVideo,
  NodeIPCServerUrl.DesktopPlayControlQuery,
  NodeIPCServerUrl.DesktopPlayControlEdit,
  // info 常用文件（根路径查询 + 文件列表 + 打开 + 删除 + 下载 + 上传）
  NodeIPCServerUrl.CommonFilesRootPath,
  NodeIPCServerUrl.CommonFilesList,
  NodeIPCServerUrl.CommonFilesOpen,
  NodeIPCServerUrl.CommonFilesDelete,
  NodeIPCServerUrl.CommonFilesDownload,
  NodeIPCServerUrl.CommonFilesUpload,
  // info OpenClaw 网关状态
  NodeIPCServerUrl.OpenClawGatewayStatus,
  // info 剪贴板历史（只读）
  NodeIPCServerUrl.ClipboardHistory,
  // info 任务栏信息（MenuBar 布局计算需要）
  NodeIPCServerUrl.TaskbarInfo,
  // info 远程终端访问配置（开关 + IP 白名单）
  NodeIPCServerUrl.RemoteTerminalAccessQuery,
  NodeIPCServerUrl.RemoteTerminalAccessUpdate,
  // info 编码 CLI（已安装工具轻量快照 + 项目列表 + 项目目录打开 + 终端内启动命令构建）
  NodeIPCServerUrl.CodeCliGetConfigLite,
  NodeIPCServerUrl.ProjectList,
  NodeIPCServerUrl.ContextMenuOpenCodeCli,
  NodeIPCServerUrl.TerminalCodeCliBuildOrder,
];
