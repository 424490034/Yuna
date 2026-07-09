import { NodeIPCServerUrl } from '../../consts/router';
import { queryConfig, updateConfig, queryHistory, createHistory, deleteHistory } from '../../server/wallpaper/recording';

export default {
  [NodeIPCServerUrl.WallpaperRecordingConfigQuery]: queryConfig,
  [NodeIPCServerUrl.WallpaperRecordingConfigUpdate]: updateConfig,
  [NodeIPCServerUrl.WallpaperRecordingHistoryQuery]: queryHistory,
  [NodeIPCServerUrl.WallpaperRecordingHistoryCreate]: createHistory,
  [NodeIPCServerUrl.WallpaperRecordingHistoryDelete]: deleteHistory,
};
