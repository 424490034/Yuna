import { NodeIPCServerUrl } from '../../consts/router';
import DesktopWallpaperLastVideoFunc from '../../server/desktopWallpaper/control/lastVideo';
import DesktopWallpaperNextVideoFunc from '../../server/desktopWallpaper/control/nextVideo';
import DesktopWallpaperPlayVideoFunc from '../../server/desktopWallpaper/control/playVideo';
import DesktopWallpaperAssignPlayVideoFunc from '../../server/desktopWallpaper/control/assignPlay';
import DesktopWallpaperEditControlFunc from '../../server/wallpaper/editControl';
import DesktopWallpaperOpenOrCloseFunc from '../../server/desktopWallpaper/control/openOrClose';
import DesktopWallpaperEditAssignVolumeFunc from '../../server/desktopWallpaper/control/editAssignVolume';
import DesktopWallpaperEditPlayerList from '../../server/desktopWallpaper/control/editPlayerList';
import DesktopWallpaperAddPlayList from '../../server/desktopWallpaper/playList/add';
import DesktopWallpaperDelPlayList from '../../server/desktopWallpaper/playList/del';
import DesktopWallpaperEditPlayList from '../../server/desktopWallpaper/playList/edit';
import DesktopWallpaperQueryPlayList from '../../server/desktopWallpaper/playList/query';
import DesktopWallpaperBindToPlayList from '../../server/desktopWallpaper/playList/bind';
import DesktopWallpaperDelBindToPlayList from '../../server/desktopWallpaper/playList/delBind';
import DesktopWallpaperBackOrFastForwardVideosFunc from '../../server/desktopWallpaper/control/backOrFastForwardVideos';
import DesktopWallpaperAttachConfigQueryFunc from '../../server/desktopWallpaper/attachConfig/query';
import DesktopWallpaperAttachConfigEditFunc from '../../server/desktopWallpaper/attachConfig/edit';
import DesktopWallpaperAttachConfigDiagnosticFunc from '../../server/desktopWallpaper/attachConfig/diagnostic';
import DesktopWallpaperAttachConfigRebuildWindowFunc from '../../server/desktopWallpaper/attachConfig/rebuildWindow';
import DesktopWallpaperWindowsVersionQueryFunc from '../../server/desktopWallpaper/attachConfig/windowsVersion';
import DesktopWallpaperWindowsQueryFunc from '../../server/desktopWallpaper/window/query';

// info 乐享壁纸模块 - 壁纸窗口通信
export default {
  [NodeIPCServerUrl.DesktopWallpaperLastVideo]: DesktopWallpaperLastVideoFunc,
  [NodeIPCServerUrl.DesktopWallpaperNextVideo]: DesktopWallpaperNextVideoFunc,
  [NodeIPCServerUrl.DesktopWallpaperPlayVideo]: DesktopWallpaperPlayVideoFunc,
  [NodeIPCServerUrl.DesktopWallpaperAssignPlayVideo]:
    DesktopWallpaperAssignPlayVideoFunc,
  [NodeIPCServerUrl.DesktopWallpaperEditControl]:
    DesktopWallpaperEditControlFunc,
  [NodeIPCServerUrl.DesktopWallpaperOpenOrClose]:
    DesktopWallpaperOpenOrCloseFunc,
  [NodeIPCServerUrl.DesktopWallpaperEditAssignVolume]:
    DesktopWallpaperEditAssignVolumeFunc,
  [NodeIPCServerUrl.DesktopWallpaperEditPlayerList]:
    DesktopWallpaperEditPlayerList,
  // info 视频列表组模块
  [NodeIPCServerUrl.DesktopWallpaperPlayListAdd]: DesktopWallpaperAddPlayList,
  [NodeIPCServerUrl.DesktopWallpaperPlayListEdit]: DesktopWallpaperEditPlayList,
  [NodeIPCServerUrl.DesktopWallpaperPlayListDel]: DesktopWallpaperDelPlayList,
  [NodeIPCServerUrl.DesktopWallpaperPlayListQuery]:
    DesktopWallpaperQueryPlayList,
  [NodeIPCServerUrl.DesktopWallpaperPlayListDelAssignVideo]:
    DesktopWallpaperDelBindToPlayList,
  [NodeIPCServerUrl.DesktopWallpaperPlayListBindAssignVideo]:
    DesktopWallpaperBindToPlayList,
  [NodeIPCServerUrl.DesktopWallpaperFastForwardVideo]:
    DesktopWallpaperBackOrFastForwardVideosFunc,
  // info 壁纸窗口附加配置
  [NodeIPCServerUrl.DesktopWallpaperAttachConfigQuery]:
    DesktopWallpaperAttachConfigQueryFunc,
  [NodeIPCServerUrl.DesktopWallpaperAttachConfigEdit]:
    DesktopWallpaperAttachConfigEditFunc,
  [NodeIPCServerUrl.DesktopWallpaperAttachConfigDiagnostic]:
    DesktopWallpaperAttachConfigDiagnosticFunc,
  [NodeIPCServerUrl.DesktopWallpaperAttachConfigRebuildWindow]:
    DesktopWallpaperAttachConfigRebuildWindowFunc,
  [NodeIPCServerUrl.DesktopWallpaperWindowsVersionQuery]:
    DesktopWallpaperWindowsVersionQueryFunc,
  // info 壁纸窗口列表
  [NodeIPCServerUrl.DesktopWallpaperWindowsQuery]:
    DesktopWallpaperWindowsQueryFunc,
};
