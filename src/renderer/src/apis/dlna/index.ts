import { getPublicApiBaseURL } from '../../../setupAxios';
import { useRequest } from '../../hooks/useRequest';
import { NodeIPCServerUrl, PublicNodeIPCServerUrl } from '../../consts/request';
import type { SharedFileItem } from '../../features/DLNAScreen/pages/mobileRemote/types';
import type {
  SharedFileCastRequest,
  SharedFileCastResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/sharedFileCast';
import type {
  SharedFolderCastPlaylistRequest,
  SharedFolderCastPlaylistResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/sharedFolderCastPlaylist';
import type {
  SharedFileOpenRequest,
  SharedFileOpenResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/sharedFileOpen';
import type { DLNAUploadConfigQueryResponse } from '../../../../main/utils/nodeServer/server/dlna/config/query';
import type {
  EditDLNARemoteConnectionCodeRequest,
  EditDLNARemoteConnectionCodeResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/editConnectionCode';
import type {
  ExchangeDLNARemoteSessionRequest,
  ExchangeDLNARemoteSessionResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/exchangeSession';
import type {
  QueryDLNARemoteConnectionCodeResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/queryConnectionCode';
import type {
  RegenerateDLNARemoteConnectionCodeResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/regenerateConnectionCode';
import type {
  GetDLNARemoteSessionRequest,
  GetDLNARemoteSessionResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/getSession';
import type {
  GetDLNARemoteConfigRequest,
  GetDLNARemoteConfigResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/getConfig';
import type {
  EditDLNARemoteConfigRequest,
  EditDLNARemoteConfigResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/editRemoteConfig';
import type {
  RenewDLNARemoteSessionRequest,
  RenewDLNARemoteSessionResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/renewSession';
import type {
  QueryDLNARemoteUploadsRequest,
  QueryDLNARemoteUploadsResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/queryUploads';
import type {
  DeleteDLNARemoteUploadRequest,
  DeleteDLNARemoteUploadResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/deleteUpload';
import type {
  CastDLNARemoteUploadRequest,
  CastDLNARemoteUploadResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/castUpload';
import type {
  DLNARemoteControlPlaybackRequest,
  DLNARemoteControlPlaybackResponse,
  DLNARemoteDiscoverDevicesResponse,
  DLNARemoteGetDevicesResponse,
  DLNARemoteGetPlaybackStatusRequest,
  DLNARemoteGetPlaybackStatusResponse,
  DLNARemoteGetPlaylistStatusRequest,
  DLNARemoteGetPlaylistStatusResponse,
  DLNARemoteGetVolumeRequest,
  DLNARemoteGetVolumeResponse,
  DLNARemotePlaylistNextRequest,
  DLNARemotePlaylistNextResponse,
  DLNARemotePlaylistPrevRequest,
  DLNARemotePlaylistPrevResponse,
  DLNARemoteSetVolumeRequest,
  DLNARemoteSetVolumeResponse,
} from '../../../../main/utils/nodeServer/server/dlnaRemote/controlProxy';
import type {
  DLNAUploadConfigEditRequest,
  DLNAUploadConfigEditResponse,
} from '../../../../main/utils/nodeServer/server/dlna/config/edit';

export type {
  DLNAUploadConfigEditRequest,
  DLNAUploadConfigEditResponse,
  DLNAUploadConfigQueryResponse,
  EditDLNARemoteConnectionCodeRequest,
  EditDLNARemoteConnectionCodeResponse,
  ExchangeDLNARemoteSessionRequest,
  ExchangeDLNARemoteSessionResponse,
  QueryDLNARemoteConnectionCodeResponse,
  RegenerateDLNARemoteConnectionCodeResponse,
  GetDLNARemoteSessionRequest,
  GetDLNARemoteSessionResponse,
  GetDLNARemoteConfigRequest,
  GetDLNARemoteConfigResponse,
  EditDLNARemoteConfigRequest,
  EditDLNARemoteConfigResponse,
  SharedFileCastRequest,
  SharedFileCastResponse,
  SharedFolderCastPlaylistRequest,
  SharedFolderCastPlaylistResponse,
  SharedFileOpenRequest,
  SharedFileOpenResponse,
  RenewDLNARemoteSessionRequest,
  RenewDLNARemoteSessionResponse,
  QueryDLNARemoteUploadsRequest,
  QueryDLNARemoteUploadsResponse,
  DeleteDLNARemoteUploadRequest,
  DeleteDLNARemoteUploadResponse,
  CastDLNARemoteUploadRequest,
  CastDLNARemoteUploadResponse,
  DLNARemoteControlPlaybackRequest,
  DLNARemoteControlPlaybackResponse,
  DLNARemoteDiscoverDevicesResponse,
  DLNARemoteGetDevicesResponse,
  DLNARemoteGetPlaybackStatusRequest,
  DLNARemoteGetPlaybackStatusResponse,
  DLNARemoteGetPlaylistStatusRequest,
  DLNARemoteGetPlaylistStatusResponse,
  DLNARemoteGetVolumeRequest,
  DLNARemoteGetVolumeResponse,
  DLNARemotePlaylistNextRequest,
  DLNARemotePlaylistNextResponse,
  DLNARemotePlaylistPrevRequest,
  DLNARemotePlaylistPrevResponse,
  DLNARemoteSetVolumeRequest,
  DLNARemoteSetVolumeResponse,
};

/** 设备图标信息 */
export type DeviceIcon = {
  url: string;
  mimetype: string;
  width: string;
  height: string;
};

/** DLNA 设备信息 */
export type DLNADevice = {
  name: string;
  location: string;
  ip: string;
  port: number;
  controlURL: string;
  eventSubURL: string;
  renderingControlURL?: string;
  supportsVolume?: boolean;
  supportsPlaylist?: boolean;
  /** 设备型号名称 */
  modelName?: string;
  /** 设备制造商 */
  manufacturer?: string;
  /** 设备型号描述 */
  modelDescription?: string;
  /** 设备图标列表 */
  icons?: DeviceIcon[];
};

export type CastMediaPayload = {
  deviceLocation: string;
  mediaUrl: string;
  mediaTitle?: string;
};

export type DLNADeviceStatusPayload = {
  deviceLocation: string;
};

export type DLNADeviceStatusResponse = {
  online: boolean;
  deviceLocation: string;
  matchedDevice?: DLNADevice;
  message: string;
};

export type ControlPlaybackPayload = {
  deviceLocation: string;
  action: 'play' | 'pause' | 'stop' | 'seek_forward' | 'seek_backward';
};

export type PlaylistItem = { mediaUrl: string; mediaTitle?: string };

/** 播放列表模式 */
export type PlaylistMode = 'normal' | 'repeat_one' | 'repeat_all' | 'shuffle';

/** 播放列表状态快照 */
export type PlaylistStatusSnapshot = {
  hasPlaylist: boolean;
  deviceLocation: string;
  currentIndex: number;
  total: number;
  mode: PlaylistMode;
  autoAdvance: boolean;
  supportsPlaylist: boolean;
  supportsVolume: boolean;
  currentItem?: PlaylistItem;
  items: PlaylistItem[];
};

export type CastPlaylistPayload = {
  deviceLocation: string;
  items: PlaylistItem[];
  mode?: 'normal' | 'repeat_one' | 'repeat_all' | 'shuffle';
  autoAdvance?: boolean;
  pollIntervalMs?: number;
};

/** 拼接公开 API 绝对地址 */
const buildPublicApiUrl = (url: PublicNodeIPCServerUrl) => `${getPublicApiBaseURL()}/public-api${url}`;

export const useDLNADiscoverDevices = () =>
  useRequest<DLNADevice[], void>({ url: NodeIPCServerUrl.DLNADiscoverDevices, method: 'post' }, { manual: true });

export const useDLNAGetDevices = () =>
  useRequest<DLNADevice[], void>({ url: NodeIPCServerUrl.DLNAGetDevices, method: 'post' }, { manual: true });

export const useDLNAGetDeviceStatus = () =>
  useRequest<DLNADeviceStatusResponse, DLNADeviceStatusPayload>({ url: NodeIPCServerUrl.DLNADeviceStatus, method: 'post' }, { manual: true });

export const useDLNAGetServerIP = () =>
  useRequest<string, void>({ url: NodeIPCServerUrl.DLNAGetServerIP, method: 'post' }, { manual: true });

export const useDLNACastMedia = () =>
  useRequest<{ success: boolean; message: string }, CastMediaPayload>({ url: NodeIPCServerUrl.DLNACastMedia, method: 'post' }, { manual: true });

export const useDLNACastPlaylist = () =>
  useRequest<{ success: boolean; message: string; currentIndex: number; total: number; mode: CastPlaylistPayload['mode'] }, CastPlaylistPayload>({ url: NodeIPCServerUrl.DLNACastPlaylist, method: 'post' }, { manual: true });

/** 下一曲响应 */
export type DLNAPlaylistNextResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  item?: { mediaUrl: string; mediaTitle?: string };
};

/** 上一曲响应 */
export type DLNAPlaylistPrevResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  item?: { mediaUrl: string; mediaTitle?: string };
};

export const useDLNAPlaylistNext = () =>
  useRequest<DLNAPlaylistNextResponse, { deviceLocation: string }>({ url: NodeIPCServerUrl.DLNAPlaylistNext, method: 'post' }, { manual: true });

export const useDLNAPlaylistPrev = () =>
  useRequest<DLNAPlaylistPrevResponse, { deviceLocation: string }>({ url: NodeIPCServerUrl.DLNAPlaylistPrev, method: 'post' }, { manual: true });

export const useDLNAGetPlaybackStatus = () =>
  useRequest<{ transportInfo: Record<string, string | undefined>; positionInfo: Record<string, string | undefined> }, { deviceLocation: string }>({ url: NodeIPCServerUrl.DLNAGetPlaybackStatus, method: 'post' }, { manual: true });

export const useDLNAControlPlayback = () =>
  useRequest<{ success: boolean; message: string }, ControlPlaybackPayload>({ url: NodeIPCServerUrl.DLNAControlPlayback, method: 'post' }, { manual: true });

export const useDLNAGetVolume = () =>
  useRequest<number, { deviceLocation: string }>({ url: NodeIPCServerUrl.DLNAGetVolume, method: 'post' }, { manual: true });

export const useDLNASetVolume = () =>
  useRequest<{ success: boolean; message: string }, { deviceLocation: string; volume: number }>({ url: NodeIPCServerUrl.DLNASetVolume, method: 'post' }, { manual: true });

export const useDLNAAdjustVolume = () =>
  useRequest<{ success: boolean; message: string }, { deviceLocation: string; direction: 'up' | 'down'; step?: number }>({ url: NodeIPCServerUrl.DLNAAdjustVolume, method: 'post' }, { manual: true });

export const useDLNAResolveMediaUrls = () =>
  useRequest<{ items: PlaylistItem[] }, { videoIds?: number[]; paths?: string[] }>({ url: NodeIPCServerUrl.DLNAResolveMediaUrls, method: 'post' }, { manual: true });

/** 获取播放列表状态快照 */
export const useDLNAGetPlaylistStatus = () =>
  useRequest<PlaylistStatusSnapshot, { deviceLocation: string }>({ url: NodeIPCServerUrl.DLNAGetPlaylistStatus, method: 'post' }, { manual: true });

/** 查询 DLNA 上传配置 */
export const useDLNAUploadConfigQuery = () =>
  useRequest<DLNAUploadConfigQueryResponse, null>({ url: NodeIPCServerUrl.DLNAUploadConfigQuery, method: 'post' }, { manual: true });

/** 编辑 DLNA 上传配置 */
export const useDLNAUploadConfigEdit = () =>
  useRequest<DLNAUploadConfigEditResponse, DLNAUploadConfigEditRequest>({ url: NodeIPCServerUrl.DLNAUploadConfigEdit, method: 'post' }, { manual: true });

/** 查询 DLNA 手机遥控器连接码 */
export const useDLNARemoteQueryConnectionCode = () =>
  useRequest<QueryDLNARemoteConnectionCodeResponse, void>({ url: NodeIPCServerUrl.DLNARemoteQueryConnectionCode, method: 'post' }, { manual: true });

/** 编辑 DLNA 手机遥控器连接码 */
export const useDLNARemoteEditConnectionCode = () =>
  useRequest<EditDLNARemoteConnectionCodeResponse, EditDLNARemoteConnectionCodeRequest>({ url: NodeIPCServerUrl.DLNARemoteEditConnectionCode, method: 'post' }, { manual: true });

/** 重置 DLNA 手机遥控器连接码 */
export const useDLNARemoteRegenerateConnectionCode = () =>
  useRequest<RegenerateDLNARemoteConnectionCodeResponse, void>({ url: NodeIPCServerUrl.DLNARemoteRegenerateConnectionCode, method: 'post' }, { manual: true });

/** 交换 DLNA 手机遥控器访问令牌 */
export const useDLNARemoteExchangeSession = () =>
  useRequest<ExchangeDLNARemoteSessionResponse, ExchangeDLNARemoteSessionRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteExchangeSession), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器会话 */
export const useDLNARemoteGetSession = () =>
  useRequest<GetDLNARemoteSessionResponse, GetDLNARemoteSessionRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetSession), method: 'post' }, { manual: true, withAuth: false });

/** 续期 DLNA 手机遥控器会话 */
export const useDLNARemoteRenewSession = () =>
  useRequest<RenewDLNARemoteSessionResponse, RenewDLNARemoteSessionRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteRenewSession), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器上传记录 */
export const useDLNARemoteQueryUploads = () =>
  useRequest<QueryDLNARemoteUploadsResponse, QueryDLNARemoteUploadsRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteQueryUploads), method: 'post' }, { manual: true, withAuth: false });

/** 删除 DLNA 手机遥控器上传记录 */
export const useDLNARemoteDeleteUpload = () =>
  useRequest<DeleteDLNARemoteUploadResponse, DeleteDLNARemoteUploadRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteDeleteUpload), method: 'post' }, { manual: true, withAuth: false });

/** 投屏 DLNA 手机遥控器上传记录 */
export const useDLNARemoteCastUpload = () =>
  useRequest<CastDLNARemoteUploadResponse, CastDLNARemoteUploadRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteCastUpload), method: 'post' }, { manual: true, withAuth: false });

