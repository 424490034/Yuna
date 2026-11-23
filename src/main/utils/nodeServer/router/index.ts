import { Request, Response } from 'express';
import { RegisterSocketProps } from '../utils/registerSocket';
import {
  NodeIPCServerUrl,
  RequestRequestEnum,
  SourceEnum,
} from '../consts/router';

import MessageFunc from '../server/message';

import { DefaultEventsMap, Socket } from 'socket.io';

// info 系统工具模块
import FileToolsRouter from './fileTool';
// info 通用文件操作模块
import FileRouter from './file/basics';

// info 外部监听模块
import ListenToRouter from './listen/basics';

// info 系统硬件模块信息
import SystemBasicsRouter from './system/basics';
// info 项目管理 - 子路由
import ProjectManageRouter from './project/manage';

// info 系统右键菜单 - 子路由
import ContextMenuRouter from './contextMenus/basics';

// info PowerShell模块 - 子路由
import PowershellBasicsRouter from './powershell/basics';

// info 系统乐享壁纸模块 - 子路由
import DesktopBasicsRouter from './desktop/basics';

// info 视频转码模块 - 子路由
import VideoFormatRouter from './videoFormat/basics';

// info wallpaper子路由
import WallpaperVideoRouter from './wallpaper/video';
import WallpaperMacOSSettingsRouter from './wallpaper/macosSettings';
import WallpaperRecordingRouter from './wallpaper/recording';

// info 视频剪辑子路由
import VideoClipRouter from './videoClip/basics';

// info AI模块子路由
import AIBasicsRouter from './ai/basics';

// info 系统全局配置接口
import SystemGlobal from './SystemGlobal/basics';

// info 共享文件夹子路由
import ShareFolderRouter from './shareFolder/basics';
import { PublicNodeIPCServerUrl } from '../consts/publicRouter';

// 导入Aria2下载管理路由
import { aria2Router } from './aria2';
// info 宿主应用级设置路由
import { appSettingsRouter } from './appSettings';

// info LTC歌词转换工具 - 子路由
import { ltcRouter } from './ltc';
import { screenshotRouter } from './screenshot';
import { RecorderFullRouter } from './recorderFull';
import { nowPlayingRouter } from './nowPlaying';
import { bluetoothRouter } from './bluetooth';
import { dlnaRouter } from './dlna';
import { wlanRouter } from './wlan';
import { remoteTerminalRouter } from './remoteTerminal';
import { remoteTerminalAccessRouter } from './remoteTerminalAccess';
import VideoCollectionRouter from './videoCollection/basics';
import VideoComposeRouter from './videoCompose/basics';
import { taskbarRouter } from './taskbar';
import { performanceRouter } from './performance';
import { clipboardRouter } from './clipboard';
import EdgeBookmarksRouter from './edge/bookmarks';
import EdgeHistoryRouter from './edge/history';
import EdgeSettingsRouter from './edge/settings';
import EdgeFaviconCacheRouter from './edge/faviconCache';
import EdgeAIRouter from './edge/ai';
import WallpaperAIRouter from './wallpaper/ai';
import DesktopAIRouter from './desktop/ai';
import TerminalAISessionsRouter from './terminal/sessions';
// info 终端会话管理 REST 路由（外部 API 调用测试）
import TerminalSessionManageRouter from './terminal/sessionManage';
// info Yuna 独立窗口 - 子路由
import { asyncWindowRouter } from './asyncWindow';
// info Yuna 独立浏览器会话/清理/抓包 - 子路由
import { asyncBrowserRouter } from './asyncBrowser';
// info IDE 终端/浏览器后端 RPC - 子路由
import { ideAsyncRouter } from './ideAsync';
import AppAIRouter from './app/ai';

// info Composer 同步端点 - 子路由
import ComposerRouter from './ai/composer';
// info Skills 管理器 - 子路由
import SkillManagerRouter from './ai/skillManager';
// info MCP 管理器 - 子路由
import McpRouter from './ai/mcp';
// info 语音讨论 - 子路由
import { discussionRouter } from './ai/discussion';
// info Feature 设置 - 子路由
import FeatureRouter from './ai/feature';
// info 编码 CLI 配置管理 - 子路由
import CodeCliRouter from './ai/codeCli';
import DoctorRouter from './ai/doctor';
// info 二进制偏好存储 - 子路由
import BinaryPreferenceRouter from './ai/binaryPreference';
// info 渠道日志 - 子路由
import ChannelsRouter from './ai/channels';
import SchedulerRouter from './ai/scheduler';

