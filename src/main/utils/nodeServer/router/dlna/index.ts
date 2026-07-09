import { NodeIPCServerUrl } from '../../consts/router';
import {
  dlnaDiscoverDevices,
  dlnaCastMedia,
  dlnaControlPlayback,
  dlnaGetPlaybackStatus,
  dlnaGetDevices,
  dlnaGetDeviceStatus,
  dlnaGetServerIP,
  dlnaSetVolume,
  dlnaGetVolume,
  dlnaAdjustVolume,
  dlnaCastPlaylist,
  dlnaPlaylistNext,
  dlnaPlaylistPrev,
  dlnaResolveMediaUrls,
  dlnaGetPlaylistStatus,
  dlnaUploadConfigQuery,
  dlnaUploadConfigEdit,
} from '../../server/dlna';
import {
  dlnaRemoteCreateSession,
  dlnaRemoteEditConnectionCode,
  dlnaRemoteEditRemoteConfig,
  queryDLNARemoteConfig,
  dlnaRemoteQueryConnectionCode,
  dlnaRemoteRegenerateConnectionCode,
} from '../../server/dlnaRemote';

/**
 * DLNA 媒体投屏服务路由
 */
export const dlnaRouter = {
  // 设备发现
  [NodeIPCServerUrl.DLNADiscoverDevices]: dlnaDiscoverDevices,
  // 媒体投屏
  [NodeIPCServerUrl.DLNACastMedia]: dlnaCastMedia,
  // 播放控制
  [NodeIPCServerUrl.DLNAControlPlayback]: dlnaControlPlayback,
  // 播放状态查询
  [NodeIPCServerUrl.DLNAGetPlaybackStatus]: dlnaGetPlaybackStatus,
  // 获取设备列表
  [NodeIPCServerUrl.DLNAGetDevices]: dlnaGetDevices,
  // 检查设备是否在线
  [NodeIPCServerUrl.DLNADeviceStatus]: dlnaGetDeviceStatus,
  // 获取服务器 IP
  [NodeIPCServerUrl.DLNAGetServerIP]: dlnaGetServerIP,
  // 音量设置/查询/调整
  [NodeIPCServerUrl.DLNASetVolume]: dlnaSetVolume,
  [NodeIPCServerUrl.DLNAGetVolume]: dlnaGetVolume,
  [NodeIPCServerUrl.DLNAAdjustVolume]: dlnaAdjustVolume,
  // 播放列表与队列管理
  [NodeIPCServerUrl.DLNACastPlaylist]: dlnaCastPlaylist,
  [NodeIPCServerUrl.DLNAPlaylistNext]: dlnaPlaylistNext,
  [NodeIPCServerUrl.DLNAPlaylistPrev]: dlnaPlaylistPrev,
  [NodeIPCServerUrl.DLNAResolveMediaUrls]: dlnaResolveMediaUrls,
  // 播放列表状态查询
  [NodeIPCServerUrl.DLNAGetPlaylistStatus]: dlnaGetPlaylistStatus,
  // 上传配置查询
  [NodeIPCServerUrl.DLNAUploadConfigQuery]: dlnaUploadConfigQuery,
  // 上传配置编辑
  [NodeIPCServerUrl.DLNAUploadConfigEdit]: dlnaUploadConfigEdit,
  // 手机遥控器连接码查询
  [NodeIPCServerUrl.DLNARemoteQueryConnectionCode]: dlnaRemoteQueryConnectionCode,
  // 手机遥控器连接码编辑
  [NodeIPCServerUrl.DLNARemoteEditConnectionCode]: dlnaRemoteEditConnectionCode,
  // 手机遥控器连接码重置
  [NodeIPCServerUrl.DLNARemoteRegenerateConnectionCode]: dlnaRemoteRegenerateConnectionCode,
  // 手机遥控器连接会话创建
  [NodeIPCServerUrl.DLNARemoteCreateSession]: dlnaRemoteCreateSession,
  // 手机遥控器编辑远程配置
  [NodeIPCServerUrl.DLNARemoteEditConfig]: dlnaRemoteEditRemoteConfig,
  // 手机遥控器查询远程配置
  [NodeIPCServerUrl.DLNARemoteQueryConfig]: queryDLNARemoteConfig,
};