/** 发现 DLNA 手机遥控器设备 */
export const useDLNARemoteDiscoverDevices = () =>
  useRequest<DLNARemoteDiscoverDevicesResponse, { accessToken: string }>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteDiscoverDevices), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器设备列表 */
export const useDLNARemoteGetDevices = () =>
  useRequest<DLNARemoteGetDevicesResponse, { accessToken: string }>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetDevices), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器播放状态 */
export const useDLNARemoteGetPlaybackStatus = () =>
  useRequest<DLNARemoteGetPlaybackStatusResponse, DLNARemoteGetPlaybackStatusRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetPlaybackStatus), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器播放列表状态 */
export const useDLNARemoteGetPlaylistStatus = () =>
  useRequest<DLNARemoteGetPlaylistStatusResponse, DLNARemoteGetPlaylistStatusRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetPlaylistStatus), method: 'post' }, { manual: true, withAuth: false });

/** 查询 DLNA 手机遥控器音量 */
export const useDLNARemoteGetVolume = () =>
  useRequest<DLNARemoteGetVolumeResponse, DLNARemoteGetVolumeRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetVolume), method: 'post' }, { manual: true, withAuth: false });

/** 设置 DLNA 手机遥控器音量 */
export const useDLNARemoteSetVolume = () =>
  useRequest<DLNARemoteSetVolumeResponse, DLNARemoteSetVolumeRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteSetVolume), method: 'post' }, { manual: true, withAuth: false });

