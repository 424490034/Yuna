/**
 * DLNA 播放列表核心模块
 * - 在主进程维护每个设备的播放队列、当前索引与播放模式
 * - 提供投放播放列表、上一曲/下一曲、自动轮播等核心逻辑
 * - 由 `src/main/utils/nodeServer/server/dlna/*` 的路由处理器进行薄封装调用
 *
 * 主要导出：
 * - 类型：`PlaylistItem`, `PlaylistMode`, `PlaylistState`
 * - 状态：`getPlaylistState`, `clearPlaylist`, `setPlaylist`
 * - 播放：`playIndex`, `castPlaylist`, `nextTrack`, `prevTrack`
 * - 轮播：`startAutoAdvance`, `stopAutoAdvance`
 *
 * 用法示例：
 *   await castPlaylist({ deviceLocation, items, mode: 'normal' });
 *   await nextTrack(deviceLocation);
 */
import { castMediaToDLNA, getDLNAPlaybackStatus, dlnaManager, getDLNADevices } from './index';

export type PlaylistMode = 'normal' | 'repeat_one' | 'repeat_all' | 'shuffle';

export interface PlaylistItem {
  mediaUrl: string;
  mediaTitle?: string;
}

export interface PlaylistState {
  deviceLocation: string;
  items: PlaylistItem[];
  currentIndex: number;
  mode: PlaylistMode;
  autoAdvance: boolean;
  pollIntervalMs: number;
  timer: NodeJS.Timeout | null;
  supportsVolume: boolean;
  supportsPlaylist: boolean;
}

const store = new Map<string, PlaylistState>();