// info API 网关管理 - 子路由
import GatewayRouter from './ai/gateway';

// info OpenClaw 模块子路由
import OpenClawRouter from './openclaw/basics';
// info 群聊房间管理 - 子路由
import { groupChatRoomRoutes } from './openclaw/groupChat/room';
// info 群聊成员管理 - 子路由
import { groupChatMemberRoutes } from './openclaw/groupChat/member';
// info 群聊角色管理 - 子路由
import { groupChatRoleRoutes } from './openclaw/groupChat/role';
// info 群聊Agent绑定 - 子路由
import { groupChatAgentBindingRoutes } from './openclaw/groupChat/agentBinding';
// info 群聊消息 - 子路由
import { groupChatMessageRoutes } from './openclaw/groupChat/message';
// info 群聊公司 - 子路由
import { groupChatCompanyRoutes } from './openclaw/groupChat/company';
// info 群聊任务 - 子路由
import { groupChatTaskRoutes } from './openclaw/groupChat/task';
// info 群聊提及 - 子路由
import { groupChatMentionRoutes } from './openclaw/groupChat/mention';
// info 群聊编排 - 子路由
import { groupChatOrchestrationRoutes } from './openclaw/groupChat/orchestration';
// info 群聊汇总 - 子路由
import { groupChatSummaryRoutes } from './openclaw/groupChat/summary';
// info 群聊策略 - 子路由
import { groupChatStrategyRoutes } from './openclaw/groupChat/strategy';
// info 群聊仓库扫描 - 子路由
import { groupChatRepoRoutes } from './openclaw/groupChat/repo';

// info Notepad 编辑器 - 子路由
import NotepadRouter from './notepad/basics';

// info 翻译历史记录 - 子路由
import TranslateHistoryRouter from './translate/history';

// info TOTP 鉴权模块 - 子路由
import { totpRouter } from './auth';

export type InfoResponse = {
  status?: string;
  message?: string;
};

export type LogicFuncProps<T, R> = {
  source: SourceEnum;
  requestBody: Request<T>;
  responseBody: {
    body: R;
  } & Response<R>;
} & RegisterSocketProps;

export type SocketFuncProps<T, R> = {
  socket: Socket<DefaultEventsMap, DefaultEventsMap, DefaultEventsMap>;
  source: SourceEnum;
  requestBody: T;
  responseBody: {
    body: R;
  } & Response<R>;
} & RegisterSocketProps;

export type PostType = RequestRequestEnum | RequestRequestEnum[];

type NeedCustomPostRequestUrlType = Partial<
  Record<NodeIPCServerUrl | PublicNodeIPCServerUrl, PostType>
>;