/** 控制 DLNA 手机遥控器播放 */
export const useDLNARemoteControlPlayback = () =>
  useRequest<DLNARemoteControlPlaybackResponse, DLNARemoteControlPlaybackRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteControlPlayback), method: 'post' }, { manual: true, withAuth: false });

/** DLNA 手机遥控器下一曲 */
export const useDLNARemotePlaylistNext = () =>
  useRequest<DLNARemotePlaylistNextResponse, DLNARemotePlaylistNextRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemotePlaylistNext), method: 'post' }, { manual: true, withAuth: false });

/** DLNA 手机遥控器上一曲 */
export const useDLNARemotePlaylistPrev = () =>
  useRequest<DLNARemotePlaylistPrevResponse, DLNARemotePlaylistPrevRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemotePlaylistPrev), method: 'post' }, { manual: true, withAuth: false });

/** 获取 DLNA 遥控器远程配置 */
export const useDLNARemoteGetConfig = () =>
  useRequest<GetDLNARemoteConfigResponse, GetDLNARemoteConfigRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteGetConfig), method: 'post' }, { manual: true, withAuth: false });

/** 编辑 DLNA 遥控器远程配置（内部接口） */
export const useDLNARemoteEditConfig = () =>
  useRequest<EditDLNARemoteConfigResponse, EditDLNARemoteConfigRequest>({ url: NodeIPCServerUrl.DLNARemoteEditConfig, method: 'post' }, { manual: true });

