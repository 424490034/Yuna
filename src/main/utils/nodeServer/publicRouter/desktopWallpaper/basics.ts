import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
// info 壁纸状态查询
import DesktopWallpaperStatusFunc from '../../server/desktopWallpaper/public/status';
// info 显示器数据查询
import DesktopWallpaperDisplaysFunc from '../../server/desktopWallpaper/public/displays';
// info 新增壁纸
import DesktopWallpaperAddFunc from '../../server/desktopWallpaper/public/add';
// info 查询壁纸列表
import DesktopWallpaperQueryFunc from '../../server/desktopWallpaper/public/query';
// info 获取壁纸详情
import DesktopWallpaperDetailFunc from '../../server/desktopWallpaper/public/detail';
// info 播放/切换壁纸
import DesktopWallpaperPlayFunc from '../../server/desktopWallpaper/public/play';
// info 下一个壁纸
import DesktopWallpaperNextFunc from '../../server/desktopWallpaper/public/next';
// info 上一个壁纸
import DesktopWallpaperLastFunc from '../../server/desktopWallpaper/public/last';
// info 开启/关闭壁纸
import DesktopWallpaperOpenOrCloseFunc from '../../server/desktopWallpaper/public/openOrClose';
// info 查询播放控制器
import DesktopWallpaperControlQueryFunc from '../../server/desktopWallpaper/public/controlQuery';
// info 调整音量
import DesktopWallpaperVolumeFunc from '../../server/desktopWallpaper/public/volume';
// info 切换播放模式
import DesktopWallpaperPlayPatternFunc from '../../server/desktopWallpaper/public/playPattern';
// info 批量新增壁纸
import DesktopWallpaperBatchAddFunc from '../../server/desktopWallpaper/list/batchCreate';
// info 编辑壁纸
import DesktopWallpaperEditFunc from '../../server/desktopWallpaper/list/edit';
// info 删除壁纸
import DesktopWallpaperDelFunc from '../../server/desktopWallpaper/list/del';
// info 编辑播放控制器
import DesktopWallpaperControlEditFunc from '../../server/desktopWallpaper/control/edit';
// info 快退/快进视频
import DesktopWallpaperBackOrForwardFunc from '../../server/desktopWallpaper/control/backOrFastForwardVideos';
// info 指定显示器播放
import DesktopWallpaperAssignPlayFunc from '../../server/desktopWallpaper/control/assignPlay';
// info 播放合辑新增
import DesktopWallpaperPlayListAddFunc from '../../server/desktopWallpaper/playList/add';
// info 播放合辑编辑
import DesktopWallpaperPlayListEditFunc from '../../server/desktopWallpaper/playList/edit';
// info 播放合辑删除
import DesktopWallpaperPlayListDelFunc from '../../server/desktopWallpaper/playList/del';
// info 播放合辑查询
import DesktopWallpaperPlayListQueryFunc from '../../server/desktopWallpaper/playList/query';
// info 播放合辑绑定壁纸
import DesktopWallpaperPlayListBindFunc from '../../server/desktopWallpaper/playList/bind';
// info 播放合辑解绑壁纸
import DesktopWallpaperPlayListDelBindFunc from '../../server/desktopWallpaper/playList/delBind';
// info 挂载配置查询
import DesktopWallpaperAttachConfigQueryFunc from '../../server/desktopWallpaper/attachConfig/query';
// info 挂载配置编辑
import DesktopWallpaperAttachConfigEditFunc from '../../server/desktopWallpaper/attachConfig/edit';
// info 挂载配置诊断
import DesktopWallpaperAttachConfigDiagnosticFunc from '../../server/desktopWallpaper/attachConfig/diagnostic';
// info 挂载配置重建窗口
import DesktopWallpaperAttachConfigRebuildWindowFunc from '../../server/desktopWallpaper/attachConfig/rebuildWindow';
// info 挂载配置查询 Windows 版本
import DesktopWallpaperWindowsVersionFunc from '../../server/desktopWallpaper/attachConfig/windowsVersion';
// info 视频截图
import DesktopWallpaperScreenshotFunc from '../../server/desktopWallpaper/videoScreenshot';
// info 批量视频截图
import DesktopWallpaperScreenshotBatchFunc from '../../server/desktopWallpaper/videoBatchScreenshot';
// info 壁纸窗口查询
import DesktopWallpaperWindowsQueryFunc from '../../server/desktopWallpaper/window/query';

export default {
  [PublicNodeIPCServerUrl.DesktopWallpaperStatus]: DesktopWallpaperStatusFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperDisplays]: DesktopWallpaperDisplaysFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAdd]: DesktopWallpaperAddFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperQuery]: DesktopWallpaperQueryFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperDetail]: DesktopWallpaperDetailFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlay]: DesktopWallpaperPlayFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperNext]: DesktopWallpaperNextFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperLast]: DesktopWallpaperLastFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperOpenOrClose]: DesktopWallpaperOpenOrCloseFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperControlQuery]: DesktopWallpaperControlQueryFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperVolume]: DesktopWallpaperVolumeFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayPattern]: DesktopWallpaperPlayPatternFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperBatchAdd]: DesktopWallpaperBatchAddFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperEdit]: DesktopWallpaperEditFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperDel]: DesktopWallpaperDelFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperControlEdit]: DesktopWallpaperControlEditFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperBackOrForward]: DesktopWallpaperBackOrForwardFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAssignPlay]: DesktopWallpaperAssignPlayFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListAdd]: DesktopWallpaperPlayListAddFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListEdit]: DesktopWallpaperPlayListEditFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListDel]: DesktopWallpaperPlayListDelFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListQuery]: DesktopWallpaperPlayListQueryFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListBind]: DesktopWallpaperPlayListBindFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperPlayListDelBind]: DesktopWallpaperPlayListDelBindFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAttachConfigQuery]: DesktopWallpaperAttachConfigQueryFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAttachConfigEdit]: DesktopWallpaperAttachConfigEditFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAttachConfigDiagnostic]: DesktopWallpaperAttachConfigDiagnosticFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperAttachConfigRebuildWindow]: DesktopWallpaperAttachConfigRebuildWindowFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperWindowsVersion]: DesktopWallpaperWindowsVersionFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperScreenshot]: DesktopWallpaperScreenshotFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperScreenshotBatch]: DesktopWallpaperScreenshotBatchFunc,
  [PublicNodeIPCServerUrl.DesktopWallpaperWindowsQuery]: DesktopWallpaperWindowsQueryFunc,
};
