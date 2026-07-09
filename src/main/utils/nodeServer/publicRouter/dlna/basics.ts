import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
// info DLNA 设备发现
import DLNADiscoverDevicesFunc from '../../server/dlna/discoverDevices';
// info DLNA 获取设备列表
import DLNAGetDevicesFunc from '../../server/dlna/getDevices';
// info DLNA 获取服务端IP
import DLNAGetServerIPFunc from '../../server/dlna/getServerIP';
// info DLNA 媒体投屏
import DLNACastMediaFunc from '../../server/dlna/castMedia';
// info DLNA 播放控制
import DLNAControlPlaybackFunc from '../../server/dlna/controlPlayback';
// info DLNA 获取播放状态
import DLNAGetPlaybackStatusFunc from '../../server/dlna/getPlaybackStatus';
// info DLNA 设置音量
import DLNASetVolumeFunc from '../../server/dlna/setVolume';
// info DLNA 获取音量
import DLNAGetVolumeFunc from '../../server/dlna/getVolume';
// info DLNA 调整音量
import DLNAAdjustVolumeFunc from '../../server/dlna/adjustVolume';
// info DLNA 播放列表投屏
import DLNACastPlaylistFunc from '../../server/dlna/castPlaylist';
// info DLNA 下一曲
import DLNAPlaylistNextFunc from '../../server/dlna/playlistNext';
// info DLNA 上一曲
import DLNAPlaylistPrevFunc from '../../server/dlna/playlistPrev';
// info DLNA 解析媒体URL
import DLNAResolveMediaUrlsFunc from '../../server/dlna/resolveMediaUrls';
// info DLNA 获取播放列表状态
import DLNAGetPlaylistStatusFunc from '../../server/dlna/getPlaylistStatus';
// info DLNA 上传配置查询
import dlnaUploadConfigQuery from '../../server/dlna/config/query';
// info DLNA 上传配置编辑
import dlnaUploadConfigEdit from '../../server/dlna/config/edit';

export default {
  // info 发现网络中的 DLNA 设备
  [PublicNodeIPCServerUrl.DLNADiscoverDevices]: DLNADiscoverDevicesFunc,
  // info 获取已发现的 DLNA 设备列表
  [PublicNodeIPCServerUrl.DLNAGetDevices]: DLNAGetDevicesFunc,
  // info 获取服务端所在主机的 IP 地址
  [PublicNodeIPCServerUrl.DLNAGetServerIP]: DLNAGetServerIPFunc,
  // info 媒体投屏到指定 DLNA 设备
  [PublicNodeIPCServerUrl.DLNACastMedia]: DLNACastMediaFunc,
  // info 控制 DLNA 设备播放
  [PublicNodeIPCServerUrl.DLNAControlPlayback]: DLNAControlPlaybackFunc,
  // info 获取 DLNA 设备当前播放状态
  [PublicNodeIPCServerUrl.DLNAGetPlaybackStatus]: DLNAGetPlaybackStatusFunc,
  // info 设置 DLNA 设备音量
  [PublicNodeIPCServerUrl.DLNASetVolume]: DLNASetVolumeFunc,
  // info 获取 DLNA 设备当前音量
  [PublicNodeIPCServerUrl.DLNAGetVolume]: DLNAGetVolumeFunc,
  // info 调整 DLNA 设备音量
  [PublicNodeIPCServerUrl.DLNAAdjustVolume]: DLNAAdjustVolumeFunc,
  // info 播放列表投放
  [PublicNodeIPCServerUrl.DLNACastPlaylist]: DLNACastPlaylistFunc,
  // info 播放列表下一曲
  [PublicNodeIPCServerUrl.DLNAPlaylistNext]: DLNAPlaylistNextFunc,
  // info 播放列表上一曲
  [PublicNodeIPCServerUrl.DLNAPlaylistPrev]: DLNAPlaylistPrevFunc,
  // info 解析媒体URL
  [PublicNodeIPCServerUrl.DLNAResolveMediaUrls]: DLNAResolveMediaUrlsFunc,
  // info 获取播放列表状态
  [PublicNodeIPCServerUrl.DLNAGetPlaylistStatus]: DLNAGetPlaylistStatusFunc,
  // info 上传配置查询
  [PublicNodeIPCServerUrl.DLNAUploadConfigQuery]: dlnaUploadConfigQuery,
  // info 上传配置编辑
  [PublicNodeIPCServerUrl.DLNAUploadConfigEdit]: dlnaUploadConfigEdit,
};