/** 查询 DLNA 遥控器远程配置（内部接口） */
export const useDLNARemoteQueryConfig = () =>
  useRequest<GetDLNARemoteConfigResponse, void>({ url: NodeIPCServerUrl.DLNARemoteQueryConfig, method: 'post' }, { manual: true });

/** DLNA 遥控器系统打开上传文件 */
export const useDLNARemoteOpenUploadFile = () =>
  useRequest<{ success: boolean; message: string }, { accessToken: string; recordId: string }>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteOpenFile), method: 'post' }, { manual: true, withAuth: false });

/** 获取 DLNA 遥控器共享文件夹文件列表 */
export const useDLNARemoteSharedFileList = () =>
  useRequest<{ files: SharedFileItem[]; currentPath: string }, { accessToken: string; shareFolderId: number; subPath?: string; keyword?: string }>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteSharedFileList), method: 'post' }, { manual: true, withAuth: false });

/** 投屏 DLNA 遥控器共享文件 */
export const useDLNARemoteSharedFileCast = () =>
  useRequest<SharedFileCastResponse, SharedFileCastRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteSharedFileCast), method: 'post' }, { manual: true, withAuth: false });

/** 投屏 DLNA 遥控器共享文件夹播放列表 */
export const useDLNARemoteSharedFolderCastPlaylist = () =>
  useRequest<SharedFolderCastPlaylistResponse, SharedFolderCastPlaylistRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteSharedFolderCastPlaylist), method: 'post' }, { manual: true, withAuth: false });

/** 系统打开 DLNA 遥控器共享文件 */
export const useDLNARemoteSharedFileOpen = () =>
  useRequest<SharedFileOpenResponse, SharedFileOpenRequest>({ url: buildPublicApiUrl(PublicNodeIPCServerUrl.DLNARemoteSharedFileOpen), method: 'post' }, { manual: true, withAuth: false });
