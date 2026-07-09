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
};
