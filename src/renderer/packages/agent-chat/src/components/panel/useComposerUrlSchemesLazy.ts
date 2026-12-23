/**
 * Composer internal-URL scheme 懒加载
 *
 * 口径：
 * - 首次需要 URL 补全时才拉取 scheme 列表，未触发前不发请求；
 * - 拉取失败静默：URL 补全不可用，其余菜单不受影响；
 * - 生命周期内只成功拉取一次。
 */
import { useCallback, useRef, useState } from 'react';
import { useUrlCompletionSchemes } from '../../apis/urlCompletion';

/** 输出 */
export interface UseComposerUrlSchemesLazyResult {
  /** 当前已知 scheme 列表 */
  schemes: string[];
  /** 首次调用发起拉取（已拉取过则直接返回） */
  ensureSchemes: () => void;
}

/** 懒加载 internal-URL scheme 列表 */
export function useComposerUrlSchemesLazy(): UseComposerUrlSchemesLazyResult {
  const [schemes, setSchemes] = useState<string[]>([]);
  const [, fetchSchemes] = useUrlCompletionSchemes();
  // info 回调经 ref 读取最新值，保证懒加载函数引用稳定
  const fetchSchemesRef = useRef(fetchSchemes);
  fetchSchemesRef.current = fetchSchemes;
  const requestedRef = useRef(false);

  /** 首次需要 URL 补全时拉取 scheme 列表 */
  const ensureSchemes = useCallback(() => {
    if (requestedRef.current) {
      return;
    }
    requestedRef.current = true;
    void (async () => {
      try {
        const resp = await fetchSchemesRef.current();
        setSchemes(resp?.data?.schemes ?? []);
      } catch {
        // info 拉取失败：URL 补全不启用
      }
    })();
  }, []);

  return { schemes, ensureSchemes };
}