function parseTimeToSeconds(t?: string): number | null {
  if (!t || typeof t !== 'string') return null;
  const m = t.match(/^(\d{1,2}):(\d{2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  const s = Number(m[3]);
  if (Number.isNaN(h) || Number.isNaN(mi) || Number.isNaN(s)) return null;
  return h * 3600 + mi * 60 + s;
}

function getNextIndex(state: PlaylistState): number | null {
  const { mode, currentIndex, items } = state;
  const len = items.length;
  if (len === 0) return null;
  switch (mode) {
    case 'repeat_one':
      return currentIndex;
    case 'shuffle': {
      if (len === 1) return 0;
      let idx = currentIndex;
      while (idx === currentIndex) {
        idx = Math.floor(Math.random() * len);
      }
      return idx;
    }
    case 'repeat_all':
      return (currentIndex + 1) % len;
    case 'normal':
    default:
      return currentIndex + 1 < len ? currentIndex + 1 : null;
  }
}

function getPrevIndex(state: PlaylistState): number | null {
  const { mode, currentIndex, items } = state;
  const len = items.length;
  if (len === 0) return null;
  switch (mode) {
    case 'repeat_one':
      return currentIndex;
    case 'shuffle': {
      if (len === 1) return 0;
      let idx = currentIndex;
      while (idx === currentIndex) {
        idx = Math.floor(Math.random() * len);
      }
      return idx;
    }
    case 'repeat_all':
      return (currentIndex - 1 + len) % len;
    case 'normal':
    default:
      return currentIndex - 1 >= 0 ? currentIndex - 1 : null;
  }
}

export function getPlaylistState(deviceLocation: string): PlaylistState | null {
  return store.get(deviceLocation) ?? null;
}

/** 可序列化的播放列表状态，排除 timer 等内部字段 */
export interface PlaylistStatusSnapshot {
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
}

/** 获取设备播放列表的安全快照，用于接口返回 */
export function getPlaylistSnapshot(deviceLocation: string): PlaylistStatusSnapshot {
  const s = store.get(deviceLocation);
  if (!s) {
    return {
      hasPlaylist: false,
      deviceLocation,
      currentIndex: 0,
      total: 0,
      mode: 'normal',
      autoAdvance: false,
      supportsPlaylist: false,
      supportsVolume: false,
      items: [],
    };
  }
  const currentItem = s.items[s.currentIndex] ?? undefined;
  return {
    hasPlaylist: true,
    deviceLocation: s.deviceLocation,
    currentIndex: s.currentIndex,
    total: s.items.length,
    mode: s.mode,
    autoAdvance: s.autoAdvance,
    supportsPlaylist: s.supportsPlaylist,
    supportsVolume: s.supportsVolume,
    currentItem,
    items: s.items,
  };
}

export function clearPlaylist(deviceLocation: string): void {
  const s = store.get(deviceLocation);
  if (s?.timer) {
    clearInterval(s.timer);
    s.timer = null;
  }
  store.delete(deviceLocation);
}

export async function playIndex(state: PlaylistState, index: number): Promise<void> {
  if (index < 0 || index >= state.items.length) return;
  state.currentIndex = index;
  const item = state.items[index];
  await castMediaToDLNA({
    deviceLocation: state.deviceLocation,
    mediaUrl: item.mediaUrl,
    mediaTitle: item.mediaTitle ?? `Track ${index + 1}`,
  });
}

export function setPlaylist(params: {
  deviceLocation: string;
  items: PlaylistItem[];
  mode?: PlaylistMode;
  autoAdvance?: boolean;
  pollIntervalMs?: number;
}): PlaylistState {
  const { deviceLocation, items, mode = 'normal', autoAdvance = true, pollIntervalMs } = params;
  const devices = getDLNADevices();
  const dev = devices.find((d) => d.location === deviceLocation);
  const supportsVolume = dev?.supportsVolume ?? Boolean(dev?.renderingControlURL);
  const supportsPlaylist = Boolean(dev?.supportsPlaylist);
  const state: PlaylistState = {
    deviceLocation,
    items,
    currentIndex: 0,
    mode,
    autoAdvance,
    pollIntervalMs: typeof pollIntervalMs === 'number' && pollIntervalMs > 0 ? pollIntervalMs : 1000,
    timer: null,
    supportsVolume,
    supportsPlaylist,
  };
  store.set(deviceLocation, state);

  // 运行时能力回退检测：在播放列表设定后异步检测一次
  void (async () => {
    try {
      const ok = await dlnaManager.ensurePlaylistCapability(deviceLocation);
      if (ok) {
        const s = store.get(deviceLocation);
        if (s && !s.supportsPlaylist) {
          s.supportsPlaylist = true;
        }
      }
    } catch { /* noop */ }
  })();

  return state;
}

export async function nextTrack(deviceLocation: string): Promise<{ index: number; item: PlaylistItem } | null> {
  const s = store.get(deviceLocation);
  if (!s) return null;
  const nextIdx = getNextIndex(s);
  if (nextIdx === null) return null;
  await playIndex(s, nextIdx);
  const item = s.items[s.currentIndex];
  return { index: s.currentIndex, item };
}

export async function prevTrack(deviceLocation: string): Promise<{ index: number; item: PlaylistItem } | null> {
  const s = store.get(deviceLocation);
  if (!s) return null;
  const prevIdx = getPrevIndex(s);
  if (prevIdx === null) return null;
  await playIndex(s, prevIdx);
  const item = s.items[s.currentIndex];
  return { index: s.currentIndex, item };
}

export function startAutoAdvance(deviceLocation: string): void {
  const s = store.get(deviceLocation);
  if (!s) return;
  if (!s.autoAdvance) return;
  if (s.timer) {
    clearInterval(s.timer);
    s.timer = null;
  }
  s.timer = setInterval(async () => {
    try {
      const status = await getDLNAPlaybackStatus(deviceLocation);
      const state = status?.transportInfo?.CurrentTransportState;
      const rel = parseTimeToSeconds(status?.positionInfo?.RelTime);
      const dur = parseTimeToSeconds(status?.positionInfo?.TrackDuration);
      const nearEnd = rel !== null && dur !== null && dur > 0 && rel >= dur - 1;
      if (state === 'STOPPED' || nearEnd) {
        void nextTrack(deviceLocation);
      }
    } catch {
      // ignore single polling errors
    }
  }, s.pollIntervalMs);
}

export function stopAutoAdvance(deviceLocation: string): void {
  const s = store.get(deviceLocation);
  if (!s) return;
  if (s.timer) {
    clearInterval(s.timer);
    s.timer = null;
  }
}

export async function castPlaylist(params: {
  deviceLocation: string;
  items: PlaylistItem[];
  mode?: PlaylistMode;
  autoAdvance?: boolean;
  pollIntervalMs?: number;
}): Promise<{ currentIndex: number; total: number; mode: PlaylistMode }> {
  const { deviceLocation, items, mode = 'normal', autoAdvance = true, pollIntervalMs } = params;
  const state = setPlaylist({ deviceLocation, items, mode, autoAdvance, pollIntervalMs });
  const startIndex = mode === 'shuffle' ? Math.floor(Math.random() * items.length) : 0;
  await playIndex(state, startIndex);
  if (autoAdvance) startAutoAdvance(deviceLocation);
  return { currentIndex: state.currentIndex, total: state.items.length, mode: state.mode };
}