// info 需要注册指定的路由方式配置 默认post 暂时只支持get post
export const NeedCustomPostRequestUrl: NeedCustomPostRequestUrlType = {
  [NodeIPCServerUrl.ComputerBasicsConfig]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PowerShellStart]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PowerShellStop]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PowerShellNext]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PowerShellPrev]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.ListenToResponder]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // 允许 NowPlaying 获取接口支持 GET/POST
  [NodeIPCServerUrl.NowPlayingGet]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // 允许 DLNA 设备列表、服务器IP、设备发现 支持 GET/POST
  [NodeIPCServerUrl.DLNAGetDevices]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.DLNAGetServerIP]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.DLNADiscoverDevices]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // 播放列表与队列管理：castPlaylist 仅 POST；next/prev 支持 GET/POST
  [NodeIPCServerUrl.DLNACastPlaylist]: RequestRequestEnum.Post,
  [NodeIPCServerUrl.DLNAPlaylistNext]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.DLNAPlaylistPrev]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // 播放列表状态查询：支持 GET/POST
  [NodeIPCServerUrl.DLNAGetPlaylistStatus]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.WlanScan]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.BluetoothScan]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.WlanConnected]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.WlanConnectionType]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.BluetoothConnected]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.BluetoothEnabled]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.WlanEnabled]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.TaskbarInfo]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info 常用文件下载使用 GET（便于浏览器直接触发下载）
  [NodeIPCServerUrl.CommonFilesDownload]: RequestRequestEnum.Get,
  [NodeIPCServerUrl.TaskbarSetAutoHide]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PerformanceCpu]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PerformanceMemory]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.PerformanceNetwork]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.ClipboardHistory]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info OpenClaw GET 查询接口
  [NodeIPCServerUrl.OpenClawDiagnosticsSnapshot]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawGatewayStatus]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawGatewayHealth]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawGatewayInfo]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawGatewayControlUI]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawAgentsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawChannelsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawChannelsStatus]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSessionsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSessionsDel]: [RequestRequestEnum.Post],
  [NodeIPCServerUrl.OpenClawSessionsPatch]: [RequestRequestEnum.Post],
  [NodeIPCServerUrl.OpenClawModelsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawModelsCatalog]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSkillsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawProvidersList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawProvidersVendors]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSettingsQuery]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawCronList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawUsageStats]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawUsageRecentTokenHistory]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawChannelsAccounts]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawChannelsTargets]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSkillsConfig]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSkillsQuickAccess]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawProvidersDetail]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawLogsQuery]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawLogsDir]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawLogsFiles]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawProviderAccountsDefault]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
    RequestRequestEnum.Put,
  ],
  [NodeIPCServerUrl.OpenClawProviderAccounts]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawProviderSnapshot]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawControlQuery]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawAppGatewayInfo]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawDevicesList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawDevicesApprove]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawDevicesReject]: RequestRequestEnum.Post,
  [NodeIPCServerUrl.OpenClawControlEdit]: RequestRequestEnum.Post,

  [NodeIPCServerUrl.OpenClawDevicesExecSecurity]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info 子智能体监控接口（仅声明需要 GET 的接口，POST 为默认）
  [NodeIPCServerUrl.OpenClawSubagentsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSubagentsStats]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawSubagentsGraph]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info 消息路由绑定接口（仅声明需要 GET 的接口，POST 为默认）
  [NodeIPCServerUrl.OpenClawBindingsList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawBindingsGraph]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawBindingsStats]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.OpenClawBindingsChannels]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info 群聊房间管理 GET 查询接口
  [NodeIPCServerUrl.OpenClawGroupChatRoomList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  // info 群聊角色管理 GET 查询接口
  [NodeIPCServerUrl.OpenClawGroupChatRoleList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info API 网关 GET 查询接口（前端 useRequest 以 method: 'get' 调用）
  [NodeIPCServerUrl.GatewayApiKeyList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.GatewayModelAliasList]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info TOTP 鉴权 GET 查询接口（前端 useRequest 以 method: 'get' 调用）
  [NodeIPCServerUrl.AuthTotpBinds]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],
  [NodeIPCServerUrl.AuthTotpStatus]: [
    RequestRequestEnum.Get,
    RequestRequestEnum.Post,
  ],

  // info 扩展文件按需读取：扩展宿主 fetch 扩展代码/资源，浏览器直接 GET（不走 JSON-RPC 包装）
  [NodeIPCServerUrl.IdeExtensionFile]: RequestRequestEnum.Get,

  // info 工作区文件按需读取：file:// 方案下工作台/扩展宿主 GET 原始字节或元信息
  [NodeIPCServerUrl.IdeWorkspaceFile]: RequestRequestEnum.Get,
  [NodeIPCServerUrl.IdeMediaFile]: RequestRequestEnum.Get,

  // info MCP 连接状态 SSE 事件流：仅 GET（EventSource 只支持 GET），首帧全量快照 + 后续增量
  [NodeIPCServerUrl.McpStatusEvents]: RequestRequestEnum.Get,

  // info 语音讨论 SSE 事件流：仅 GET（EventSource 只支持 GET），首帧快照 + 经事件总线推增量
  [NodeIPCServerUrl.AiDiscussionEvents]: RequestRequestEnum.Get,

  // info 协作 guest 事件流：仅 GET（EventSource 只支持 GET），首帧补发 + 后续增量
  [NodeIPCServerUrl.IdeCollabEvents]: RequestRequestEnum.Get,
  // info 本地 TTS 连续 PCM 流（渲染层 EventSource 订阅）
  [NodeIPCServerUrl.IdeVoicePcmStream]: RequestRequestEnum.Get,

  // [NodeIPCServerUrl.CpuInfo]: RequestRequestEnum.Get,
};

