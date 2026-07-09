/**
 * DLNA 播放列表投放处理器
 * - 校验请求体并调用核心 `castPlaylist`
 * - 返回当前索引、总数与模式，用于前端同步状态
 * 路由：`NodeIPCServerUrl.DLNACastPlaylist`（POST）
 * 请求：`DLNACastPlaylistRequest`
 * 响应：`DLNACastPlaylistResponse`
 */
import path from 'path';
import { LogicFuncProps } from '../../router';
import type { PlaylistMode } from '../../../dlna/playlist';
import { castPlaylist as castPlaylistCore } from '../../../dlna/playlist';
import { dynamicCreateDownloadRouter, closeStaticResource } from '../../utils/staticResourceHost';
import { store } from '../../store/basicsModel';
import { StoreStorageKey } from '../../../../consts';
import { dlnaManager } from '../../../dlna';

type RequestPlaylistItem = { mediaUrl?: string; mediaTitle?: string; mediaPath?: string };

export type DLNACastPlaylistRequest = {
  deviceLocation: string;
  items: RequestPlaylistItem[];
  mode?: PlaylistMode;
  autoAdvance?: boolean;
  pollIntervalMs?: number;
};

export type DLNACastPlaylistResponse = {
  success: boolean;
  message: string;
  currentIndex: number;
  total: number;
  mode: PlaylistMode;
};

type DLNACastPlaylistProps = LogicFuncProps<
  DLNACastPlaylistRequest,
  DLNACastPlaylistResponse
>;

export default async function ({
  requestBody: { body },
}: DLNACastPlaylistProps): Promise<DLNACastPlaylistResponse> {
  const {
    deviceLocation,
    items,
    mode = 'normal',
    autoAdvance = true,
    pollIntervalMs,
  } = body;

  if (!deviceLocation) {
    throw new Error('deviceLocation 不能为空');
  }
  if (!items || !Array.isArray(items) || items.length === 0) {
    throw new Error('播放列表 items 不能为空');
  }

  const result = await castPlaylistCore({
    deviceLocation,
    items: await ensureUrls(items),
    mode,
    autoAdvance,
    pollIntervalMs,
  });

  return {
    success: true,
    message: '播放列表已开始播放',
    currentIndex: result.currentIndex,
    total: result.total,
    mode: result.mode,
  };
}

async function ensureUrls(items: RequestPlaylistItem[]): Promise<{ mediaUrl: string; mediaTitle?: string }[]> {
  const serverIP = dlnaManager.getServerIP();
  const portUnknown = store.get(StoreStorageKey.LocalServePort) as unknown;
  const port =
    typeof portUnknown === 'number' && portUnknown > 0
      ? portUnknown
      : (process.env.NODE_ENV ?? 'production').toLowerCase() === 'development'
        ? 13114
        : 14520;

  return items.map((it) => {
    if (it.mediaUrl) return { mediaUrl: it.mediaUrl, mediaTitle: it.mediaTitle };
    if (it.mediaPath) {
      const fileName = path.basename(it.mediaPath);
      const prefix = `dlna-media-path-${Math.abs(hashString(it.mediaPath))}`;
      try {
        closeStaticResource(prefix);
      } catch { /* noop */ }
      dynamicCreateDownloadRouter({
        absolutePath: it.mediaPath,
        routePrefix: prefix,
        isMessage: false,
        openFolder: false,
      });
      const mediaUrl = `http://${serverIP}:${port}/${prefix}/${encodeURIComponent(fileName)}`;
      return { mediaUrl, mediaTitle: it.mediaTitle };
    }
    return { mediaUrl: '', mediaTitle: it.mediaTitle };
  });
}

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return h;
}
