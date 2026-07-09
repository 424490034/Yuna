import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Terminal } from '@xterm/xterm';
import { SearchAddon } from '@xterm/addon-search';
import type { ISearchOptions } from '@xterm/addon-search';
import { WhiteColor } from '../../../styles/Color';

export type SearchToggleOptions = {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
};

export function useTerminalSearch({ enableSearch }: { enableSearch: boolean }) {
  const [visible, setVisible] = useState<boolean>(false);
  const [options, setOptions] = useState<SearchToggleOptions>({
    caseSensitive: false,
    wholeWord: false,
    regex: false,
  });
  const [resultIndex, setResultIndex] = useState<number>(-1);
  const [resultCount, setResultCount] = useState<number>(-1);

  const searchAddonRef = useRef<SearchAddon | null>(null);

  const decorations = useMemo(
    () => ({
      // xterm requires concrete CSS colors (hex/rgba), CSS variables are unsupported.
      // Use DarkColor hex values to avoid css.toColor errors.
      matchBackground: WhiteColor.Primary,
      activeMatchBackground: WhiteColor.Primary,
      matchOverviewRuler: WhiteColor.Primary,
      activeMatchColorOverviewRuler: WhiteColor.Primary,
    }),
    [],
  );

  const searchOptionsMemo: ISearchOptions = useMemo(
    () => ({
      caseSensitive: options.caseSensitive,
      wholeWord: options.wholeWord,
      regex: options.regex,
      incremental: true,
      decorations,
    }),
    [options.caseSensitive, options.wholeWord, options.regex, decorations],
  );

  const attachToTerminal = useCallback((term: Terminal) => {
    const addon = new SearchAddon();
    searchAddonRef.current = addon;
    term.loadAddon(addon);
    addon.onDidChangeResults((e) => {
      setResultIndex(e.resultIndex);
      setResultCount(e.resultCount);
    });
  }, []);

  const open = useCallback(() => setVisible(true), []);
  const close = useCallback(() => setVisible(false), []);

  useEffect(() => {
    if (!enableSearch) return;
    const handler = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.key.toLowerCase() === 'f') {
        event.preventDefault();
        open();
      }
      if (event.key === 'Escape') {
        close();
      }
    };
    window.addEventListener('keydown', handler, { capture: true });
    return () => {
      window.removeEventListener('keydown', handler, {
        capture: true,
      } as unknown as boolean);
    };
  }, [enableSearch, open, close]);

  const findNext = useCallback(
    (query: string) => {
      if (!searchAddonRef.current) return;
      searchAddonRef.current.findNext(query, searchOptionsMemo);
    },
    [searchOptionsMemo],
  );

  const findPrev = useCallback(
    (query: string) => {
      if (!searchAddonRef.current) return;
      searchAddonRef.current.findPrevious(query, searchOptionsMemo);
    },
    [searchOptionsMemo],
  );

  const toggleCase = useCallback(() => {
    setOptions((prev) => ({ ...prev, caseSensitive: !prev.caseSensitive }));
  }, []);

  const toggleWhole = useCallback(() => {
    setOptions((prev) => ({ ...prev, wholeWord: !prev.wholeWord }));
  }, []);

  const toggleRegex = useCallback(() => {
    setOptions((prev) => ({ ...prev, regex: !prev.regex }));
  }, []);

  // 构建即时搜索配置，避免依赖异步状态
  const buildSearchOptions = useCallback(
    (next: SearchToggleOptions): ISearchOptions => ({
      caseSensitive: next.caseSensitive,
      wholeWord: next.wholeWord,
      regex: next.regex,
      incremental: true,
      decorations,
    }),
    [decorations],
  );

  const toggleCaseAndSearch = useCallback(
    (query: string) => {
      setOptions((prev) => {
        const next = { ...prev, caseSensitive: !prev.caseSensitive };
        if (query && searchAddonRef.current) {
          searchAddonRef.current.findNext(query, buildSearchOptions(next));
        }
        return next;
      });
    },
    [buildSearchOptions],
  );

  const toggleWholeAndSearch = useCallback(
    (query: string) => {
      setOptions((prev) => {
        const next = { ...prev, wholeWord: !prev.wholeWord };
        if (query && searchAddonRef.current) {
          searchAddonRef.current.findNext(query, buildSearchOptions(next));
        }
        return next;
      });
    },
    [buildSearchOptions],
  );

  const toggleRegexAndSearch = useCallback(
    (query: string) => {
      setOptions((prev) => {
        const next = { ...prev, regex: !prev.regex };
        if (query && searchAddonRef.current) {
          searchAddonRef.current.findNext(query, buildSearchOptions(next));
        }
        return next;
      });
    },
    [buildSearchOptions],
  );

  return {
    visible,
    open,
    close,
    options,
    toggleCase,
    toggleCaseAndSearch,
    toggleWhole,
    toggleWholeAndSearch,
    toggleRegex,
    toggleRegexAndSearch,
    resultIndex,
    resultCount,
    attachToTerminal,
    findNext,
    findPrev,
  };
}
