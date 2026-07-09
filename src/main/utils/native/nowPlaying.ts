import { getNative } from '../desktopWindow';

export type NowPlayingInfo = {
  /**
   * 应用 AUMID（AppUserModelId），用于标识来源应用。
   * 可能包含包家族名称（PFN）等信息，例如 "Spotify.exe" 或 UWP 的 "Microsoft.ZuneMusic!App"。
   */
  appName: string;
  /**
   * 当前媒体的标题；若不可用，可能回退为艺术家名称。
   */
  title: string;
  /**
   * 是否处于播放状态（Playing）。
   */
  isPlaying: boolean;
  /**
   * 应用的本地化显示名称（如“Spotify”、“音乐”），在可映射到包家族名称时返回；
   * 对 Win32 应用或无法映射的情况可能为空字符串。
   */
  displayName: string;
  /**
   * 是否允许切到下一曲（由 GSMTC 控制能力决定）。
   */
  canNext: boolean;
  /**
   * 是否允许切到上一曲（由 GSMTC 控制能力决定）。
   */
  canPrevious: boolean;
};

/**
 * 获取当前系统“正在播放”信息。
 * - 优先选择处于 Playing 的会话，其次 Paused，再次为当前会话。
 * - 字段说明：appName(AUMID)、title(标题/艺术家)、isPlaying、displayName(应用显示名)、canNext/canPrevious(能力)。
 * 返回始终为安全对象，字段缺失时回退为空字符串或 false。
 */
export function getNowPlaying(): NowPlayingInfo {
  const web = getNative();
  try {
    const info = web.getNowPlaying?.();
    if (!info || typeof info !== 'object') {
      return { appName: '', title: '', isPlaying: false, displayName: '', canNext: false, canPrevious: false };
    }
    return {
      appName: String(info.appName ?? ''),
      title: String(info.title ?? ''),
      isPlaying: Boolean(info.isPlaying ?? false),
      displayName: String(info.displayName ?? ''),
      canNext: Boolean(info.canNext ?? false),
      canPrevious: Boolean(info.canPrevious ?? false),
    };
  } catch {
    return { appName: '', title: '', isPlaying: false, displayName: '', canNext: false, canPrevious: false };
  }
}

/**
 * 暂停播放。
 * - 优先通过 GSMTC 调用 TryPauseAsync()。
 * - 失败时回退发送媒体键 VK_MEDIA_PLAY_PAUSE。
 * 返回 true 表示调用成功（或已触发），false 表示失败。
 */
export function pausePlayback(): boolean {
  const web = getNative();
  try {
    return Boolean(web.pausePlayback?.());
  } catch {
    return false;
  }
}

/**
 * 恢复播放。
 * - 优先通过 GSMTC 调用 TryPlayAsync()。
 * - 失败时回退发送媒体键 VK_MEDIA_PLAY_PAUSE。
 * 返回 true 表示调用成功（或已触发），false 表示失败。
 */
export function resumePlayback(): boolean {
  const web = getNative();
  try {
    return Boolean(web.resumePlayback?.());
  } catch {
    return false;
  }
}

/**
 * 切换播放/暂停。
 * - 若当前为 Playing，则尝试暂停；否则尝试播放。
 * - 失败时回退发送媒体键 VK_MEDIA_PLAY_PAUSE。
 * 返回 true 表示调用成功（或已触发），false 表示失败。
 */
export function togglePlayback(): boolean {
  const web = getNative();
  try {
    return Boolean(web.togglePlayback?.());
  } catch {
    return false;
  }
}

/**
 * 切换到下一曲。
 * - 优先通过 GSMTC 调用 TrySkipNextAsync()。
 * - 失败时回退发送媒体键 VK_MEDIA_NEXT_TRACK。
 * 返回 true 表示调用成功（或已触发），false 表示失败。
 */
export function nextTrack(): boolean {
  const web = getNative();
  try {
    return Boolean(web.nextTrack?.());
  } catch {
    return false;
  }
}

/**
 * 切换到上一曲。
 * - 优先通过 GSMTC 调用 TrySkipPreviousAsync()。
 * - 失败时回退发送媒体键 VK_MEDIA_PREV_TRACK。
 * 返回 true 表示调用成功（或已触发），false 表示失败。
 */
export function previousTrack(): boolean {
  const web = getNative();
  try {
    return Boolean(web.previousTrack?.());
  } catch {
    return false;
  }
}
