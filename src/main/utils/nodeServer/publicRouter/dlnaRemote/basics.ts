import { PublicNodeIPCServerUrl } from '../../consts/publicRouter';
import {
  dlnaRemoteCastUpload,
  dlnaRemoteControlPlayback,
  dlnaRemoteDeleteUpload,
  dlnaRemoteDiscoverDevices,
  dlnaRemoteExchangeSession,
  dlnaRemoteGetConfig,
  dlnaRemoteGetDevices,
  dlnaRemoteGetPlaybackStatus,
  dlnaRemoteGetPlaylistStatus,
  dlnaRemoteGetSession,
  dlnaRemoteGetVolume,
  dlnaRemoteMedia,
  dlnaRemoteOpenUploadFile,
  dlnaRemotePlaylistNext,
  dlnaRemotePlaylistPrev,
  dlnaRemoteQueryUploads,
  dlnaRemoteRenewSession,
  dlnaRemoteSetVolume,
  dlnaRemoteUploadFile,
  dlnaRemoteSharedFileList,
  dlnaRemoteSharedFileCast,
  dlnaRemoteSharedFolderCastPlaylist,
  dlnaRemoteSharedFileDownload,
  dlnaRemoteSharedFileOpen,
} from '../../server/dlnaRemote';

export default {
  // info 通过一次性配对码交换访问令牌
  [PublicNodeIPCServerUrl.DLNARemoteExchangeSession]: dlnaRemoteExchangeSession,
  // info 查询访问令牌对应的遥控器会话状态
  [PublicNodeIPCServerUrl.DLNARemoteGetSession]: dlnaRemoteGetSession,
  // info 续期访问令牌对应的遥控器会话状态
  [PublicNodeIPCServerUrl.DLNARemoteRenewSession]: dlnaRemoteRenewSession,
  // info 上传文件
  [PublicNodeIPCServerUrl.DLNARemoteUploadFile]: dlnaRemoteUploadFile,
  // info 查询上传记录
  [PublicNodeIPCServerUrl.DLNARemoteQueryUploads]: dlnaRemoteQueryUploads,
  // info 删除上传记录
  [PublicNodeIPCServerUrl.DLNARemoteDeleteUpload]: dlnaRemoteDeleteUpload,
  // info 投屏上传记录
  [PublicNodeIPCServerUrl.DLNARemoteCastUpload]: dlnaRemoteCastUpload,
  // info 发现 DLNA 设备
  [PublicNodeIPCServerUrl.DLNARemoteDiscoverDevices]: dlnaRemoteDiscoverDevices,
  // info 获取 DLNA 设备列表
  [PublicNodeIPCServerUrl.DLNARemoteGetDevices]: dlnaRemoteGetDevices,
  // info 控制 DLNA 播放
  [PublicNodeIPCServerUrl.DLNARemoteControlPlayback]: dlnaRemoteControlPlayback,
  // info 获取 DLNA 播放状态
  [PublicNodeIPCServerUrl.DLNARemoteGetPlaybackStatus]: dlnaRemoteGetPlaybackStatus,
  // info 设置 DLNA 音量
  [PublicNodeIPCServerUrl.DLNARemoteSetVolume]: dlnaRemoteSetVolume,
  // info 获取 DLNA 音量
  [PublicNodeIPCServerUrl.DLNARemoteGetVolume]: dlnaRemoteGetVolume,
  // info 播放列表下一曲
  [PublicNodeIPCServerUrl.DLNARemotePlaylistNext]: dlnaRemotePlaylistNext,
  // info 播放列表上一曲
  [PublicNodeIPCServerUrl.DLNARemotePlaylistPrev]: dlnaRemotePlaylistPrev,
  // info 获取播放列表状态
  [PublicNodeIPCServerUrl.DLNARemoteGetPlaylistStatus]: dlnaRemoteGetPlaylistStatus,
  // info 媒体文件访问
  [PublicNodeIPCServerUrl.DLNARemoteMedia]: dlnaRemoteMedia,
  // info 共享文件下载
  [PublicNodeIPCServerUrl.DLNARemoteSharedFileDownload]: dlnaRemoteSharedFileDownload,
  // info 获取远程配置
  [PublicNodeIPCServerUrl.DLNARemoteGetConfig]: dlnaRemoteGetConfig,
  // info 系统打开上传文件
  [PublicNodeIPCServerUrl.DLNARemoteOpenFile]: dlnaRemoteOpenUploadFile,
  // info 共享文件列表
  [PublicNodeIPCServerUrl.DLNARemoteSharedFileList]: dlnaRemoteSharedFileList,
  // info 共享文件投屏
  [PublicNodeIPCServerUrl.DLNARemoteSharedFileCast]: dlnaRemoteSharedFileCast,
  // info 共享文件夹播放列表投屏
  [PublicNodeIPCServerUrl.DLNARemoteSharedFolderCastPlaylist]: dlnaRemoteSharedFolderCastPlaylist,
  // info 共享文件系统打开
  [PublicNodeIPCServerUrl.DLNARemoteSharedFileOpen]: dlnaRemoteSharedFileOpen,
};
