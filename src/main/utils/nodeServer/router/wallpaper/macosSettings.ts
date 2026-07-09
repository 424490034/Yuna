import { NodeIPCServerUrl } from '../../consts/router';
import MacOSWallpaperSettingsQueryFunc from '../../server/wallpaper/macosSettingsQuery';
import MacOSWallpaperSettingsUpdateFunc from '../../server/wallpaper/macosSettingsUpdate';
import MacOSWallpaperSettingsResetFunc from '../../server/wallpaper/macosSettingsReset';
import MacOSWallpaperSettingsSyncToggleFunc from '../../server/wallpaper/macosSettingsSyncToggle';
import MacOSQuickDockQueryFunc from '../../server/wallpaper/macosQuickDockQuery';
import MacOSQuickDockAddFunc from '../../server/wallpaper/macosQuickDockAdd';
import MacOSQuickDockRemoveFunc from '../../server/wallpaper/macosQuickDockRemove';
import MacOSQuickDockReorderFunc from '../../server/wallpaper/macosQuickDockReorder';

// info macOS壁纸设置模块路由
export default {
  [NodeIPCServerUrl.MacOSWallpaperSettingsQuery]:
    MacOSWallpaperSettingsQueryFunc,
  [NodeIPCServerUrl.MacOSWallpaperSettingsUpdate]:
    MacOSWallpaperSettingsUpdateFunc,
  [NodeIPCServerUrl.MacOSWallpaperSettingsReset]:
    MacOSWallpaperSettingsResetFunc,
  [NodeIPCServerUrl.MacOSWallpaperSettingsSyncToggle]:
    MacOSWallpaperSettingsSyncToggleFunc,
  [NodeIPCServerUrl.MacOSQuickDockQuery]: MacOSQuickDockQueryFunc,
  [NodeIPCServerUrl.MacOSQuickDockAdd]: MacOSQuickDockAddFunc,
  [NodeIPCServerUrl.MacOSQuickDockRemove]: MacOSQuickDockRemoveFunc,
  [NodeIPCServerUrl.MacOSQuickDockReorder]: MacOSQuickDockReorderFunc,
};
