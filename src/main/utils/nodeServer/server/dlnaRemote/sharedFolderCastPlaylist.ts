import fs from 'fs';
import path from 'path';
import { LogicFuncProps } from '../../router';
import { getDLNADevices } from '../../../dlna';
import { castPlaylist } from '../../../dlna/playlist';
import type { PlaylistMode } from '../../../dlna/playlist';
import { getMediaKind } from '../commonFiles/utils';
import { requireDLNARemoteAccessToken } from './sessionManager';
import { ShareFolderStore } from '../../store/shareFolder/taskList';
import { TaskStatusKeys } from '../../types/shareFolder/taskStatus';
import { getDLNARemoteServerBaseUrl } from './uploadUtils';
import { buildSharedFileDownloadPath, resolveSafeSharedEntryPath, resolveSafeSharedPath } from './sharedFilePath';

/** 共享文件夹播放列表投屏请求参数 */
export type SharedFolderCastPlaylistRequest = {
  /** 访问令牌 */
  accessToken: string;
  /** 共享文件夹 ID */
  shareFolderId: number;
  /** 相对于共享根目录的文件夹路径 */
  path: string;
  /** 目标 DLNA 设备的 location URL */
  deviceLocation: string;
  /** 播放模式 */
  mode?: PlaylistMode;
};

/** 共享文件夹播放列表投屏响应 */
export type SharedFolderCastPlaylistResponse = {
  /** 是否成功 */
  success: boolean;
  /** 结果消息 */
  message: string;
  /** 当前播放索引 */
  currentIndex: number;
  /** 播放列表总数 */
  total: number;
  /** 播放模式 */
  mode: PlaylistMode;
};

/** 播放列表媒体项 */
type SharedPlaylistItem = {
  mediaUrl: string;
  mediaTitle: string;
  relativePath: string;
};

/** 共享文件夹播放列表投屏逻辑类型 */
type SharedFolderCastPlaylistProps = LogicFuncProps<SharedFolderCastPlaylistRequest, SharedFolderCastPlaylistResponse>;

/** 判断是否为可投屏音视频 */
const isPlayableMedia = (filePath: string) => {
  const mediaKind = getMediaKind(path.extname(filePath));

  return mediaKind === 'video' || mediaKind === 'audio';
};

/** 收集文件夹下所有音视频文件 */
const collectPlayableFiles = (params: {
  shareRootPath: string;
  targetPath: string;
  shareFolderId: number;
  serverBaseUrl: string;
  visitedPaths?: Set<string>;
}): SharedPlaylistItem[] => {
  const { shareRootPath, targetPath, shareFolderId, serverBaseUrl } = params;
  const visitedPathSet = params.visitedPaths ?? new Set<string>();
  if (visitedPathSet.has(targetPath)) {
    return [];
  }

  visitedPathSet.add(targetPath);

  return fs.readdirSync(targetPath, { withFileTypes: true })
  .filter((entry) => !entry.name.startsWith('.'))
  .flatMap((entry) => {
    try {
      const safeEntry = resolveSafeSharedEntryPath(shareRootPath, targetPath, entry.name);

      if (entry.isDirectory()) {
        return collectPlayableFiles({
          shareRootPath,
          targetPath: safeEntry.targetPath,
          shareFolderId,
          serverBaseUrl,
          visitedPaths: visitedPathSet,
        });
      }

      if (!entry.isFile() || !isPlayableMedia(safeEntry.targetPath)) {
        return [];
      }

      return [{
        mediaUrl: `${serverBaseUrl}${buildSharedFileDownloadPath(shareFolderId, safeEntry.relativePath)}`,
        mediaTitle: path.basename(safeEntry.targetPath),
        relativePath: safeEntry.relativePath,
      }];
    } catch (error) {
      if (error instanceof Error && error.message === 'INVALID_PATH') {
        return [];
      }

      throw error;
    }
  })
  .sort((a, b) => a.relativePath.localeCompare(b.relativePath));
};

/** 将共享文件夹下音视频作为播放列表投屏 */
export default async function ({ requestBody: { body } }: SharedFolderCastPlaylistProps): Promise<SharedFolderCastPlaylistResponse> {
  requireDLNARemoteAccessToken(body.accessToken);

  const targetFolder = await ShareFolderStore.detail({ id: body.shareFolderId });
  if (!targetFolder) {
    throw new Error('SHARED_FOLDER_NOT_FOUND');
  }

  if (targetFolder.status !== TaskStatusKeys.Open) {
    throw new Error('SHARED_FOLDER_NOT_RUNNING');
  }

  const targetDevice = getDLNADevices().find((device) => device.location === body.deviceLocation);
  if (!targetDevice?.supportsPlaylist) {
    throw new Error('DEVICE_PLAYLIST_NOT_SUPPORTED');
  }

  const safeFolder = resolveSafeSharedPath(targetFolder.sharePath, body.path);
  const folderStat = fs.statSync(safeFolder.targetPath);
  if (!folderStat.isDirectory()) {
    throw new Error('PATH_NOT_DIRECTORY');
  }

  const items = collectPlayableFiles({
    shareRootPath: safeFolder.shareRootPath,
    targetPath: safeFolder.targetPath,
    shareFolderId: targetFolder.id,
    serverBaseUrl: getDLNARemoteServerBaseUrl(),
  });

  if (items.length === 0) {
    throw new Error('PLAYLIST_MEDIA_EMPTY');
  }

  const result = await castPlaylist({
    deviceLocation: body.deviceLocation,
    items,
    mode: body.mode ?? 'normal',
    autoAdvance: true,
  });

  return {
    success: true,
    message: '文件夹播放列表已开始播放',
    currentIndex: result.currentIndex,
    total: result.total,
    mode: result.mode,
  };
}
