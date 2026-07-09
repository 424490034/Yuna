import type { DLNADevice, PlaylistStatusSnapshot } from '../../../apis/dlna';
import type { VideoCollectionTypeResponse } from '../../../apis/videoCollection';

export type DLNAScreenMode = 'collection' | 'single' | 'control';

export type DLNAFavoriteDevice = DLNADevice & {
  /** 最后使用时间 */
  lastUsedAt: number;
  /** 使用次数 */
  useCount: number;
};

export type DLNAPlaybackState = {
  transportInfo: Record<string, string | undefined>;
  positionInfo: Record<string, string | undefined>;
};

export type DLNADeviceSession = {
  deviceList: DLNADevice[];
  favoriteDevices: DLNAFavoriteDevice[];
  checkingFavoriteDeviceLocation?: string;
  selectedDeviceLocation?: string;
  selectedDevice?: DLNADevice;
  selectedCollectionId?: number;
  selectedCollection?: VideoCollectionTypeResponse;
  selectedCollectionVideos: VideoCollectionTypeResponse['videos'];
  castMode: DLNAScreenMode;
  playbackStatus?: DLNAPlaybackState;
  /** 播放列表状态快照 */
  playlistStatus?: PlaylistStatusSnapshot;
  volume?: number;
  loading: {
    booting: boolean;
    discover: boolean;
    refresh: boolean;
    collections: boolean;
    cast: boolean;
    control: boolean;
    session: boolean;
    updateCollection: boolean;
  };
};
