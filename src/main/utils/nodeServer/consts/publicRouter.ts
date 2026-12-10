// info 开放路由在注册时会默认加上前缀/public-api/,所以下面需要指定/public/
// info 外部使用实际路径demo /public-api + share/folder/now/clipboard = /public-api/share/folder/now/clipboard
export enum PublicNodeIPCServerUrl {
  ShareFolderNowClipboard = '/share/folder/now/clipboard',
  ShareFolderWriteInClipboard = '/share/folder/write/in/clipboard',
  ShareFolderCreateAssignFolder = '/share/folder/create/assign/folder',
  // info 电脑基础信息查询
  ComputerBasicsInfo = '/public/computer/basicsInfo',
  // info IDE agent 行为档位（语气人设/身份介绍/委派策略）查询与修改
  AgentBehavior = '/public/agent/behavior',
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
  // info 桌面壁纸模块 - 批量新增壁纸
  DesktopWallpaperBatchAdd = '/public/desktop/wallpaper/batch/add',
  // info 桌面壁纸模块 - 编辑壁纸
  DesktopWallpaperEdit = '/public/desktop/wallpaper/edit',
  // info 桌面壁纸模块 - 删除壁纸
  DesktopWallpaperDel = '/public/desktop/wallpaper/del',
  // info 桌面壁纸模块 - 编辑播放控制器
  DesktopWallpaperControlEdit = '/public/desktop/wallpaper/control/edit',
  // info 桌面壁纸模块 - 快退/快进视频（上一个/下一个）
  DesktopWallpaperBackOrForward = '/public/desktop/wallpaper/backOrForward',
  // info 桌面壁纸模块 - 指定显示器播放
  DesktopWallpaperAssignPlay = '/public/desktop/wallpaper/assign/play',
  // info 桌面壁纸模块 - 播放合辑新增
  DesktopWallpaperPlayListAdd = '/public/desktop/wallpaper/playList/add',
  // info 桌面壁纸模块 - 播放合辑编辑
  DesktopWallpaperPlayListEdit = '/public/desktop/wallpaper/playList/edit',
  // info 桌面壁纸模块 - 播放合辑删除
  DesktopWallpaperPlayListDel = '/public/desktop/wallpaper/playList/del',
  // info 桌面壁纸模块 - 播放合辑查询
  DesktopWallpaperPlayListQuery = '/public/desktop/wallpaper/playList/query',
  // info 桌面壁纸模块 - 播放合辑绑定壁纸
  DesktopWallpaperPlayListBind = '/public/desktop/wallpaper/playList/bind',
  // info 桌面壁纸模块 - 播放合辑解绑壁纸
  DesktopWallpaperPlayListDelBind = '/public/desktop/wallpaper/playList/delBind',
  // info 桌面壁纸模块 - 挂载配置查询
  DesktopWallpaperAttachConfigQuery = '/public/desktop/wallpaper/attachConfig/query',
  // info 桌面壁纸模块 - 挂载配置编辑
  DesktopWallpaperAttachConfigEdit = '/public/desktop/wallpaper/attachConfig/edit',
  // info 桌面壁纸模块 - 挂载配置诊断
  DesktopWallpaperAttachConfigDiagnostic = '/public/desktop/wallpaper/attachConfig/diagnostic',
  // info 桌面壁纸模块 - 挂载配置重建窗口
  DesktopWallpaperAttachConfigRebuildWindow = '/public/desktop/wallpaper/attachConfig/rebuildWindow',
  // info 桌面壁纸模块 - 挂载配置查询 Windows 版本
  DesktopWallpaperWindowsVersion = '/public/desktop/wallpaper/attachConfig/windowsVersion',
  // info 桌面壁纸模块 - 视频截图
  DesktopWallpaperScreenshot = '/public/desktop/wallpaper/screenshot',
  // info 桌面壁纸模块 - 批量视频截图
  DesktopWallpaperScreenshotBatch = '/public/desktop/wallpaper/screenshot/batch',
  // info 桌面壁纸模块 - 壁纸窗口查询
  DesktopWallpaperWindowsQuery = '/public/desktop/wallpaper/windows/query',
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
  // info 微信为长轮询渠道，不经 webhook 接收
  ChannelTelegramWebhook = '/channels/telegram/webhook',
  ChannelFeishuWebhook = '/channels/feishu/webhook',
}
