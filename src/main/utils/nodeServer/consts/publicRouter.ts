// info 开放路由在注册时会默认加上前缀/public-api/,所以下面需要指定/public/
// info 外部使用实际路径demo /public-api + share/folder/now/clipboard = /public-api/share/folder/now/clipboard
export enum PublicNodeIPCServerUrl {
  ShareFolderNowClipboard = '/share/folder/now/clipboard',
  ShareFolderWriteInClipboard = '/share/folder/write/in/clipboard',
  ShareFolderCreateAssignFolder = '/share/folder/create/assign/folder',
  // info 电脑基础信息查询
  ComputerBasicsInfo = '/public/computer/basicsInfo',
  // info 共享文件夹 - 获取运行中的共享列表
  ShareFolderRunningList = '/public/share/folder/running/list',
  // info 共享文件夹 - 启动指定共享文件夹
  ShareFolderStart = '/public/share/folder/start',
  // info 共享文件夹 - 编辑共享文件夹配置
  ShareFolderEdit = '/public/share/folder/edit',
  // info 共享文件夹 - 新增共享文件夹
  ShareFolderAdd = '/public/share/folder/add',
  // info 桌面壁纸模块 - 状态查询
  DesktopWallpaperStatus = '/public/desktop/wallpaper/status',
  // info 桌面壁纸模块 - 显示器数据查询
  DesktopWallpaperDisplays = '/public/desktop/wallpaper/displays',
  // info 桌面壁纸模块 - 新增壁纸
  DesktopWallpaperAdd = '/public/desktop/wallpaper/add',
  // info 桌面壁纸模块 - 查询壁纸列表
  DesktopWallpaperQuery = '/public/desktop/wallpaper/query',
  // info 桌面壁纸模块 - 获取壁纸详情
  DesktopWallpaperDetail = '/public/desktop/wallpaper/detail',
  // info 桌面壁纸模块 - 播放/切换壁纸
  DesktopWallpaperPlay = '/public/desktop/wallpaper/play',
  // info 桌面壁纸模块 - 下一个壁纸
  DesktopWallpaperNext = '/public/desktop/wallpaper/next',
  // info 桌面壁纸模块 - 上一个壁纸
  DesktopWallpaperLast = '/public/desktop/wallpaper/last',
  // info 桌面壁纸模块 - 开启/关闭壁纸
  DesktopWallpaperOpenOrClose = '/public/desktop/wallpaper/openOrClose',
  // info 桌面壁纸模块 - 查询播放控制器
  DesktopWallpaperControlQuery = '/public/desktop/wallpaper/control/query',
  // info 桌面壁纸模块 - 调整音量
  DesktopWallpaperVolume = '/public/desktop/wallpaper/volume',
  // info 桌面壁纸模块 - 切换播放模式
  DesktopWallpaperPlayPattern = '/public/desktop/wallpaper/playPattern',
  // info DLNA 模块 - 发现设备
  DLNADiscoverDevices = '/public/dlna/discover/devices',
  // info DLNA 模块 - 获取设备列表
  DLNAGetDevices = '/public/dlna/get/devices',
  // info DLNA 模块 - 获取服务端IP
  DLNAGetServerIP = '/public/dlna/get/serverIP',
  // info DLNA 模块 - 媒体投屏
  DLNACastMedia = '/public/dlna/cast/media',
  // info DLNA 模块 - 播放控制
  DLNAControlPlayback = '/public/dlna/control/playback',
  // info DLNA 模块 - 获取播放状态
  DLNAGetPlaybackStatus = '/public/dlna/get/playback/status',
  // info DLNA 模块 - 设置音量
  DLNASetVolume = '/public/dlna/set/volume',
  // info DLNA 模块 - 获取音量
  DLNAGetVolume = '/public/dlna/get/volume',
  // info DLNA 模块 - 调整音量
  DLNAAdjustVolume = '/public/dlna/adjust/volume',
  // info DLNA 模块 - 播放列表投屏
  DLNACastPlaylist = '/public/dlna/cast/playlist',
  // info DLNA 模块 - 下一曲
  DLNAPlaylistNext = '/public/dlna/playlist/next',
  // info DLNA 模块 - 上一曲
  DLNAPlaylistPrev = '/public/dlna/playlist/prev',
  // info DLNA 模块 - 解析媒体URL
  DLNAResolveMediaUrls = '/public/dlna/resolve/mediaUrls',
  // info DLNA 模块 - 获取播放列表状态
  DLNAGetPlaylistStatus = '/public/dlna/playlist/status',
  // info DLNA 模块 - 上传配置查询
  DLNAUploadConfigQuery = '/public/dlna/upload/config/query',
  // info DLNA 模块 - 上传配置编辑
  DLNAUploadConfigEdit = '/public/dlna/upload/config/edit',
  // info DLNA 手机遥控器 - 交换会话
  DLNARemoteExchangeSession = '/public/dlna/remote/session/exchange',
  // info DLNA 手机遥控器 - 查询会话
  DLNARemoteGetSession = '/public/dlna/remote/session/get',
  // info DLNA 手机遥控器 - 续期会话
  DLNARemoteRenewSession = '/public/dlna/remote/session/renew',
  // info DLNA 手机遥控器 - 上传文件
  DLNARemoteUploadFile = '/public/dlna/remote/upload',
  // info DLNA 手机遥控器 - 上传记录查询
  DLNARemoteQueryUploads = '/public/dlna/remote/upload/list',
  // info DLNA 手机遥控器 - 上传记录删除
  DLNARemoteDeleteUpload = '/public/dlna/remote/upload/delete',
  // info DLNA 手机遥控器 - 上传记录投屏
  DLNARemoteCastUpload = '/public/dlna/remote/upload/cast',
  // info DLNA 手机遥控器 - 发现设备
  DLNARemoteDiscoverDevices = '/public/dlna/remote/discover/devices',
  // info DLNA 手机遥控器 - 获取设备列表
  DLNARemoteGetDevices = '/public/dlna/remote/get/devices',
  // info DLNA 手机遥控器 - 播放控制
  DLNARemoteControlPlayback = '/public/dlna/remote/control/playback',
  // info DLNA 手机遥控器 - 获取播放状态
  DLNARemoteGetPlaybackStatus = '/public/dlna/remote/get/playback/status',
  // info DLNA 手机遥控器 - 设置音量
  DLNARemoteSetVolume = '/public/dlna/remote/set/volume',
  // info DLNA 手机遥控器 - 获取音量
  DLNARemoteGetVolume = '/public/dlna/remote/get/volume',
  // info DLNA 手机遥控器 - 下一曲
  DLNARemotePlaylistNext = '/public/dlna/remote/playlist/next',
  // info DLNA 手机遥控器 - 上一曲
  DLNARemotePlaylistPrev = '/public/dlna/remote/playlist/prev',
  // info DLNA 手机遥控器 - 获取播放列表状态
  DLNARemoteGetPlaylistStatus = '/public/dlna/remote/playlist/status',
  // info DLNA 手机遥控器 - 媒体文件访问
  DLNARemoteMedia = '/dlna-remote-media/:storedName',
  // info DLNA 手机遥控器 - 共享文件下载
  DLNARemoteSharedFileDownload = '/public/dlna/remote/shared/file/download',
  // info DLNA 手机遥控器 - 获取远程配置
  DLNARemoteGetConfig = '/public/dlna/remote/config/get',
  // info DLNA 手机遥控器 - 系统打开上传文件
  DLNARemoteOpenFile = '/public/dlna/remote/upload/open',
  // info DLNA 手机遥控器 - 共享文件列表
  DLNARemoteSharedFileList = '/public/dlna/remote/shared/file/list',
  // info DLNA 手机遥控器 - 共享文件投屏
  DLNARemoteSharedFileCast = '/public/dlna/remote/shared/file/cast',
  // info DLNA 手机遥控器 - 共享文件夹播放列表投屏
  DLNARemoteSharedFolderCastPlaylist = '/public/dlna/remote/shared/folder/cast/playlist',
  // info DLNA 手机遥控器 - 共享文件系统打开
  DLNARemoteSharedFileOpen = '/public/dlna/remote/shared/file/open',

  // info 渠道 webhook 接收
  ChannelDiscordWebhook = '/channels/discord/webhook',
  ChannelTelegramWebhook = '/channels/telegram/webhook',
  ChannelFeishuWebhook = '/channels/feishu/webhook',
  ChannelWechatWebhook = '/channels/wechat/webhook',

  // info API 网关端点
  GatewayOpenAI = '/v1/chat/completions',
  GatewayAnthropic = '/v1/messages',
}
