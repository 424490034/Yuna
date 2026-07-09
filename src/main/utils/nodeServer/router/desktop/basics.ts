// info 系统桌面模块
import DesktopLnkFunc from '../../server/desktopLnk/query';
import DesktopControlPanelFunc from '../../server/desktopLnk/controlPanel';
import DesktopFileExplorerFunc from '../../server/desktopLnk/fileExplorer';
import DesktopMyComputerFunc from '../../server/desktopLnk/myComputer';
import DesktopNetworkFunc from '../../server/desktopLnk/network';
import DesktopRecycleBinFunc from '../../server/desktopLnk/recycleBin';
import DesktopTrashFileFunc from '../../server/desktopLnk/trashFile';
import DesktopSettingFunc from '../../server/desktopLnk/setting';
import DesktopDownloadsFunc from '../../server/desktopLnk/downloads';
import DesktopOpenFileFunc from '../../server/desktopLnk/openFile';
import CommonFilesRootPathFunc from '../../server/commonFiles/rootPath';
import CommonFilesListFunc from '../../server/commonFiles/list';
import CommonFilesOpenFunc from '../../server/commonFiles/open';
import CommonFilesDeleteFunc from '../../server/commonFiles/delete';

import CommonFilesDownloadFunc from '../../server/commonFiles/download';
import CommonFilesUploadFunc from '../../server/commonFiles/upload';
import CommonFilesDropFunc from '../../server/commonFiles/drop';
import CommonFilesPasteClipboardFunc from '../../server/commonFiles/pasteClipboard';
import { NodeIPCServerUrl } from '../../consts/router';
// info 乐享壁纸模块
import WallpaperQueryFunc from '../../server/wallpaper/query';
import WallpaperStartupFunc from '../../server/wallpaper/startup';
import VideoScreenshotFunc from '../../server/desktopWallpaper/videoScreenshot';
import VideoBatchScreenshotFunc from '../../server/desktopWallpaper/videoBatchScreenshot';

// info 乐享壁纸模块 - 列表增删改查
import DesktopWallpaperAddFunc from '../../server/desktopWallpaper/list/add';
import DesktopWallpaperBatchCreateFunc from '../../server/desktopWallpaper/list/batchCreate';
import DesktopWallpaperDelFunc from '../../server/desktopWallpaper/list/del';
import DesktopWallpaperEditFunc from '../../server/desktopWallpaper/list/edit';
import DesktopWallpaperQueryFunc from '../../server/desktopWallpaper/list/query';
import DesktopWallpaperDetailFunc from '../../server/desktopWallpaper/list/detail';
// info 乐享壁纸模块 - 配置器
import DesktopPlayControlQueryFunc from '../../server/desktopWallpaper/control/query';
import DesktopPlayControlEditFunc from '../../server/desktopWallpaper/control/edit';

export default {
  // info 系统桌面模块
  [NodeIPCServerUrl.DesktopLnk]: DesktopLnkFunc,
  [NodeIPCServerUrl.DesktopControlPanel]: DesktopControlPanelFunc,
  [NodeIPCServerUrl.DesktopFileExplorer]: DesktopFileExplorerFunc,
  [NodeIPCServerUrl.DesktopMyComputer]: DesktopMyComputerFunc,
  [NodeIPCServerUrl.DesktopNetwork]: DesktopNetworkFunc,
  [NodeIPCServerUrl.DesktopRecycleBin]: DesktopRecycleBinFunc,
  [NodeIPCServerUrl.DesktopTrashFile]: DesktopTrashFileFunc,
  [NodeIPCServerUrl.DesktopSetting]: DesktopSettingFunc,
  [NodeIPCServerUrl.DesktopDownloads]: DesktopDownloadsFunc,
  [NodeIPCServerUrl.DesktopOpenFile]: DesktopOpenFileFunc,
  [NodeIPCServerUrl.CommonFilesRootPath]: CommonFilesRootPathFunc,
  [NodeIPCServerUrl.CommonFilesList]: CommonFilesListFunc,
  [NodeIPCServerUrl.CommonFilesOpen]: CommonFilesOpenFunc,
  [NodeIPCServerUrl.CommonFilesDelete]: CommonFilesDeleteFunc,
  [NodeIPCServerUrl.CommonFilesDownload]: CommonFilesDownloadFunc,
  [NodeIPCServerUrl.CommonFilesUpload]: CommonFilesUploadFunc,
  [NodeIPCServerUrl.CommonFilesDrop]: CommonFilesDropFunc,
  [NodeIPCServerUrl.CommonFilesPasteClipboard]: CommonFilesPasteClipboardFunc,
  // info 乐享壁纸模块
  [NodeIPCServerUrl.WallpaperQuery]: WallpaperQueryFunc,
  [NodeIPCServerUrl.WallpaperStartup]: WallpaperStartupFunc,
  [NodeIPCServerUrl.VideoScreenshot]: VideoScreenshotFunc,
  [NodeIPCServerUrl.VideoBatchScreenshot]: VideoBatchScreenshotFunc,

  // info 乐享壁纸模块 - 列表增删改查
  [NodeIPCServerUrl.DesktopWallpaperAdd]: DesktopWallpaperAddFunc,
  [NodeIPCServerUrl.DesktopWallpaperBatchAdd]: DesktopWallpaperBatchCreateFunc,
  [NodeIPCServerUrl.DesktopWallpaperDel]: DesktopWallpaperDelFunc,
  [NodeIPCServerUrl.DesktopWallpaperEdit]: DesktopWallpaperEditFunc,
  [NodeIPCServerUrl.DesktopWallpaperQuery]: DesktopWallpaperQueryFunc,
  [NodeIPCServerUrl.DesktopWallpaperDetail]: DesktopWallpaperDetailFunc,
  // info 乐享壁纸模块 - 配置器
  [NodeIPCServerUrl.DesktopPlayControlQuery]: DesktopPlayControlQueryFunc,
  [NodeIPCServerUrl.DesktopPlayControlEdit]: DesktopPlayControlEditFunc,
};
