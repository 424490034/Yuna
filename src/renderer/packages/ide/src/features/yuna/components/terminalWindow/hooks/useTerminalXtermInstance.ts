import { useEffect, useRef } from 'react';
import type * as React from 'react';
import type { Terminal as XTerm } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import type { SearchAddon } from '@xterm/addon-search';
import {
  createTerminalInstance,
  type TerminalRenderTheme,
} from '../../../../../../../agent-chat/src/components/terminalShared/terminalXtermFactory';
import { openTerminalLinkInBuiltinBrowser } from '../../terminalShared/openTerminalLink';
import { createTerminalImageAddon } from '../../terminalShared/terminalImageAddon';
import type { TerminalAppSettings } from '../../../../../../../agent-chat/src/components/terminalWindow/terminalSettings';

/** 终端实例装配依赖：容器与运行时引用 + 会话 + 渲染设置 */
export interface TerminalXtermInstanceDeps {
  containerRef: React.RefObject<HTMLDivElement | null>;
  termRef: React.MutableRefObject<XTerm | null>;
  fitRef: React.MutableRefObject<FitAddon | null>;
  searchAddonRef: React.MutableRefObject<SearchAddon | null>;
  sessionId: string;
  shell: NonNullable<Window['yunaShell']>;
  theme: TerminalRenderTheme;
  appSettingsRef: React.MutableRefObject<TerminalAppSettings>;
}

/**
 * 按会话装配 xterm 实例：仅在会话切换/卸载时重建，主题与设置变更走热更新，
 * 保证切换标签或隐藏面板时复用同一实例（滚动缓冲不丢、不重复挂载）。
 */
export function useTerminalXtermInstance(deps: TerminalXtermInstanceDeps): void {
  const {
    containerRef,
    termRef,
    fitRef,
    searchAddonRef,
    sessionId,
    shell,
    theme,
    appSettingsRef,
  } = deps;
  // 主题每次渲染派生新对象，经 ref 读取建立时最新值，避免随渲染反复销毁重建
  const themeRef = useRef(theme);
  themeRef.current = theme;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !shell?.subscribeTerminalSessionData) {
      return;
    }
    // 统一渲染层装配（与 editor 内部终端共用终端渲染工厂）
    const instance = createTerminalInstance({
      container: el,
      settings: appSettingsRef.current,
      theme: themeRef.current,
      openLink: (uri) => {
        void openTerminalLinkInBuiltinBrowser(uri);
      },
    });
    // 图片附件 addon：带存储上限，卸载时清空图片缓存与 canvas
    const imageAddon = createTerminalImageAddon();
    instance.term.loadAddon(imageAddon);
    termRef.current = instance.term;
    fitRef.current = instance.fit;
    searchAddonRef.current = instance.searchAddon;
    return () => {
      searchAddonRef.current = null;
      // 先清空图片存储再统一释放 xterm 与全部 addon
      imageAddon.reset();
      instance.dispose();
      termRef.current = null;
      fitRef.current = null;
    };
  }, [
    appSettingsRef,
    containerRef,
    fitRef,
    searchAddonRef,
    sessionId,
    shell,
    termRef,
  ]);
}
