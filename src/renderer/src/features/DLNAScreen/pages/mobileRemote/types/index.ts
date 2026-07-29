import type { ChangeEvent, RefObject } from 'react';
import type {
  DLNADevice,
  DLNARemoteGetPlaybackStatusResponse,
  PlaylistStatusSnapshot,
} from '../../../../../apis/dlna';
import type { DLNARemoteUploadRecordClient } from '../../../../../../../main/utils/nodeServer/server/dlnaRemote/uploadUtils';

/** 手机遥控器上传状态 */
export type UploadState = {
  percent: number;
  fileName?: string;
  uploading: boolean;
};

/** 手机遥控器远程配置 */
export type RemoteConfig = {
  allowSystemOpen: boolean;
};

/** 手机遥控器抽屉类型 */
export type RemoteDrawerType = 'device' | 'upload' | 'records' | 'sharedFolder';

/** 共享文件夹文件项 */
export type SharedFileItem = {
  name: string;
  path: string;
  isDirectory: boolean;
  size: number;
  modifiedTime: number;
  mediaKind: 'image' | 'video' | 'audio' | 'document' | 'other';
  downloadUrl: string;
};

/** 共享文件夹文件列表响应 */
export type SharedFileListResponse = {
  files: SharedFileItem[];
  currentPath: string;
};

/** 共享文件夹信息 */
export type SharedFolderInfo = {
  id: number;
  name: string;
  sharePath: string;
  routePrefix: string;
};

/** 手机遥控器主题模式 */
export type RemoteThemeMode = 'light' | 'dark';

/** 手机遥控器局部主题颜色 */
export type RemoteThemePalette = {
  page: string;
  surface: string;
  surfaceMuted: string;
  text: string;
  secondary: string;
  border: string;
  primary: string;
  primarySoft: string;
  remoteBody: string;
  shadow: string;
};

/** 手机遥控器会话快照 */
export type RemoteSessionSnapshot = {
  accessToken: string;
  expiresAt: number;
  renewCount: number;
  canRenew: boolean;
};

/** 手机遥控器连接态 */
export type RemoteConnectionState = {
  connectionCode: string;
  connecting: boolean;
};

/** 手机遥控器初始会话 */
export type InitialRemoteSession = {
  accessToken: string;
  selectedDeviceLocation?: string;
};

/** 手机遥控器数据状态 */
export type RemoteDataState = {
  selectedDeviceLocation?: string;
  selectedDevice?: DLNADevice;
  deviceList: DLNADevice[];
  records: DLNARemoteUploadRecordClient[];
  playbackStatus?: DLNARemoteGetPlaybackStatusResponse['transportInfo'];
  playlistStatus?: PlaylistStatusSnapshot;
  volume?: number;
  uploadState: UploadState;
  activeDrawer?: RemoteDrawerType;
  fileInputRef: RefObject<HTMLInputElement | null>;
  deviceLoading: boolean;
  queryUploadsLoading: boolean;
  remoteConfig?: RemoteConfig;
  sharedFolders: SharedFolderInfo[];
  sharedFiles: SharedFileItem[];
  sharedCurrentPath: string;
  activeSharedFolderId?: number;
  sharedFolderLoading: boolean;
};

/** 手机遥控器数据操作 */
export type RemoteDataActions = {
  setSelectedDeviceLocation: (deviceLocation?: string) => void;
  setActiveDrawer: (drawerType?: RemoteDrawerType) => void;
  setUploadState: (state: UploadState) => void;
  setVolume: (volume: number) => void;
  setRemoteConfig: (config: Partial<RemoteConfig>) => void;
  refreshDevices: (
    token: string,
    preferredDeviceLocation?: string,
  ) => Promise<string | undefined>;
  refreshUploads: (token: string) => Promise<void>;
  refreshPlayback: (token: string, deviceLocation?: string) => Promise<void>;
  refreshRemoteConfig: (token: string) => Promise<void>;
  clearRemoteData: () => void;
  setSharedFolders: (folders: SharedFolderInfo[]) => void;
  setSharedFiles: (files: SharedFileItem[]) => void;
  setSharedCurrentPath: (path: string) => void;
  setActiveSharedFolderId: (id?: number) => void;
  setSharedFolderLoading: (loading: boolean) => void;
};

/** 手机遥控器控制操作参数 */
export type RemoteActionsParams = Pick<
  RemoteDataActions,
  | 'setSelectedDeviceLocation'
  | 'setActiveDrawer'
  | 'setUploadState'
  | 'setVolume'
  | 'refreshDevices'
  | 'refreshUploads'
  | 'refreshPlayback'
  | 'refreshRemoteConfig'
  | 'setSharedFolders'
  | 'setSharedFiles'
  | 'setSharedCurrentPath'
  | 'setActiveSharedFolderId'
  | 'setSharedFolderLoading'
> & {
  ensureSessionFresh: () => Promise<string | undefined>;
  handleSessionInvalid: (prompt?: string) => void;
  selectedDeviceLocation?: string;
  fileInputRef: RefObject<HTMLInputElement | null>;
  sharedFolders: SharedFolderInfo[];
  sharedFiles: SharedFileItem[];
  sharedCurrentPath: string;
  activeSharedFolderId?: number;
  sharedFolderLoading: boolean;
};

/** 手机遥控器控制操作 */
export type RemoteControlActions = {
  controlLoading: boolean;
  deleteUploadLoading: boolean;
  castUploadLoading: boolean;
  openFileLoading: boolean;
  castSharedFileLoading: boolean;
  handleOpenDrawer: (drawerType: RemoteDrawerType) => Promise<void>;
  handleCloseDrawer: () => void;
  handleSelectDevice: (deviceLocation: string) => Promise<void>;
  handleSelectFile: () => Promise<void>;
  handleUploadFile: (event: ChangeEvent<HTMLInputElement>) => Promise<void>;
  handleCastRecord: (record: DLNARemoteUploadRecordClient) => Promise<void>;
  handleDeleteRecord: (record: DLNARemoteUploadRecordClient) => Promise<void>;
  handleOpenFile: (record: DLNARemoteUploadRecordClient) => Promise<void>;
  handleSeekBackward: () => Promise<void>;
  handlePlay: () => Promise<void>;
  handlePause: () => Promise<void>;
  handleSeekForward: () => Promise<void>;
  handleStop: () => Promise<void>;
  handleNext: () => Promise<void>;
  handlePrev: () => Promise<void>;
  handleVolumeChange: (nextVolume: number) => Promise<void>;
  handleOpenSharedFolder: () => Promise<void>;
  handleCastSharedFile: (file: SharedFileItem) => Promise<void>;
  handleOpenSharedFilePreview: (file: SharedFileItem) => void;
  handleDownloadSharedFile: (file: SharedFileItem) => void;
  handleOpenSharedFile: (file: SharedFileItem) => Promise<void>;
  handleCastSharedFolderPlaylist: (folder: SharedFileItem) => Promise<void>;
  handleEnterSharedSubPath: (subPath: string) => Promise<void>;
  handleSwitchSharedFolder: (folderId: number) => Promise<void>;
  handleSharedBreadcrumbClick: (index: number) => Promise<void>;
  handleSearchSharedFiles: (keyword: string) => Promise<void>;
};