// info 逻辑层处理函数 注册时会作为注册函数进行注册
export const LogicStrategyPattern: Record<string, unknown> = {
  ...SystemBasicsRouter,
  ...VideoFormatRouter,
  ...ProjectManageRouter,
  ...ContextMenuRouter,
  ...PowershellBasicsRouter,
  ...DesktopBasicsRouter,
  ...WallpaperVideoRouter,
  ...WallpaperMacOSSettingsRouter,
  ...WallpaperRecordingRouter,
  ...FileToolsRouter,
  ...FileRouter,
  ...VideoClipRouter,
  ...AIBasicsRouter,
  ...SystemGlobal,
  ...ShareFolderRouter,
  ...ListenToRouter,
  // Aria2下载管理路由
  ...aria2Router,
  // info 宿主应用级设置路由
  ...appSettingsRouter,
  // info LTC歌词转换工具 - 子路由
  ...ltcRouter,
  ...screenshotRouter,
  ...RecorderFullRouter,
  ...nowPlayingRouter,
  ...bluetoothRouter,
  ...wlanRouter,
  ...dlnaRouter,
  ...remoteTerminalRouter,
  ...remoteTerminalAccessRouter,
  ...VideoCollectionRouter,
  ...VideoComposeRouter,
  ...taskbarRouter,
  ...performanceRouter,
  ...clipboardRouter,
  ...EdgeBookmarksRouter,
  ...EdgeHistoryRouter,
  ...EdgeSettingsRouter,
  ...EdgeFaviconCacheRouter,
  ...EdgeAIRouter,
  ...WallpaperAIRouter,
  ...DesktopAIRouter,
  ...AppAIRouter,
  ...TerminalAISessionsRouter,
  // info 终端会话管理 REST 路由（外部 API 调用测试）
  ...TerminalSessionManageRouter,
  // info Yuna 独立窗口 - 子路由
  ...asyncWindowRouter,
  // info Yuna 独立浏览器会话/清理/抓包 - 子路由
  ...asyncBrowserRouter,
  // info IDE 终端/浏览器后端 RPC - 子路由
  ...ideAsyncRouter,
  ...ComposerRouter,
  ...SkillManagerRouter,
  ...McpRouter,
  // info 语音讨论 - 子路由
  ...discussionRouter,
  ...FeatureRouter,
  ...CodeCliRouter,
  ...DoctorRouter,
  ...BinaryPreferenceRouter,
  ...ChannelsRouter,
  ...SchedulerRouter,
  ...GatewayRouter,
  ...OpenClawRouter,
  // info 群聊房间管理 - 子路由
  ...groupChatRoomRoutes,
  // info 群聊成员管理 - 子路由
  ...groupChatMemberRoutes,
  // info 群聊角色管理 - 子路由
  ...groupChatRoleRoutes,
  // info 群聊Agent绑定 - 子路由
  ...groupChatAgentBindingRoutes,
  // info 群聊消息 - 子路由
  ...groupChatMessageRoutes,
  // info 群聊公司 - 子路由
  ...groupChatCompanyRoutes,
  // info 群聊任务 - 子路由
  ...groupChatTaskRoutes,
  // info 群聊提及 - 子路由
  ...groupChatMentionRoutes,
  // info 群聊编排 - 子路由
  ...groupChatOrchestrationRoutes,
  // info 群聊汇总 - 子路由
  ...groupChatSummaryRoutes,
  // info 群聊策略 - 子路由
  ...groupChatStrategyRoutes,
  // info 群聊仓库扫描 - 子路由
  ...groupChatRepoRoutes,
  // info Notepad 编辑器 - 子路由
  ...NotepadRouter,
  // info 翻译历史记录 - 子路由
  ...TranslateHistoryRouter,
  // info TOTP 鉴权模块 - 子路由
  ...totpRouter,
  [NodeIPCServerUrl.Message]: MessageFunc,
};

// info 动态注册不适用于electron
// export async function registerPattern(): Promise<
//   // eslint-disable-next-line @typescript-eslint/no-explicit-any
//   Record<NodeIPCServerUrl, any>
// > {
//   const urls = Object.keys(NodeIPCServerUrl);

//   let routeImport = {};
//   await ArrayMap<string, void>({
//     list: urls,
//     callback: async (item: string) => {
//       if (item) {
//         const serverPath = '../server';
//         const key = NodeIPCServerUrl[item as keyof typeof NodeIPCServerUrl];
//         const url = serverPath + key;
//         const func = (await import(url)).default;

//         routeImport = {
//           ...routeImport,
//           [key]: func,
//         };
//       }
//     },
//   });

//   // eslint-disable-next-line @typescript-eslint/no-explicit-any
//   return routeImport as Record<NodeIPCServerUrl, any>;
// }
