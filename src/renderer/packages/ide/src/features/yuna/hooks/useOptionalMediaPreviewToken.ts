/**
 * 可选宿主媒体预览授权：与 useMediaPreviewToken 行为一致，但无 Shell Provider 时降级为 no-source。
 * 用于用户气泡等可能脱离宿主上下文的展示点，避免缺 Provider 时整块渲染抛错。
 */

import { useEffect, useState } from 'react';
import { useAppShellChromeCoreOptional } from '../../../../../agent-chat/src/components/shell/appShellContexts';
import { MAIN_ROOT_KEY } from '../../../../../agent-chat/src/utils/workspaceFolders';
import { buildMediaPreviewUrl } from '../../../../../agent-chat/src/utils/mediaPreviewUrl';
import type { MediaPreviewTokenState } from '../../../../../agent-chat/src/hooks/useMediaPreviewToken';

/** 初始状态（无 Provider 时即终态 no-source） */
const INITIAL_STATE: MediaPreviewTokenState = {
  loading: true,
  src: null,
  mime: null,
  size: null,
  error: null,
};

/**
 * 请求媒体 token（宿主可缺省）。
 * @param rel 工作区相对路径或外部绝对路径
 * @param rootKey 归属根键（缺省主项目）
 * @param reloadVersion 外部变更/手动刷新时递增，重新签发并绕过缓存
 * @returns 预览状态（无 Provider 时为 no-source 错误）
 */
export function useOptionalMediaPreviewToken(
  rel: string,
  rootKey: string | undefined,
  reloadVersion: number
): MediaPreviewTokenState {
  const core = useAppShellChromeCoreOptional();
  const shell = core?.shell ?? null;
  const [state, setState] = useState<MediaPreviewTokenState>(INITIAL_STATE);

  useEffect(() => {
    let cancelled = false;
    if (!shell || !rel.trim()) {
      setState({ ...INITIAL_STATE, loading: false, error: 'no-source' });
      return () => {
        cancelled = true;
      };
    }
    setState(INITIAL_STATE);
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
