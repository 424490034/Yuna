/**
 * 媒体预览读取授权：按 tab 归属根请求一次性 token，返回可直接交给 img/video/audio 的 URL。
 * 外部文件（rootKey=ext）的 rel 即绝对路径，由主进程二次校验后签发。
 */

import { useEffect, useState } from 'react';
import { useAppShellChromeCore } from '../components/shell/appShellContexts';
import { MAIN_ROOT_KEY } from '../utils/workspaceFolders';
import { buildMediaPreviewUrl } from '../utils/mediaPreviewUrl';

/** token 请求结果 */
export type MediaPreviewTokenState = {
  /** 是否正在请求 token */
  loading: boolean;
  /** 可播放地址（失败/加载中为 null） */
  src: string | null;
  /** 主进程回传的 MIME */
  mime: string | null;
  /** 文件字节数 */
  size: number | null;
  /** 失败错误码（成功为 null） */
  error: string | null;
};

/** 初始状态 */
const INITIAL_STATE: MediaPreviewTokenState = {
  loading: true,
  src: null,
  mime: null,
  size: null,
  error: null,
};

/**
 * 请求媒体 token。
 * @param rel 工作区相对路径或外部绝对路径
 * @param rootKey 归属根键（缺省主项目）
 * @param reloadVersion 外部变更/手动刷新时递增，重新签发并绕过缓存
 */
export function useMediaPreviewToken(
  rel: string,
  rootKey: string | undefined,
  reloadVersion: number
): MediaPreviewTokenState {
  const { shell } = useAppShellChromeCore();
  const [state, setState] = useState<MediaPreviewTokenState>(INITIAL_STATE);

  useEffect(() => {
    let cancelled = false;
    setState(INITIAL_STATE);
    if (!shell || !rel.trim()) {
      setState({ ...INITIAL_STATE, loading: false, error: 'no-source' });
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        const result = (await shell.invoke('workspace:mediaToken', {
          rel,
          rootKey: rootKey ?? MAIN_ROOT_KEY,
        })) as {
          ok?: boolean;
          token?: string;
          mime?: string;
          size?: number;
          error?: string;
        };
        if (cancelled) {
          return;
        }
        if (!result?.ok || typeof result.token !== 'string') {
          setState({ ...INITIAL_STATE, loading: false, error: result?.error ?? 'token-failed' });
          return;
        }
        setState({
          loading: false,
          src: buildMediaPreviewUrl(result.token, reloadVersion),
          mime: typeof result.mime === 'string' ? result.mime : null,
          size: typeof result.size === 'number' ? result.size : null,
          error: null,
        });
      } catch (error) {
        if (cancelled) {
          return;
        }
        setState({
          ...INITIAL_STATE,
          loading: false,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [shell, rel, rootKey, reloadVersion]);

  return state;
}
