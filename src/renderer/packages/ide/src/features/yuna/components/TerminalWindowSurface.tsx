import { readLocal, writeLocal, removeLocal } from '../utils/localStore';
import type { CSSProperties, MouseEvent as ReactMouseEvent } from 'react';
import type * as React from 'react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TFunction } from '../i18n';
import { Input, Modal } from 'antd';
import type { InputRef } from 'antd';
import { Terminal as XTerm } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebglAddon } from '@xterm/addon-webgl';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { ProgressAddon } from '@xterm/addon-progress';
import '@xterm/xterm/css/xterm.css';
import {
  IconDotsHorizontal,
  IconFolderOpen,
  IconPin,
  IconPlug,
  IconPlus,
  IconProfilesConnections,
  IconRefresh,
  IconSettings,
  IconTerminal,
} from './common/icons';
import { TerminalAuthPromptModal } from './terminalWindow/TerminalAuthPromptModal';
import { NewTerminalMenu } from './menus/NewTerminalMenu';
import { TerminalProfileSelectorModal } from './terminalWindow/TerminalProfileSelectorModal';
import { rememberTerminalProfileLaunch } from './terminalWindow/terminalProfileSelectorRecents';
import {
  TerminalSettingsPanel,
  type TerminalSettingsPanelOpenProfileRequest,
} from './terminalWindow/TerminalSettingsPanel';
import { TerminalPortsPanel } from './terminalWindow/TerminalPortsPanel';
import { TerminalSftpPanel } from './terminalWindow/TerminalSftpPanel';
import {
  TerminalStartPage,
  type TerminalStartPageProfile,
} from './terminalWindow/TerminalStartPage';
import {
  buildTerminalProfileTarget,
  buildTermSessionCreatePayload,
  getBuiltinTerminalProfiles,
  getTerminalColorSchemeById,
  loadTerminalSettings,
  mergeResolvedTerminalHotkeysMap,
  resolveTerminalProfile,
  saveTerminalSettings,
  sortTerminalProfilesByOrder,
  subscribeTerminalSettings,
  type TerminalAppSettings,
  type TerminalInputBackspaceMode,
  type TerminalProfile,
} from './terminalWindow/terminalSettings';
import { dispatchTerminalHotkey } from './terminalWindow/terminalHotkeyDispatch';
import { installXtermHotkeyRouting } from './terminalWindow/terminalHotkeyXtermInstall';
import { showTerminalCopiedNotice } from './terminalWindow/terminalNoticeToast';
import {
  isTerminalAlternateScreen,
  playAudibleTerminalBell,
  prepareTerminalPasteText,
} from './terminalWindow/terminalRuntime';

type SessionInfo = {
  id: string;
  title: string;
  cwd: string;
  shell: string;
  cols: number;
  rows: number;
  alive: boolean;
  bufferBytes: number;
  createdAt: number;
};

type BufferSlice = {
  id: string;
  content: string;
  seq: number;
  alive: boolean;
  exitCode: number | null;
  bufferBytes: number;
  authPrompt: TerminalSessionAuthPrompt | null;
};

type TerminalSessionAuthPrompt = {
  prompt: string;
  kind: 'password' | 'passphrase';
  seq: number;
};

type ActiveTerminalAuthPrompt = TerminalSessionAuthPrompt & {
  sessionId: string;
  sessionTitle: string;
  profileId: string | null;
  profileName: string;
};

type ShellBridge = NonNullable<Window['yunaShell']>;

type TabViewProps = {
  sessionId: string;
  active: boolean;
  shell: ShellBridge;
  onExit(code: number | null): void;
  theme: XTermThemeColors;
  appSettings: TerminalAppSettings;
  profile: TerminalProfile | null;
  t: TFunction;
  onRequestContextMenu(payload: TerminalContextMenuState): void;
  onAuthPrompt(sessionId: string, prompt: TerminalSessionAuthPrompt): void;
  registerRuntime(
    sessionId: string,
    runtime: TerminalRuntimeControls | null,
  ): void;
  sessionCwd: string;
  onReconnect?: () => void;
  onDisconnect?: () => void;
};

type XTermThemeColors = {
  background: string;
  foreground: string;
  cursor: string;
  selectionBackground: string;
  black: string;
  brightBlack: string;
};

type TerminalRuntimeControls = {
  copySelection(): Promise<boolean>;
  pasteFromClipboard(): Promise<boolean>;
  selectAll(): void;
  clear(): void;
  focus(): void;
  hasSelection(): boolean;
};

type TerminalContextMenuState = {
  sessionId: string;
  x: number;
  y: number;
};

type TabHeaderContextMenuState = {
  sessionId: string;
  x: number;
  y: number;
};

/** 标签重命名弹窗目标（sessionId + 初始标题） */
type TerminalTabRenameTarget = { sessionId: string; initial: string };

type TerminalSplitOrientation = 'horizontal' | 'vertical';

type TerminalSplitLayout = {
  enabled: boolean;
  orientation: TerminalSplitOrientation;
  secondaryId: string | null;
  ratio: number;
};

type RestorableTerminalTab = {
  profileId: string;
};

type RestorableTerminalSnapshot = {
  tabs: RestorableTerminalTab[];
  activeIndex?: number;
  split?: {
    enabled: boolean;
    orientation: TerminalSplitOrientation;
    secondaryIndex: number;
    ratio: number;
  };
};

const TERMINAL_TAB_SNAPSHOT_KEY = 'void-shell:terminal:window-tabs';
const TERMINAL_TOOLBAR_PIN_STORAGE_KEY = 'void-shell:terminal:toolbar-pinned';

function TerminalTabView({
  sessionId,
  active,
  shell,
  onExit,
  theme,
  appSettings,
  profile,
  t,
  onRequestContextMenu,
  onAuthPrompt,
  registerRuntime,
  sessionCwd,
  onReconnect,
  onDisconnect,
}: TabViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<XTerm | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const seenSeqRef = useRef(0);
  const activeRef = useRef(active);
  const onExitRef = useRef(onExit);
  const appSettingsRef = useRef(appSettings);
  const sessionCwdRef = useRef(sessionCwd);
  const zoomLevelRef = useRef(0);
  const searchAddonRef = useRef<SearchAddon | null>(null);
  const [searchUi, setSearchUi] = useState<{ open: boolean; query: string }>({
    open: false,
    query: '',
  });
  const findInputRef = useRef<HTMLInputElement | null>(null);
  const onReconnectRef = useRef(onReconnect);
  const onDisconnectRef = useRef(onDisconnect);
  activeRef.current = active;
  onExitRef.current = onExit;
  appSettingsRef.current = appSettings;
  sessionCwdRef.current = sessionCwd;
  onReconnectRef.current = onReconnect;
  onDisconnectRef.current = onDisconnect;

  const terminalControlsRef = useRef<TerminalRuntimeControls | null>(null);
  const profileRef = useLatestRef(profile);
  const tRef = useLatestRef(t);
  const onAuthPromptRef = useLatestRef(onAuthPrompt);
  const onRequestContextMenuRef = useLatestRef(onRequestContextMenu);
  const registerRuntimeRef = useLatestRef(registerRuntime);
  // 多行粘贴驻留确认卡状态（替代阻塞式 window.confirm）：预览文本 + Promise resolver 桥接
  const [pasteConfirmPreview, setPasteConfirmPreview] = useState<string | null>(
    null,
  );
  const pasteConfirmResolveRef = useRef<((ok: boolean) => void) | null>(null);
  // 确认回调引用（LatestRef 桥接 xterm 事件闭包 → 驻留确认卡；初始占位在首帧前不会被调用）
  const confirmMultilinePasteRef = useRef((_preview: string) =>
    Promise.resolve(false),
  );
  confirmMultilinePasteRef.current = (preview: string) =>
    new Promise<boolean>((resolve) => {
      pasteConfirmResolveRef.current = resolve;
      setPasteConfirmPreview(preview);
    });
  // 用户决策回传：resolve 挂起的粘贴 Promise 并关闭卡片
  const resolvePasteConfirm = useCallback((ok: boolean) => {
    setPasteConfirmPreview(null);
    pasteConfirmResolveRef.current?.(ok);
    pasteConfirmResolveRef.current = null;
  }, []);

  useXtermTerminal({
    containerRef,
    termRef,
    fitRef,
    searchAddonRef,
    sessionId,
    shell,
    theme,
    appSettingsRef,
  });
  useTerminalPaste({
    containerRef,
    termRef,
    controlsRef: terminalControlsRef,
    sessionId,
    shell,
    appSettingsRef,
    profileRef,
    tRef,
    onRequestContextMenuRef,
    registerRuntimeRef,
    confirmMultilinePasteRef,
  });
  useTerminalSessionData({
    termRef,
    seenSeqRef,
    sessionId,
    shell,
    profileRef,
    onAuthPromptRef,
    onExitRef,
  });
  useTerminalResize({
    containerRef,
    termRef,
    fitRef,
    active,
    activeRef,
    sessionId,
    shell,
  });
  useTerminalHotkeys({
    termRef,
    searchAddonRef,
    controlsRef: terminalControlsRef,
    zoomLevelRef,
    appSettingsRef,
    sessionCwdRef,
    onReconnectRef,
    onDisconnectRef,
    sessionId,
    shell,
    tRef,
    setSearchUi,
  });

  useEffect(() => {
    zoomLevelRef.current = 0;
  }, [appSettings.fontSize]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) {
      return;
    }
    term.options.fontFamily = appSettings.fontFamily;
    term.options.fontSize =
      appSettings.fontSize * Math.pow(1.1, zoomLevelRef.current);
    term.options.fontWeight = appSettings.fontWeight;
    term.options.fontWeightBold = appSettings.fontWeightBold;
    term.options.lineHeight = appSettings.lineHeight;
    term.options.cursorBlink = appSettings.cursorBlink;
    term.options.cursorStyle = appSettings.cursorStyle;
    term.options.scrollback = appSettings.scrollback;
    term.options.minimumContrastRatio = appSettings.minimumContrastRatio;
    term.options.drawBoldTextInBrightColors =
      appSettings.drawBoldTextInBrightColors;
    term.options.scrollOnUserInput = appSettings.scrollOnInput;
    term.options.wordSeparator = appSettings.wordSeparator;
    term.options.ignoreBracketedPasteMode = !appSettings.bracketedPaste;
  }, [appSettings]);

  useEffect(() => {
    const term = termRef.current;
    if (!term) {
      return;
    }
    term.options.theme = {
      background: theme.background,
      foreground: theme.foreground,
      cursor: theme.cursor,
      cursorAccent: theme.background,
      selectionBackground: theme.selectionBackground,
      black: theme.black,
      brightBlack: theme.brightBlack,
    };
  }, [theme]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const term = termRef.current;
    const fit = fitRef.current;
    if (!term || !fit) {
      return;
    }
    const raf = requestAnimationFrame(() => {
      try {
        fit.fit();
        term.focus();
        const dims = fit.proposeDimensions();
        if (dims && dims.cols && dims.rows) {
          void shell.invoke(
            'term:sessionResize',
            sessionId,
            dims.cols,
            dims.rows,
          );
        }
      } catch {
        /* ignore */
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [active, sessionId, shell]);

  useEffect(() => {
    if (!searchUi.open || !active) {
      return;
    }
    const term = termRef.current;
    const addon = searchAddonRef.current;
    if (!term || !addon) {
      return;
    }
    const id = requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
      const q = searchUi.query;
      if (q) {
        addon.findNext(q, {
          caseSensitive: false,
          decorations: {
            matchOverviewRuler: '#888888',
            activeMatchColorOverviewRuler: '#ffff00',
            matchBackground: '#888888',
            activeMatchBackground: '#ffff00',
          },
        });
      }
    });
    return () => cancelAnimationFrame(id);
  }, [searchUi.open, searchUi.query, active]);

  const closeFind = useCallback(() => {
    searchAddonRef.current?.clearDecorations();
    setSearchUi({ open: false, query: '' });
    const term = termRef.current;
    term?.focus();
  }, []);

  const onFindNext = useCallback(() => {
    const addon = searchAddonRef.current;
    if (!addon) {
      return;
    }
    const q = findInputRef.current?.value ?? searchUi.query;
    addon.findNext(q, {
      caseSensitive: false,
      decorations: {
        matchOverviewRuler: '#888888',
        activeMatchColorOverviewRuler: '#ffff00',
        matchBackground: '#888888',
        activeMatchBackground: '#ffff00',
      },
    });
  }, [searchUi.query]);

  const onFindPrevious = useCallback(() => {
    const addon = searchAddonRef.current;
    if (!addon) {
      return;
    }
    const q = findInputRef.current?.value ?? searchUi.query;
    addon.findPrevious(q, {
      caseSensitive: false,
      decorations: {
        matchOverviewRuler: '#888888',
        activeMatchColorOverviewRuler: '#ffff00',
        matchBackground: '#888888',
        activeMatchBackground: '#ffff00',
      },
    });
  }, [searchUi.query]);

  return (
    <div className="ref-uterm-tab-term-wrap">
      {searchUi.open && active ? (
        <div className="ref-uterm-findbar" role="search">
          <input
            ref={findInputRef}
            className="ref-uterm-findbar-input"
            type="search"
            value={searchUi.query}
            placeholder={t('app.universalTerminalFind.placeholder')}
            aria-label={t('app.universalTerminalFind.placeholder')}
            onChange={(event) =>
              setSearchUi((prev) => ({ ...prev, query: event.target.value }))
            }
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                if (event.shiftKey) {
                  onFindPrevious();
                } else {
                  onFindNext();
                }
              }
              if (event.key === 'Escape') {
                event.preventDefault();
                closeFind();
              }
            }}
          />
          <button
            type="button"
            className="ref-uterm-findbar-btn"
            onClick={onFindPrevious}
          >
            {t('app.universalTerminalFind.prev')}
          </button>
          <button
            type="button"
            className="ref-uterm-findbar-btn"
            onClick={onFindNext}
          >
            {t('app.universalTerminalFind.next')}
          </button>
          <button
            type="button"
            className="ref-uterm-findbar-btn ref-uterm-findbar-btn--close"
            onClick={closeFind}
          >
            {t('app.universalTerminalFind.close')}
          </button>
        </div>
      ) : null}
      <div
        ref={containerRef}
        className="ref-uterm-viewport"
        aria-hidden={!active}
      />
      {/* 多行粘贴驻留确认卡（与提问卡形态一致）：替代阻塞式 window.confirm */}
      {pasteConfirmPreview != null ? (
        <div
          className="ref-uterm-paste-confirm"
          role="alertdialog"
          aria-modal="false"
          aria-label={t('app.universalTerminalPasteMultipleLines')}
        >
          <div className="ref-uterm-paste-confirm-head">
            {t('app.universalTerminalPasteMultipleLines')}
          </div>
          <pre className="ref-uterm-paste-confirm-preview">
            {pasteConfirmPreview}
          </pre>
          <div className="ref-uterm-paste-confirm-foot">
            <button
              type="button"
              className="ref-uterm-paste-confirm-btn is-ghost"
              onClick={() => resolvePasteConfirm(false)}
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              className="ref-uterm-paste-confirm-btn is-primary"
              onClick={() => resolvePasteConfirm(true)}
            >
              {t('common.continue')}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

type LatestRef<T> = { current: T };

function useLatestRef<T>(value: T): LatestRef<T> {
  const ref = useRef(value);
  ref.current = value;
  return ref;
}

function applyTerminalOptions(
  term: XTerm,
  appSettings: TerminalAppSettings,
  fontScale = 1,
): void {
  term.options.fontFamily = appSettings.fontFamily;
  term.options.fontSize = appSettings.fontSize * fontScale;
  term.options.fontWeight = appSettings.fontWeight;
  term.options.fontWeightBold = appSettings.fontWeightBold;
  term.options.lineHeight = appSettings.lineHeight;
  term.options.cursorBlink = appSettings.cursorBlink;
  term.options.cursorStyle = appSettings.cursorStyle;
  term.options.scrollback = appSettings.scrollback;
  term.options.minimumContrastRatio = appSettings.minimumContrastRatio;
  term.options.drawBoldTextInBrightColors =
    appSettings.drawBoldTextInBrightColors;
  term.options.scrollOnUserInput = appSettings.scrollOnInput;
  term.options.wordSeparator = appSettings.wordSeparator;
  term.options.ignoreBracketedPasteMode = !appSettings.bracketedPaste;
}

function applyTerminalTheme(term: XTerm, theme: XTermThemeColors): void {
  term.options.theme = {
    background: theme.background,
    foreground: theme.foreground,
    cursor: theme.cursor,
    cursorAccent: theme.background,
    selectionBackground: theme.selectionBackground,
    black: theme.black,
    brightBlack: theme.brightBlack,
  };
}

function useXtermTerminal(opts: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  termRef: React.MutableRefObject<XTerm | null>;
  fitRef: React.MutableRefObject<FitAddon | null>;
  searchAddonRef: React.MutableRefObject<SearchAddon | null>;
  sessionId: string;
  shell: ShellBridge;
  theme: XTermThemeColors;
  appSettingsRef: React.MutableRefObject<TerminalAppSettings>;
}): void {
  const {
    containerRef,
    termRef,
    fitRef,
    searchAddonRef,
    sessionId,
    shell,
    theme,
    appSettingsRef,
  } = opts;
  // theme 由调用处每次渲染派生新对象，不能直接加入依赖（否则 XTerm 会随渲染反复销毁重建），
  // 改经 ref 读取建立时最新值，后续主题变化由组件内独立 theme effect 热更新，保持既有运行时语义
  const themeRef = useLatestRef(theme);
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !shell?.subscribeTerminalSessionData) {
      return;
    }
    const term = new XTerm({ allowProposedApi: true });
    applyTerminalTheme(term, themeRef.current);
    applyTerminalOptions(term, appSettingsRef.current);
    const fit = new FitAddon();
    const searchAddon = new SearchAddon({ highlightLimit: 500 });
    term.loadAddon(fit);
    term.loadAddon(searchAddon);
    term.open(el);
    // info WebGL 渲染器：box-drawing/block 字符矢量绘制跨 cell 无缝（与其余终端实现一致），
    // info DOM 渲染器逐格独立绘制字符 glyph，TUI 边框竖线在格间断裂撕裂；
    // info 上下文丢失（GPU 重置/休眠唤醒）时销毁插件回退默认渲染器，初始化失败静默跳过
    try {
      const webglAddon = new WebglAddon();
      webglAddon.onContextLoss(() => {
        webglAddon.dispose();
      });
      term.loadAddon(webglAddon);
    } catch {
      /* info WebGL2 不可用时保持默认渲染器 */
    }
    // info Unicode 11 宽字符标准：CJK/emoji 宽度按该标准计算（activate 仅注册 provider，需显式切 activeVersion）
    term.loadAddon(new Unicode11Addon());
    term.unicode.activeVersion = '11';
    // info 终端内链接可点击：经 shell 通道打开外部浏览器，失败回退 window.open
    term.loadAddon(
      new WebLinksAddon((_event, uri) => {
        void shell.invoke('shell:openExternalUrl', uri).catch(() => {
          window.open(uri, '_blank', 'noopener,noreferrer');
        });
      }),
    );
    // info Windows conpty 进度上报（OSC 9;4）
    term.loadAddon(new ProgressAddon());
    termRef.current = term;
    fitRef.current = fit;
    searchAddonRef.current = searchAddon;
    return () => {
      searchAddonRef.current = null;
      term.dispose();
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
    themeRef,
  ]);
}

function useTerminalSessionData(opts: {
  termRef: React.MutableRefObject<XTerm | null>;
  seenSeqRef: React.MutableRefObject<number>;
  sessionId: string;
  shell: ShellBridge;
  profileRef: LatestRef<TerminalProfile | null>;
  onAuthPromptRef: LatestRef<
    (sessionId: string, prompt: TerminalSessionAuthPrompt) => void
  >;
  onExitRef: React.MutableRefObject<(code: number | null) => void>;
}): void {
  const {
    termRef,
    seenSeqRef,
    sessionId,
    shell,
    profileRef,
    onAuthPromptRef,
    onExitRef,
  } = opts;
  useEffect(() => {
    let cancelled = false;
    const term = termRef.current;
    if (!term || !shell?.subscribeTerminalSessionData) {
      return;
    }
    const loginScriptsState =
      profileRef.current?.loginScripts.map((script) => ({ ...script })) ?? [];
    const subscribeAndReplay = async () => {
      try {
        const sub = (await shell.invoke('term:sessionSubscribe', sessionId)) as
          { ok: true; slice: BufferSlice } | { ok: false };
        if (cancelled || !sub.ok) {
          return;
        }
        seenSeqRef.current = sub.slice.seq;
        if (sub.slice.content) {
          term.write(sub.slice.content);
        }
        if (sub.slice.authPrompt) {
          onAuthPromptRef.current(sessionId, sub.slice.authPrompt);
        }
        if (!sub.slice.alive) {
          onExitRef.current?.(sub.slice.exitCode);
        }
      } catch {
        /* ignore */
      }
    };
    void subscribeAndReplay();
    void maybeRunLoginScripts(shell, sessionId, '', loginScriptsState);
    const unsubData = shell.subscribeTerminalSessionData((id, data, seq) => {
      if (id !== sessionId) {
        return;
      }
      if (seq && seq <= seenSeqRef.current) {
        return;
      }
      seenSeqRef.current = seq || seenSeqRef.current + 1;
      term.write(data);
      void maybeRunLoginScripts(shell, sessionId, data, loginScriptsState);
    });
    const unsubExit =
      shell.subscribeTerminalSessionExit?.((id, code) => {
        if (id === sessionId) {
          onExitRef.current?.(typeof code === 'number' ? code : null);
        }
      }) ?? (() => {});
    return () => {
      cancelled = true;
      unsubData?.();
      unsubExit();
      void shell.invoke('term:sessionUnsubscribe', sessionId).catch(() => {
        /* ignore */
      });
    };
  }, [
    onAuthPromptRef,
    onExitRef,
    profileRef,
    seenSeqRef,
    sessionId,
    shell,
    termRef,
  ]);
}

function useTerminalResize(opts: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  termRef: React.MutableRefObject<XTerm | null>;
  fitRef: React.MutableRefObject<FitAddon | null>;
  active: boolean;
  activeRef: React.MutableRefObject<boolean>;
  sessionId: string;
  shell: ShellBridge;
}): void {
  const { containerRef, termRef, fitRef, active, activeRef, sessionId, shell } =
    opts;
  // info pty 尺寸下发防抖定时器：拖拽分栏/窗口期间 ResizeObserver 高频触发，
  // info conpty 每次尺寸变更都会全缓冲重放（XTWINOPS + 重放），agent TUI 差分重绘
  // info 基线失配产生行边缘残留；停顿后一次性下发可大幅减少碎片
  const resizeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resize = useCallback(
    (focus = false) => {
      if (!activeRef.current || !fitRef.current || !containerRef.current) {
        return;
      }
      try {
        fitRef.current.fit();
        if (focus) {
          termRef.current?.focus();
        }
        const dims = fitRef.current.proposeDimensions();
        if (dims && dims.cols && dims.rows) {
          // info 本地网格立即适配，pty 尺寸防抖后下发
          if (resizeDebounceRef.current) {
            clearTimeout(resizeDebounceRef.current);
          }
          resizeDebounceRef.current = setTimeout(() => {
            resizeDebounceRef.current = null;
            void shell.invoke(
              'term:sessionResize',
              sessionId,
              dims.cols,
              dims.rows,
            );
          }, 250);
        }
      } catch {
        /* ignore */
      }
    },
    [activeRef, containerRef, fitRef, sessionId, shell, termRef],
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) {
      return;
    }
    let resizeQueued = false;
    const observer = new ResizeObserver(() => {
      if (resizeQueued) {
        return;
      }
      resizeQueued = true;
      requestAnimationFrame(() => {
        resizeQueued = false;
        resize();
      });
    });
    observer.observe(el);
    return () => {
      observer.disconnect();
      // info 卸载时清理未触发的防抖下发
      if (resizeDebounceRef.current) {
        clearTimeout(resizeDebounceRef.current);
        resizeDebounceRef.current = null;
      }
    };
  }, [containerRef, resize]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const raf = requestAnimationFrame(() => resize(true));
    return () => cancelAnimationFrame(raf);
  }, [active, resize]);
}

function useTerminalPaste(opts: {
  containerRef: React.RefObject<HTMLDivElement | null>;
  termRef: React.MutableRefObject<XTerm | null>;
  controlsRef: React.MutableRefObject<TerminalRuntimeControls | null>;
  sessionId: string;
  shell: ShellBridge;
  appSettingsRef: React.MutableRefObject<TerminalAppSettings>;
  profileRef: LatestRef<TerminalProfile | null>;
  tRef: LatestRef<TFunction>;
  onRequestContextMenuRef: LatestRef<
    (payload: TerminalContextMenuState) => void
  >;
  registerRuntimeRef: LatestRef<
    (sessionId: string, runtime: TerminalRuntimeControls | null) => void
  >;
  /** 多行粘贴确认回调引用（LatestRef 桥接组件驻留确认卡，替代阻塞式 window.confirm） */
  confirmMultilinePasteRef: LatestRef<(preview: string) => Promise<boolean>>;
}): void {
  const {
    containerRef,
    termRef,
    controlsRef,
    sessionId,
    shell,
    appSettingsRef,
    profileRef,
    tRef,
    onRequestContextMenuRef,
    registerRuntimeRef,
    confirmMultilinePasteRef,
  } = opts;
  useEffect(() => {
    const el = containerRef.current;
    const term = termRef.current;
    if (!el || !term) {
      return;
    }
    // 多行粘贴确认：经 LatestRef 调用组件侧驻留确认卡（替代阻塞式 window.confirm，避免冻结 renderer）
    const confirmMultilinePaste = (preview: string) =>
      confirmMultilinePasteRef.current(preview.slice(0, 1000));
    const pasteText = async (text: string): Promise<boolean> => {
      const next = await prepareTerminalPasteText(
        text,
        appSettingsRef.current,
        isTerminalAlternateScreen(term),
        confirmMultilinePaste,
      );
      if (!next) {
        return false;
      }
      term.paste(next);
      return true;
    };
    const pasteFromClipboard = async (): Promise<boolean> => {
      try {
        const raw = await shell.invoke('clipboard:readText');
        const text = typeof raw === 'string' ? raw : '';
        return text ? pasteText(text) : false;
      } catch {
        return false;
      }
    };
    const copySelection = async (): Promise<boolean> => {
      const selection = term.getSelection();
      if (!selection) {
        return false;
      }
      try {
        await shell.invoke('clipboard:writeText', selection);
        return true;
      } catch {
        return false;
      }
    };
    const runtime: TerminalRuntimeControls = {
      copySelection,
      pasteFromClipboard,
      selectAll: () => term.selectAll(),
      clear: () => term.clear(),
      focus: () => term.focus(),
      hasSelection: () => term.hasSelection(),
    };
    controlsRef.current = runtime;
    // 捕获注册函数供 cleanup 配对注销，避免 cleanup 阶段读取 ref 的最新值
    const registerRuntime = registerRuntimeRef.current;
    registerRuntime(sessionId, runtime);
    const inputDisposer = term.onData((data) => {
      void shell.invoke(
        'term:sessionWrite',
        sessionId,
        applyInputBackspaceMode(data, profileRef.current?.inputBackspace),
      );
    });
    const selectionDisposer = term.onSelectionChange(() => {
      if (!appSettingsRef.current.copyOnSelect || !term.hasSelection()) {
        return;
      }
      void copySelection();
    });
    const bellDisposer = term.onBell(() => {
      if (appSettingsRef.current.bell === 'visual') {
        el.classList.add('ref-uterm-bell-flash');
        window.setTimeout(
          () => el.classList.remove('ref-uterm-bell-flash'),
          160,
        );
        return;
      }
      if (appSettingsRef.current.bell === 'audible') {
        playAudibleTerminalBell();
      }
    });
    const onContextMenu = (event: MouseEvent) => {
      const action = appSettingsRef.current.rightClickAction;
      if (action === 'off') {
        return;
      }
      event.preventDefault();
      if (action === 'menu') {
        onRequestContextMenuRef.current({
          sessionId,
          x: event.clientX,
          y: event.clientY,
        });
        return;
      }
      if (action === 'clipboard' && term.hasSelection()) {
        void copySelection();
        return;
      }
      void pasteFromClipboard();
    };
    const onAuxClick = (event: MouseEvent) => {
      if (event.button !== 1 || !appSettingsRef.current.pasteOnMiddleClick) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void pasteFromClipboard();
    };
    const onPasteCapture = (event: ClipboardEvent) => {
      const text = event.clipboardData?.getData('text/plain') ?? '';
      if (!text) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void pasteText(text);
    };
    el.addEventListener('contextmenu', onContextMenu);
    el.addEventListener('auxclick', onAuxClick);
    el.addEventListener('paste', onPasteCapture, true);
    return () => {
      inputDisposer.dispose();
      selectionDisposer.dispose();
      bellDisposer.dispose();
      el.removeEventListener('contextmenu', onContextMenu);
      el.removeEventListener('auxclick', onAuxClick);
      el.removeEventListener('paste', onPasteCapture, true);
      controlsRef.current = null;
      registerRuntime(sessionId, null);
    };
  }, [
    appSettingsRef,
    containerRef,
    confirmMultilinePasteRef,
    controlsRef,
    onRequestContextMenuRef,
    profileRef,
    registerRuntimeRef,
    sessionId,
    shell,
    tRef,
    termRef,
  ]);
}

function useTerminalHotkeys(opts: {
  termRef: React.MutableRefObject<XTerm | null>;
  searchAddonRef: React.MutableRefObject<SearchAddon | null>;
  controlsRef: React.MutableRefObject<TerminalRuntimeControls | null>;
  zoomLevelRef: React.MutableRefObject<number>;
  appSettingsRef: React.MutableRefObject<TerminalAppSettings>;
  sessionCwdRef: React.MutableRefObject<string>;
  onReconnectRef: React.MutableRefObject<(() => void) | undefined>;
  onDisconnectRef: React.MutableRefObject<(() => void) | undefined>;
  sessionId: string;
  shell: ShellBridge;
  tRef: LatestRef<TFunction>;
  setSearchUi: (value: { open: boolean; query: string }) => void;
}): void {
  const {
    termRef,
    searchAddonRef,
    controlsRef,
    zoomLevelRef,
    appSettingsRef,
    sessionCwdRef,
    onReconnectRef,
    onDisconnectRef,
    sessionId,
    shell,
    tRef,
    setSearchUi,
  } = opts;
  useEffect(() => {
    const term = termRef.current;
    const searchAddon = searchAddonRef.current;
    if (!term || !searchAddon) {
      return;
    }
    const applyZoomFontSize = () => {
      const base = appSettingsRef.current.fontSize;
      const scale = Math.pow(1.1, zoomLevelRef.current);
      term.options.fontSize = base * scale;
      try {
        term.refresh(0, term.rows - 1);
      } catch {
        /* ignore */
      }
    };
    return installXtermHotkeyRouting(
      term,
      () => mergeResolvedTerminalHotkeysMap(appSettingsRef.current),
      (hotkeyId) => {
        const controls = controlsRef.current;
        void dispatchTerminalHotkey(hotkeyId, {
          term,
          write: async (data) => {
            await shell.invoke('term:sessionWrite', sessionId, data);
          },
          copySelection: () =>
            controls?.copySelection() ?? Promise.resolve(false),
          pasteFromClipboard: () =>
            controls?.pasteFromClipboard() ?? Promise.resolve(false),
          selectAll: () => term.selectAll(),
          clear: () => term.clear(),
          getCwd: () => sessionCwdRef.current.trim(),
          writeClipboardText: async (text) => {
            await shell.invoke('clipboard:writeText', text);
          },
          showCopiedNotice: () =>
            showTerminalCopiedNotice(
              tRef.current('app.universalTerminalToast.copied'),
            ),
          zoom: {
            levelRef: zoomLevelRef,
            applyFontSize: () => applyZoomFontSize(),
          },
          search: {
            addon: searchAddon,
            open: () => {
              const selected = term.getSelection().trim();
              setSearchUi({ open: true, query: selected });
            },
          },
          onReconnect: () => onReconnectRef.current?.(),
          onDisconnect: () => onDisconnectRef.current?.(),
        });
      },
    );
  }, [
    appSettingsRef,
    controlsRef,
    onDisconnectRef,
    onReconnectRef,
    searchAddonRef,
    sessionCwdRef,
    sessionId,
    setSearchUi,
    shell,
    tRef,
    termRef,
    zoomLevelRef,
  ]);
}
const MemoTerminalTabView = memo(TerminalTabView);

type Props = {
  t: TFunction;
  forceStartPage?: boolean;
};

export const TerminalWindowSurface = memo(function TerminalWindowSurface({
  t,
  forceStartPage = false,
}: Props) {
  const shell = window.yunaShell;
  const [sessions, setSessions] = useState<SessionInfo[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [splitLayout, setSplitLayout] = useState<TerminalSplitLayout>({
    enabled: false,
    orientation: 'horizontal',
    secondaryId: null,
    ratio: 0.5,
  });
  const [exitByTab, setExitByTab] = useState<Record<string, number | null>>({});
  const [sessionProfiles, setSessionProfiles] = useState<
    Record<string, string>
  >({});
  const [builtinProfiles, setBuiltinProfiles] = useState<TerminalProfile[]>(
    () => getBuiltinTerminalProfiles(),
  );
  const [themeColors, setThemeColors] = useState<XTermThemeColors>(() =>
    readXtermThemeColors(),
  );
  const [terminalSettings, setTerminalSettings] = useState<TerminalAppSettings>(
    () => loadTerminalSettings(),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [profileSelectorOpen, setProfileSelectorOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  // 新建终端下拉菜单开关（+ 按钮触发：常规 / mise）
  const [newTerminalMenuOpen, setNewTerminalMenuOpen] = useState(false);
  // 菜单锚点引用（仅定位用；点击外部关闭/Escape 由 NewTerminalMenu 内部监听统一处理，
  // 不得挂 wrap.contains 判定——菜单经 portal 渲染在包裹外，会被误判外部点击并在 mousedown 阶段抢先卸载，吞掉菜单项 click）
  const newTerminalMenuWrapRef = useRef<HTMLDivElement | null>(null);
  const [contextMenu, setContextMenu] =
    useState<TerminalContextMenuState | null>(null);
  const [tabHeaderContextMenu, setTabHeaderContextMenu] =
    useState<TabHeaderContextMenuState | null>(null);
  // 标签重命名弹窗目标：null 表示弹窗隐藏
  const [tabRenameTarget, setTabRenameTarget] =
    useState<TerminalTabRenameTarget | null>(null);
  // 标签重命名输入值（受控）
  const [tabRenameValue, setTabRenameValue] = useState('');
  // 重命名请求进行中：确定按钮 loading 且防重复提交
  const [tabRenameBusy, setTabRenameBusy] = useState(false);
  // 关闭运行中标签确认弹窗目标：null 表示弹窗隐藏（替代阻塞式 window.confirm）
  const [closeConfirmTarget, setCloseConfirmTarget] = useState<{
    id: string;
    title: string;
  } | null>(null);
  // 重命名输入框引用：弹窗打开后聚焦并全选预填名称
  const tabRenameInputRef = useRef<InputRef>(null);
  const [windowMaximized, setWindowMaximized] = useState(false);
  const [authPromptModal, setAuthPromptModal] =
    useState<ActiveTerminalAuthPrompt | null>(null);
  const [settingsOpenProfileRequest, setSettingsOpenProfileRequest] =
    useState<TerminalSettingsPanelOpenProfileRequest | null>(null);
  const [sftpPanelOpenBySession, setSftpPanelOpenBySession] = useState<
    Record<string, boolean>
  >({});
  const [sftpPanelPathBySession, setSftpPanelPathBySession] = useState<
    Record<string, string>
  >({});
  const [portsPanelOpenBySession, setPortsPanelOpenBySession] = useState<
    Record<string, boolean>
  >({});
  const [toolbarPinned, setToolbarPinned] = useState(() =>
    loadTerminalToolbarPinned(),
  );
  const [toolbarRevealed, setToolbarRevealed] = useState(() =>
    loadTerminalToolbarPinned(),
  );
  const creatingRef = useRef(false);
  const initialListLoadedRef = useRef(false);
  // info 首轮内置 Profile 加载门（含 codeCli 动态枚举）：未就绪前显示 loading，避免 profile 列表滞后补齐
  const [profilesLoading, setProfilesLoading] = useState(true);
  const profilesLoadedRef = useRef(false);
  const createSessionRef = useRef<
    (
      profileId?: string,
      options?: { activate?: boolean },
    ) => Promise<string | null>
  >(async () => null);
  const builtinProfilesRef = useRef<TerminalProfile[]>(builtinProfiles);
  const menuWrapRef = useRef<HTMLDivElement>(null);
  const panesRef = useRef<HTMLDivElement>(null);
  const runtimeControlsRef = useRef<Record<string, TerminalRuntimeControls>>(
    {},
  );
  const toolbarHideTimerRef = useRef<number | null>(null);
  const snapshotSaveTimerRef = useRef<number | null>(null);
  builtinProfilesRef.current = builtinProfiles;

  const clearToolbarHideTimer = useCallback(() => {
    if (toolbarHideTimerRef.current != null) {
      window.clearTimeout(toolbarHideTimerRef.current);
      toolbarHideTimerRef.current = null;
    }
  }, []);

  const revealTerminalToolbar = useCallback(() => {
    clearToolbarHideTimer();
    setToolbarRevealed(true);
  }, [clearToolbarHideTimer]);

  const hideTerminalToolbar = useCallback(() => {
    if (toolbarPinned) {
      setToolbarRevealed(true);
      return;
    }
    clearToolbarHideTimer();
    toolbarHideTimerRef.current = window.setTimeout(() => {
      setToolbarRevealed(false);
      toolbarHideTimerRef.current = null;
    }, 900);
  }, [clearToolbarHideTimer, toolbarPinned]);

  const toggleTerminalToolbarPinned = useCallback(() => {
    setToolbarPinned((current) => {
      const next = !current;
      saveTerminalToolbarPinned(next);
      if (next) {
        setToolbarRevealed(true);
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (toolbarPinned) {
      clearToolbarHideTimer();
      setToolbarRevealed(true);
    }
  }, [clearToolbarHideTimer, toolbarPinned]);

  useEffect(() => () => clearToolbarHideTimer(), [clearToolbarHideTimer]);

  const closeTerminalContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const closeTabHeaderContextMenu = useCallback(() => {
    setTabHeaderContextMenu(null);
  }, []);

  // 打开标签重命名弹窗：预填当前标题
  const openTabRenameModal = useCallback(
    (sessionId: string, initial: string) => {
      setTabRenameValue(initial);
      setTabRenameTarget({ sessionId, initial });
    },
    [],
  );

  // 关闭标签重命名弹窗并复位 loading
  const closeTabRenameModal = useCallback(() => {
    setTabRenameTarget(null);
    setTabRenameBusy(false);
  }, []);

  // 确认重命名：空值或未变化直接关闭；请求期间确定按钮保持 loading，失败时保留弹窗等待重试
  const confirmTabRename = useCallback(async () => {
    const target = tabRenameTarget;
    if (!target || tabRenameBusy || !shell) {
      return;
    }
    const next = tabRenameValue.trim();
    if (!next || next === target.initial) {
      closeTabRenameModal();
      return;
    }
    setTabRenameBusy(true);
    try {
      await shell.invoke('term:sessionRename', target.sessionId, next);
      closeTabRenameModal();
    } finally {
      setTabRenameBusy(false);
    }
  }, [
    shell,
    tabRenameTarget,
    tabRenameBusy,
    tabRenameValue,
    closeTabRenameModal,
  ]);

  // 重命名弹窗打开后聚焦输入框并全选预填名称（等价旧原生 prompt 的全选体验）
  useEffect(() => {
    if (!tabRenameTarget) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      tabRenameInputRef.current?.focus({ cursor: 'all' });
    }, 0);
    return () => window.clearTimeout(timer);
  }, [tabRenameTarget]);

  const registerRuntime = useCallback(
    (sessionId: string, runtime: TerminalRuntimeControls | null) => {
      if (runtime) {
        runtimeControlsRef.current[sessionId] = runtime;
        return;
      }
      delete runtimeControlsRef.current[sessionId];
    },
    [],
  );

  const handleRequestContextMenu = useCallback(
    (payload: TerminalContextMenuState) => {
      setMenuOpen(false);
      setTabHeaderContextMenu(null);
      setContextMenu(payload);
    },
    [],
  );

  const restoreSavedTabs = useCallback(async () => {
    const snapshot = loadTerminalTabSnapshot();
    if (!snapshot.tabs.length) {
      return false;
    }
    const restoredIds: string[] = [];
    for (const [index, tab] of snapshot.tabs.entries()) {
      const id = await createSessionRef.current(tab.profileId, {
        activate: index === snapshot.activeIndex,
      });
      if (id) {
        restoredIds.push(id);
      }
    }
    if (snapshot.split?.enabled) {
      const secondaryId = restoredIds[snapshot.split.secondaryIndex];
      if (secondaryId) {
        setSplitLayout({
          enabled: true,
          orientation: snapshot.split.orientation,
          secondaryId,
          ratio: snapshot.split.ratio,
        });
      }
    }
    return true;
  }, []);

  const reloadBuiltinProfiles = useCallback(async (): Promise<
    TerminalProfile[]
  > => {
    // info 首轮拉取（成功或失败）都解除 loading 门，避免异常时永久停在加载页
    const releaseLoadingGate = () => {
      if (!profilesLoadedRef.current) {
        profilesLoadedRef.current = true;
        setProfilesLoading(false);
      }
    };
    if (!shell) {
      releaseLoadingGate();
      return builtinProfilesRef.current;
    }
    try {
      const raw = (await shell.invoke('term:listBuiltinProfiles')) as {
        ok?: boolean;
        profiles?: unknown[];
      };
      if (!raw?.ok || !Array.isArray(raw.profiles)) {
        releaseLoadingGate();
        return builtinProfilesRef.current;
      }
      const next = raw.profiles.map((profile) => profile as TerminalProfile);
      builtinProfilesRef.current = next;
      setBuiltinProfiles(next);
      // info 首次拉取成功即解除 loading 门（后续刷新静默更新，不再阻塞页面）
      releaseLoadingGate();
      return next;
    } catch {
      releaseLoadingGate();
      return builtinProfilesRef.current;
    }
  }, [shell]);

  // info 设置页刷新按钮：强制失效 codeCli 动态枚举缓存后重建 profile 目录（带刷新中状态防重复点击）
  const [refreshingProfiles, setRefreshingProfiles] = useState(false);
  const refreshBuiltinProfilesForce = useCallback(async (): Promise<void> => {
    if (!shell || refreshingProfiles) {
      return;
    }
    setRefreshingProfiles(true);
    try {
      const raw = (await shell.invoke('term:refreshBuiltinProfiles')) as {
        ok?: boolean;
        profiles?: unknown[];
      };
      if (raw?.ok && Array.isArray(raw.profiles)) {
        const next = raw.profiles.map((profile) => profile as TerminalProfile);
        builtinProfilesRef.current = next;
        setBuiltinProfiles(next);
      }
    } catch {
      /* ignore */
    } finally {
      setRefreshingProfiles(false);
    }
  }, [shell, refreshingProfiles]);

  const refreshList = useCallback(async () => {
    if (!shell) {
      return;
    }
    try {
      const result = (await shell.invoke('term:sessionList')) as
        { ok: true; sessions: SessionInfo[] } | { ok: false };
      if (!result.ok) {
        return;
      }
      setSessions(result.sessions);
      setSessionProfiles((prev) => {
        let changed = false;
        const activeIds = new Set(result.sessions.map((session) => session.id));
        const next: Record<string, string> = {};
        for (const [id, profileId] of Object.entries(prev)) {
          if (activeIds.has(id)) {
            next[id] = profileId;
          } else {
            changed = true;
          }
        }
        return changed ? next : prev;
      });
      setActiveId((current) => {
        if (
          current &&
          result.sessions.some((session) => session.id === current)
        ) {
          return current;
        }
        return result.sessions[0]?.id ?? null;
      });
      const firstCycle = !initialListLoadedRef.current;
      if (firstCycle) {
        initialListLoadedRef.current = true;
      }
      if (firstCycle && result.sessions.length === 0) {
        // info 挂载流程已先行加载 profile 目录，此处仅在其失败（列表为空）时重试，避免重复枚举
        if (builtinProfilesRef.current.length === 0) {
          await reloadBuiltinProfiles();
        }
        const restored =
          !forceStartPage && terminalSettings.restoreTabs
            ? await restoreSavedTabs()
            : false;
        if (!restored && !forceStartPage && terminalSettings.autoOpen) {
          await createSessionRef.current();
        }
      }
    } catch {
      /* ignore */
    }
  }, [
    forceStartPage,
    reloadBuiltinProfiles,
    restoreSavedTabs,
    shell,
    terminalSettings.autoOpen,
    terminalSettings.restoreTabs,
  ]);

  const createSession = useCallback(
    async (
      profileId?: string,
      options?: { activate?: boolean; mise?: boolean },
    ): Promise<string | null> => {
      if (!shell || creatingRef.current) {
        return null;
      }
      creatingRef.current = true;
      try {
        const resolvedProfile = resolveTerminalProfile(
          terminalSettings.profiles,
          profileId ?? terminalSettings.defaultProfileId,
          builtinProfilesRef.current,
        );
        const profile = resolvedProfile
          ? withTerminalWindowProfileLabel(resolvedProfile, t)
          : null;
        const payload = profile ? buildTermSessionCreatePayload(profile) : {};
        // mise 终端：注入标记由主进程追加 mise 隔离环境（CodeCli 工具可直接调用）
        if (options?.mise) {
          payload.mise = true;
          payload.title = t('app.miseTerminalTitle');
        }
        const result = (await shell.invoke('term:sessionCreate', payload)) as
          { ok: true; session: SessionInfo } | { ok: false; error?: string };
        if (result.ok) {
          if (profile) {
            setSessionProfiles((prev) => ({
              ...prev,
              [result.session.id]: profile.id,
            }));
            rememberTerminalProfileLaunch(profile.id);
          }
          setSessions((prev) =>
            prev.some((session) => session.id === result.session.id)
              ? prev
              : [...prev, result.session],
          );
          if (options?.activate !== false) {
            setActiveId(result.session.id);
          }
          setSettingsOpen(false);
          setProfileSelectorOpen(false);
          setMenuOpen(false);
          setContextMenu(null);
          setTabHeaderContextMenu(null);
        }
        return result.ok ? result.session.id : null;
      } finally {
        creatingRef.current = false;
      }
    },
    [shell, t, terminalSettings],
  );

  createSessionRef.current = createSession;

  // 执行关闭会话：kill + 状态清理（closeSession 确认后调用）
  const performCloseSession = useCallback(
    async (id: string) => {
      if (!shell) {
        return;
      }
      await shell.invoke('term:sessionKill', id).catch(() => {
        /* ignore */
      });
      setExitByTab((prev) => {
        if (!(id in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setSessionProfiles((prev) => {
        if (!(id in prev)) {
          return prev;
        }
        const next = { ...prev };
        delete next[id];
        return next;
      });
      setContextMenu((prev) => (prev?.sessionId === id ? null : prev));
      setTabHeaderContextMenu((prev) => (prev?.sessionId === id ? null : prev));
      setSessions((prev) => {
        const next = prev.filter((session) => session.id !== id);
        requestAnimationFrame(() => {
          setActiveId((current) =>
            current === id ? (next[0]?.id ?? null) : current,
          );
        });
        return next;
      });
    },
    [shell],
  );

  const closeSession = useCallback(
    async (id: string, options?: { force?: boolean }) => {
      if (!shell) {
        return;
      }
      const session = sessions.find((item) => item.id === id);
      // 运行中标签需用户确认：改用 antd Modal（阻塞式 window.confirm 会冻结 renderer 且无法自动化）
      if (!options?.force && session?.alive) {
        setCloseConfirmTarget({ id, title: session.title });
        return;
      }
      await performCloseSession(id);
    },
    [sessions, shell, performCloseSession],
  );

  // 确认关闭运行中标签（弹窗"关闭"按钮）
  const confirmCloseSession = useCallback(() => {
    const target = closeConfirmTarget;
    setCloseConfirmTarget(null);
    if (target) {
      void performCloseSession(target.id);
    }
  }, [closeConfirmTarget, performCloseSession]);

  const duplicateSession = useCallback(
    async (id: string, options?: { activate?: boolean }) => {
      const profileId =
        sessionProfiles[id] ?? terminalSettings.defaultProfileId;
      await createSession(profileId, options);
    },
    [createSession, sessionProfiles, terminalSettings.defaultProfileId],
  );

  const reorderSession = useCallback((sourceId: string, targetId: string) => {
    if (sourceId === targetId) {
      return;
    }
    setSessions((prev) => {
      const sourceIndex = prev.findIndex((session) => session.id === sourceId);
      const targetIndex = prev.findIndex((session) => session.id === targetId);
      if (sourceIndex < 0 || targetIndex < 0) {
        return prev;
      }
      const next = [...prev];
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  }, []);

  const splitSession = useCallback(
    async (id: string, orientation: TerminalSplitOrientation) => {
      await duplicateSession(id);
      setSplitLayout({
        enabled: true,
        orientation,
        secondaryId: id,
        ratio: 0.5,
      });
    },
    [duplicateSession],
  );

  const closeSplit = useCallback(() => {
    const secondaryId = splitLayout.secondaryId;
    setSplitLayout({
      enabled: false,
      orientation: 'horizontal',
      secondaryId: null,
      ratio: 0.5,
    });
    if (secondaryId) {
      shell?.invoke('term:sessionKill', secondaryId).catch(() => {});
      setSessions((prev) => prev.filter((s) => s.id !== secondaryId));
    }
  }, [shell, splitLayout.secondaryId]);
  const beginSplitResize = useCallback(
    (event: React.PointerEvent<HTMLDivElement>) => {
      const panes = panesRef.current;
      if (!panes || !splitLayout.enabled) {
        return;
      }
      event.preventDefault();
      const rect = panes.getBoundingClientRect();
      const update = (clientX: number, clientY: number) => {
        const raw =
          splitLayout.orientation === 'horizontal'
            ? (clientX - rect.left) / rect.width
            : (clientY - rect.top) / rect.height;
        const ratio = Math.max(0.2, Math.min(0.8, raw));
        setSplitLayout((current) => ({ ...current, ratio }));
      };
      const onPointerMove = (moveEvent: PointerEvent) =>
        update(moveEvent.clientX, moveEvent.clientY);
      const onPointerUp = () => {
        document.removeEventListener('pointermove', onPointerMove);
        document.removeEventListener('pointerup', onPointerUp);
      };
      document.addEventListener('pointermove', onPointerMove);
      document.addEventListener('pointerup', onPointerUp);
    },
    [splitLayout.enabled, splitLayout.orientation],
  );

  // 窗口挂载：先加载内置 Profile（含 codeCli 动态枚举，解除 loading 门）再拉会话列表，
  // 保证首轮恢复标签/自动打开时 profile 目录已就绪
  useEffect(() => {
    void (async () => {
      await reloadBuiltinProfiles();
      await refreshList();
    })();
  }, [refreshList, reloadBuiltinProfiles]);

  useEffect(() => {
    const unsubscribe = shell?.subscribeTerminalSessionListChanged?.(() => {
      void refreshList();
    });
    return () => unsubscribe?.();
  }, [shell, refreshList]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      setThemeColors(readXtermThemeColors());
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-color-scheme'],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    return subscribeTerminalSettings(() => {
      setTerminalSettings(loadTerminalSettings());
    });
  }, []);

  // info 设置面板打开时刷新内置 Profile 目录（动态条目可能已变化；loading 门已解除，静默更新）
  useEffect(() => {
    if (!settingsOpen) {
      return;
    }
    void reloadBuiltinProfiles();
  }, [reloadBuiltinProfiles, settingsOpen]);

  useEffect(() => {
    if (snapshotSaveTimerRef.current != null) {
      window.clearTimeout(snapshotSaveTimerRef.current);
      snapshotSaveTimerRef.current = null;
    }
    if (!terminalSettings.restoreTabs) {
      snapshotSaveTimerRef.current = window.setTimeout(() => {
        saveTerminalTabSnapshot({ tabs: [] });
        snapshotSaveTimerRef.current = null;
      }, 500);
      return;
    }
    const tabs = sessions
      .map((session) => {
        const profileId =
          sessionProfiles[session.id] ?? terminalSettings.defaultProfileId;
        return profileId ? { profileId } : null;
      })
      .filter((tab): tab is RestorableTerminalTab => Boolean(tab));
    const activeIndex = activeId
      ? sessions.findIndex((session) => session.id === activeId)
      : undefined;
    const secondaryIndex = splitLayout.secondaryId
      ? sessions.findIndex((session) => session.id === splitLayout.secondaryId)
      : -1;
    const snapshot: RestorableTerminalSnapshot = {
      tabs,
      activeIndex:
        typeof activeIndex === 'number' && activeIndex >= 0
          ? activeIndex
          : undefined,
      split:
        splitLayout.enabled && secondaryIndex >= 0
          ? {
              enabled: true,
              orientation: splitLayout.orientation,
              secondaryIndex,
              ratio: splitLayout.ratio,
            }
          : undefined,
    };
    snapshotSaveTimerRef.current = window.setTimeout(() => {
      saveTerminalTabSnapshot(snapshot);
      snapshotSaveTimerRef.current = null;
    }, 500);
    return () => {
      if (snapshotSaveTimerRef.current != null) {
        window.clearTimeout(snapshotSaveTimerRef.current);
        snapshotSaveTimerRef.current = null;
      }
    };
  }, [
    activeId,
    sessions,
    sessionProfiles,
    splitLayout.enabled,
    splitLayout.orientation,
    splitLayout.ratio,
    splitLayout.secondaryId,
    terminalSettings.defaultProfileId,
    terminalSettings.restoreTabs,
  ]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const onDocumentMouseDown = (event: MouseEvent) => {
      if (menuWrapRef.current?.contains(event.target as Node)) {
        return;
      }
      setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDocumentMouseDown);
    return () => document.removeEventListener('mousedown', onDocumentMouseDown);
  }, [menuOpen]);

  useEffect(() => {
    if (!contextMenu) {
      return;
    }
    const onPointerDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.ref-uterm-context-menu')) {
        return;
      }
      setContextMenu(null);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setContextMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    window.addEventListener('blur', closeTerminalContextMenu);
    window.addEventListener('resize', closeTerminalContextMenu);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
      window.removeEventListener('blur', closeTerminalContextMenu);
      window.removeEventListener('resize', closeTerminalContextMenu);
    };
  }, [contextMenu, closeTerminalContextMenu]);

  useEffect(() => {
    if (!tabHeaderContextMenu) {
      return;
    }
    const onPointerDown = (event: globalThis.MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('.ref-uterm-tabstrip-context-menu')) {
        return;
      }
      setTabHeaderContextMenu(null);
    };
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') {
        setTabHeaderContextMenu(null);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onEscape);
    window.addEventListener('blur', closeTabHeaderContextMenu);
    window.addEventListener('resize', closeTabHeaderContextMenu);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onEscape);
      window.removeEventListener('blur', closeTabHeaderContextMenu);
      window.removeEventListener('resize', closeTabHeaderContextMenu);
    };
  }, [tabHeaderContextMenu, closeTabHeaderContextMenu]);

  useEffect(() => {
    setContextMenu(null);
    setTabHeaderContextMenu(null);
    setProfileSelectorOpen(false);
  }, [activeId, menuOpen, settingsOpen]);

  useEffect(() => {
    if (!shell || !menuOpen) {
      return;
    }
    let cancelled = false;
    void shell.invoke('app:windowGetState').then((result) => {
      if (cancelled) {
        return;
      }
      const state = result as { ok?: boolean; maximized?: boolean };
      if (state?.ok && typeof state.maximized === 'boolean') {
        setWindowMaximized(state.maximized);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [shell, menuOpen]);

  const persistSettings = useCallback((next: TerminalAppSettings) => {
    setTerminalSettings(next);
    saveTerminalSettings(next);
  }, []);

  const handleExit = useCallback((id: string, code: number | null) => {
    setExitByTab((prev) =>
      prev[id] === code ? prev : { ...prev, [id]: code },
    );
  }, []);

  const activeSession = useMemo(
    () =>
      sessions.find((session) => session.id === activeId) ??
      sessions[0] ??
      null,
    [sessions, activeId],
  );
  const splitSecondarySession = useMemo(
    () =>
      sessions.find(
        (session) =>
          session.id === splitLayout.secondaryId &&
          session.id !== activeSession?.id,
      ) ?? null,
    [activeSession?.id, sessions, splitLayout.secondaryId],
  );
  const visibleTerminalSessions = useMemo(() => {
    if (splitLayout.enabled && activeSession && splitSecondarySession) {
      return [activeSession, splitSecondarySession];
    }
    return activeSession ? [activeSession] : [];
  }, [activeSession, splitLayout.enabled, splitSecondarySession]);

  useEffect(() => {
    if (!splitLayout.enabled) {
      return;
    }
    if (
      splitLayout.secondaryId &&
      sessions.some((session) => session.id === splitLayout.secondaryId)
    ) {
      return;
    }
    setSplitLayout((current) => ({
      ...current,
      enabled: false,
      secondaryId: null,
    }));
  }, [sessions, splitLayout.enabled, splitLayout.secondaryId]);

  const displayBuiltinProfiles = useMemo(
    () =>
      builtinProfiles.map((profile) =>
        withTerminalWindowProfileLabel(profile, t),
      ),
    [builtinProfiles, t],
  );

  const defaultProfile = useMemo(
    () =>
      resolveTerminalProfile(
        terminalSettings.profiles,
        terminalSettings.defaultProfileId,
        builtinProfiles,
      ),
    [
      builtinProfiles,
      terminalSettings.defaultProfileId,
      terminalSettings.profiles,
    ],
  );
  const startPageProfiles = useMemo(() => {
    const next: TerminalStartPageProfile[] = [];
    const seen = new Set<string>();
    const appendProfile = (profile: TerminalProfile | null | undefined) => {
      if (!profile || seen.has(profile.id)) {
        return;
      }
      const displayProfile = withTerminalWindowProfileLabel(profile, t);
      seen.add(displayProfile.id);
      next.push({
        id: displayProfile.id,
        name:
          displayProfile.name ||
          t('app.universalTerminalSettings.profiles.untitled'),
        target: describeTerminalProfileTarget(displayProfile, t),
        kind: displayProfile.kind,
        isDefault: displayProfile.id === defaultProfile?.id,
      });
    };

    appendProfile(defaultProfile);
    // info 起始页列表与设置页/选择器一致：按用户拖拽顺序表展示（默认项仍置顶）
    for (const profile of sortTerminalProfilesByOrder(
      terminalSettings.profiles,
      terminalSettings.profileOrder,
    )) {
      appendProfile(profile);
    }
    for (const profile of sortTerminalProfilesByOrder(
      displayBuiltinProfiles,
      terminalSettings.profileOrder,
    )) {
      appendProfile(profile);
    }
    return next;
  }, [
    defaultProfile,
    displayBuiltinProfiles,
    t,
    terminalSettings.profileOrder,
    terminalSettings.profiles,
  ]);
  const startPageDefaultMeta = useMemo(() => {
    const profile =
      startPageProfiles.find((item) => item.isDefault) ??
      startPageProfiles[0] ??
      null;
    if (!profile) {
      return t('app.universalTerminalStartPageDefaultFallback');
    }
    return t('app.universalTerminalStartPageDefaultHint', {
      name: profile.name,
      target: profile.target,
    });
  }, [startPageProfiles, t]);
  const visibleStartPageProfiles = useMemo(
    () => startPageProfiles.slice(0, 6),
    [startPageProfiles],
  );
  const resolvedSessionProfiles = useMemo(() => {
    const next: Record<string, TerminalProfile | null> = {};
    for (const session of sessions) {
      next[session.id] = resolveTerminalProfile(
        terminalSettings.profiles,
        sessionProfiles[session.id] ?? terminalSettings.defaultProfileId,
        builtinProfiles,
      );
    }
    return next;
  }, [
    builtinProfiles,
    sessionProfiles,
    sessions,
    terminalSettings.defaultProfileId,
    terminalSettings.profiles,
  ]);

  useEffect(() => {
    const activeIds = new Set(sessions.map((session) => session.id));
    setSftpPanelOpenBySession((prev) => {
      let changed = false;
      const next: Record<string, boolean> = {};
      for (const [sessionId, open] of Object.entries(prev)) {
        if (activeIds.has(sessionId)) {
          next[sessionId] = open;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    setSftpPanelPathBySession((prev) => {
      let changed = false;
      const next: Record<string, string> = {};
      for (const [sessionId, sftpPath] of Object.entries(prev)) {
        if (activeIds.has(sessionId)) {
          next[sessionId] = sftpPath;
        } else {
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [sessions]);

  const openAuthPrompt = useCallback(
    (sessionId: string, prompt: TerminalSessionAuthPrompt) => {
      const session = sessions.find((item) => item.id === sessionId) ?? null;
      const resolvedProfile = resolvedSessionProfiles[sessionId] ?? null;
      const displayProfile = resolvedProfile
        ? withTerminalWindowProfileLabel(resolvedProfile, t)
        : null;
      setSettingsOpen(false);
      setActiveId(sessionId);
      setAuthPromptModal((current) => {
        if (
          current &&
          current.sessionId === sessionId &&
          current.seq === prompt.seq
        ) {
          return current;
        }
        return {
          ...prompt,
          sessionId,
          sessionTitle: session?.title || t('app.universalTerminalWindowTitle'),
          profileId: displayProfile?.id ?? null,
          profileName:
            displayProfile?.name ||
            t('app.universalTerminalSettings.profiles.untitled'),
        };
      });
    },
    [resolvedSessionProfiles, sessions, t],
  );

  useEffect(() => {
    const unsubscribe = shell?.subscribeTerminalSessionAuthPrompt?.(
      (id, prompt) => {
        if (!prompt) {
          return;
        }
        openAuthPrompt(id, prompt);
      },
    );
    return () => unsubscribe?.();
  }, [openAuthPrompt, shell]);

  useEffect(() => {
    if (!authPromptModal) {
      return;
    }
    const session =
      sessions.find((item) => item.id === authPromptModal.sessionId) ?? null;
    if (!session || !session.alive) {
      setAuthPromptModal(null);
    }
  }, [authPromptModal, sessions]);

  const terminalStageStyle = useMemo(
    (): CSSProperties =>
      ({
        '--ref-uterm-body-opacity': String(terminalSettings.opacity),
        '--ref-uterm-split-ratio': `${Math.round(splitLayout.ratio * 100)}%`,
      }) as CSSProperties,
    [splitLayout.ratio, terminalSettings.opacity],
  );

  const contextRuntime = contextMenu
    ? (runtimeControlsRef.current[contextMenu.sessionId] ?? null)
    : null;

  const contextMenuStyle = useMemo((): CSSProperties | undefined => {
    if (!contextMenu || typeof window === 'undefined') {
      return undefined;
    }
    const padding = 8;
    const estimatedWidth = 220;
    const estimatedHeight = 148;
    return {
      left: Math.max(
        padding,
        Math.min(contextMenu.x, window.innerWidth - estimatedWidth - padding),
      ),
      top: Math.max(
        padding,
        Math.min(contextMenu.y, window.innerHeight - estimatedHeight - padding),
      ),
      right: 'auto',
    };
  }, [contextMenu]);

  const tabHeaderContextMenuStyle = useMemo((): CSSProperties | undefined => {
    if (!tabHeaderContextMenu || typeof window === 'undefined') {
      return undefined;
    }
    const padding = 8;
    const estimatedWidth = 240;
    // 菜单含 7 个条目 + 2 个分隔线，估算高度需接近实际值，否则贴底 右键时仍会溢出屏幕
    const estimatedHeight = 300;
    return {
      position: 'fixed',
      zIndex: 170,
      left: Math.max(
        padding,
        Math.min(
          tabHeaderContextMenu.x,
          window.innerWidth - estimatedWidth - padding,
        ),
      ),
      top: Math.max(
        padding,
        Math.min(
          tabHeaderContextMenu.y,
          window.innerHeight - estimatedHeight - padding,
        ),
      ),
      right: 'auto',
    };
  }, [tabHeaderContextMenu]);

  const onTabStripContextMenu = useCallback(
    (sessionId: string, event: ReactMouseEvent<HTMLDivElement>) => {
      event.preventDefault();
      setMenuOpen(false);
      setContextMenu(null);
      setProfileSelectorOpen(false);
      setTabHeaderContextMenu({
        sessionId,
        x: event.clientX,
        y: event.clientY,
      });
    },
    [],
  );

  const onContextCopy = useCallback(async () => {
    if (!contextRuntime) {
      return;
    }
    await contextRuntime.copySelection();
    closeTerminalContextMenu();
  }, [contextRuntime, closeTerminalContextMenu]);

  const onContextPaste = useCallback(async () => {
    if (!contextRuntime) {
      return;
    }
    await contextRuntime.pasteFromClipboard();
    closeTerminalContextMenu();
  }, [contextRuntime, closeTerminalContextMenu]);

  const onContextSelectAll = useCallback(() => {
    contextRuntime?.selectAll();
    closeTerminalContextMenu();
  }, [contextRuntime, closeTerminalContextMenu]);

  const openProfileSettingsFromToolbar = useCallback(
    (profile: TerminalProfile | null, tab: 'general' | 'ports') => {
      if (!profile) {
        return;
      }
      setSettingsOpenProfileRequest({
        profileId: profile.id,
        tab,
        nonce: Date.now(),
      });
      setSettingsOpen(true);
      setMenuOpen(false);
      setContextMenu(null);
      setTabHeaderContextMenu(null);
    },
    [],
  );

  const openSftpPanel = useCallback(
    (sessionId: string) => {
      setSftpPanelOpenBySession((prev) => ({ ...prev, [sessionId]: true }));
      revealTerminalToolbar();
    },
    [revealTerminalToolbar],
  );

  const closeSftpPanel = useCallback((sessionId: string) => {
    setSftpPanelOpenBySession((prev) => {
      if (!prev[sessionId]) {
        return prev;
      }
      return { ...prev, [sessionId]: false };
    });
  }, []);

  const updateSftpPanelPath = useCallback(
    (sessionId: string, nextPath: string) => {
      setSftpPanelPathBySession((prev) => ({ ...prev, [sessionId]: nextPath }));
    },
    [],
  );

  const openPortsPanel = useCallback(
    (sessionId: string) => {
      setPortsPanelOpenBySession((prev) => ({ ...prev, [sessionId]: true }));
      revealTerminalToolbar();
    },
    [revealTerminalToolbar],
  );

  const closePortsPanel = useCallback((sessionId: string) => {
    setPortsPanelOpenBySession((prev) => {
      if (!prev[sessionId]) {
        return prev;
      }
      return { ...prev, [sessionId]: false };
    });
  }, []);

  const reconnectSession = useCallback(
    async (sessionId: string) => {
      const profileId = resolvedSessionProfiles[sessionId]?.id;
      await closeSession(sessionId, { force: true });
      await createSession(profileId);
      revealTerminalToolbar();
    },
    [
      closeSession,
      createSession,
      resolvedSessionProfiles,
      revealTerminalToolbar,
    ],
  );

  const onToggleMaximize = useCallback(async () => {
    if (!shell) {
      return;
    }
    await shell.invoke('app:windowToggleMaximize');
    const result = (await shell.invoke('app:windowGetState')) as {
      ok?: boolean;
      maximized?: boolean;
    };
    if (result?.ok && typeof result.maximized === 'boolean') {
      setWindowMaximized(result.maximized);
    }
    setMenuOpen(false);
  }, [shell]);

  const dismissAuthPrompt = useCallback(async () => {
    if (!authPromptModal || !shell) {
      setAuthPromptModal(null);
      return;
    }
    await shell
      .invoke('term:sessionClearPrompt', authPromptModal.sessionId)
      .catch(() => {
        /* ignore */
      });
    setAuthPromptModal(null);
  }, [authPromptModal, shell]);

  const submitAuthPrompt = useCallback(
    async (value: string, remember: boolean) => {
      const promptState = authPromptModal;
      if (!promptState || !shell) {
        return;
      }
      if (!value.length) {
        return;
      }
      const result = (await shell
        .invoke(
          'term:sessionRespondToPrompt',
          promptState.sessionId,
          `${value}\r`,
        )
        .catch(() => ({ ok: false }))) as { ok?: boolean };
      if (result.ok && promptState.profileId) {
        await shell
          .invoke('term:profilePasswordCacheSet', promptState.profileId, value)
          .catch(() => {
            /* ignore */
          });
        if (remember && promptState.kind === 'password') {
          await shell
            .invoke('term:profilePasswordSet', promptState.profileId, value)
            .catch(() => {
              /* ignore */
            });
        }
      }
      setAuthPromptModal(null);
    },
    [authPromptModal, shell],
  );

  if (!shell) {
    return (
      <div className="ref-uterm-root ref-uterm-root--empty">
        {t('app.universalTerminalUnavailable')}
      </div>
    );
  }

  // info 内置 Profile（含 codeCli 动态条目）首轮加载中：设置页同款 spinner 卡片，列表就绪后进入
  if (profilesLoading) {
    return (
      <div
        className="ref-uterm-root ref-uterm-root--profiles-loading"
        role="status"
      >
        <div className="ref-settings-open-loading ref-uterm-profiles-loading-card">
          <div className="ref-settings-open-loading-spinner" aria-hidden />
          <span>{t('app.universalTerminalProfilesLoading')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="ref-uterm-root">
      <div className="ref-uterm-titlebar" role="banner">
        <div
          className="ref-uterm-tabstrip"
          role="tablist"
          aria-label={t('app.universalTerminalWindowTitle')}
        >
          {settingsOpen ? (
            <TerminalTabButton
              active
              icon={<IconSettings className="ref-uterm-tab-icon" />}
              label={t('app.universalTerminalSettings.title')}
              onSelect={() => setSettingsOpen(true)}
              onClose={() => setSettingsOpen(false)}
            />
          ) : null}
          {sessions.map((session, index) => (
            <TerminalTabButton
              key={session.id}
              active={!settingsOpen && session.id === activeSession?.id}
              icon={<IconTerminal className="ref-uterm-tab-icon" />}
              label={session.title || `Shell ${index + 1}`}
              meta={session.cwd}
              exited={exitByTab[session.id] !== undefined}
              onSelect={() => {
                setActiveId(session.id);
                setSettingsOpen(false);
              }}
              onClose={() => void closeSession(session.id)}
              onContextMenu={(event) =>
                onTabStripContextMenu(session.id, event)
              }
              onDragStart={(event) =>
                event.dataTransfer.setData(
                  'application/x-ref-terminal-session',
                  session.id,
                )
              }
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                const sourceId = event.dataTransfer.getData(
                  'application/x-ref-terminal-session',
                );
                if (sourceId) {
                  reorderSession(sourceId, session.id);
                }
              }}
            />
          ))}
          <div className="ref-uterm-tabstrip-tail">
            {/* 新建终端下拉菜单（常规 / mise），与编辑器终端面板同款交互 */}
            <div
              className="ref-menu-dropdown-wrap"
              ref={newTerminalMenuWrapRef}
            >
              <button
                type="button"
                className={`ref-uterm-tab-add ${newTerminalMenuOpen ? 'is-active' : ''}`}
                onClick={() => setNewTerminalMenuOpen((prev) => !prev)}
                title={t('app.universalTerminalNewTab')}
                aria-label={t('app.universalTerminalNewTab')}
                aria-haspopup="menu"
                aria-expanded={newTerminalMenuOpen}
              >
                <IconPlus className="ref-uterm-tab-add-icon" />
              </button>
              {newTerminalMenuOpen ? (
                <NewTerminalMenu
                  anchorEl={newTerminalMenuWrapRef.current}
                  onClose={() => setNewTerminalMenuOpen(false)}
                  onNewTerminal={() => void createSession()}
                  onNewMiseTerminal={() =>
                    void createSession(undefined, { mise: true })
                  }
                />
              ) : null}
            </div>
            <button
              type="button"
              className={`ref-uterm-tab-profile ${profileSelectorOpen ? 'is-active' : ''}`}
              aria-expanded={profileSelectorOpen}
              aria-haspopup="dialog"
              onClick={() => {
                setMenuOpen(false);
                setTabHeaderContextMenu(null);
                setProfileSelectorOpen(true);
              }}
              title={t('app.universalTerminalSettings.nav.profilesConnections')}
              aria-label={t(
                'app.universalTerminalSettings.nav.profilesConnections',
              )}
            >
              <IconProfilesConnections className="ref-uterm-tab-profile-icon" />
            </button>
          </div>
        </div>

        <div className="ref-uterm-drag-spacer" aria-hidden="true" />

        <div className="ref-uterm-titlebar-actions">
          <button
            type="button"
            className={`ref-uterm-icon-btn ${settingsOpen ? 'is-active' : ''}`}
            onClick={() => setSettingsOpen(true)}
            title={t('app.universalTerminalSettings.title')}
            aria-label={t('app.universalTerminalSettings.title')}
          >
            <IconSettings className="ref-uterm-icon-btn-svg" />
          </button>
          <div className="ref-uterm-menu-wrap" ref={menuWrapRef}>
            <button
              type="button"
              className="ref-uterm-icon-btn"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((prev) => !prev)}
              title={t('app.universalTerminalMenu.title')}
              aria-label={t('app.universalTerminalMenu.title')}
            >
              <IconDotsHorizontal className="ref-uterm-icon-btn-svg" />
            </button>
            {menuOpen ? (
              <div className="ref-uterm-dropdown" role="menu">
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void createSession();
                  }}
                >
                  {t('app.universalTerminalNewTab')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  disabled={!activeId}
                  onClick={() => {
                    if (activeId) {
                      setMenuOpen(false);
                      void closeSession(activeId);
                    }
                  }}
                >
                  {t('app.universalTerminalMenu.closeActiveTab')}
                </button>
                {terminalSettings.profiles.length > 0 ||
                displayBuiltinProfiles.length > 0 ? (
                  <>
                    <div className="ref-uterm-dropdown-sep" role="separator" />
                    <div className="ref-uterm-dropdown-label">
                      {t('app.universalTerminalMenu.newWithProfile')}
                    </div>
                    {sortTerminalProfilesByOrder(
                      terminalSettings.profiles,
                      terminalSettings.profileOrder,
                    )
                      .concat(
                        sortTerminalProfilesByOrder(
                          displayBuiltinProfiles,
                          terminalSettings.profileOrder,
                        ),
                      )
                      .map((profile) => (
                        <button
                          key={profile.id}
                          type="button"
                          role="menuitem"
                          className="ref-uterm-dropdown-item ref-uterm-dropdown-item--stack"
                          onClick={() => {
                            setMenuOpen(false);
                            void createSession(profile.id);
                          }}
                        >
                          <span>
                            {profile.name ||
                              t(
                                'app.universalTerminalSettings.profiles.untitled',
                              )}
                          </span>
                          <span className="ref-uterm-dropdown-item-meta">
                            {describeTerminalProfileTarget(profile, t)}
                            {profile.id === defaultProfile?.id
                              ? ` · ${t('app.universalTerminalMenu.defaultSuffix')}`
                              : ''}
                          </span>
                        </button>
                      ))}
                  </>
                ) : null}
                <div className="ref-uterm-dropdown-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    setSettingsOpen(true);
                  }}
                >
                  {t('app.universalTerminalSettings.title')}
                </button>
                <div className="ref-uterm-dropdown-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={() => {
                    setMenuOpen(false);
                    void shell.invoke('app:windowMinimize');
                  }}
                >
                  {t('app.window.minimize')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={() => void onToggleMaximize()}
                >
                  {windowMaximized
                    ? t('app.window.restore')
                    : t('app.window.maximize')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item ref-uterm-dropdown-item--danger"
                  onClick={() => {
                    setMenuOpen(false);
                    void shell.invoke('app:windowClose');
                  }}
                >
                  {t('app.window.close')}
                </button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      {tabHeaderContextMenu ? (
        <div
          className="ref-uterm-dropdown ref-uterm-context-menu ref-uterm-tabstrip-context-menu"
          role="menu"
          aria-label={t('app.universalTerminalTabHeader.contextMenuLabel')}
          style={tabHeaderContextMenuStyle}
        >
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const pid =
                sessionProfiles[tabHeaderContextMenu.sessionId] ??
                terminalSettings.defaultProfileId;
              closeTabHeaderContextMenu();
              void createSession(pid);
            }}
          >
            {t('app.universalTerminalTabHeader.newTerminal')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const id = tabHeaderContextMenu.sessionId;
              closeTabHeaderContextMenu();
              void duplicateSession(id);
            }}
          >
            {t('app.universalTerminalTabHeader.duplicateTerminal')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const id = tabHeaderContextMenu.sessionId;
              const currentTitle =
                sessions.find((s) => s.id === id)?.title ?? '';
              closeTabHeaderContextMenu();
              openTabRenameModal(id, currentTitle);
            }}
          >
            {t('app.universalTerminalTabHeader.renameTerminal')}
          </button>
          <div className="ref-uterm-dropdown-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const id = tabHeaderContextMenu.sessionId;
              closeTabHeaderContextMenu();
              void splitSession(id, 'horizontal');
            }}
          >
            {t('app.universalTerminalTabHeader.splitRight')}
          </button>
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const id = tabHeaderContextMenu.sessionId;
              closeTabHeaderContextMenu();
              void splitSession(id, 'vertical');
            }}
          >
            {t('app.universalTerminalTabHeader.splitDown')}
          </button>
          <div className="ref-uterm-dropdown-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            className="ref-uterm-dropdown-item"
            onClick={() => {
              const id = tabHeaderContextMenu.sessionId;
              closeTabHeaderContextMenu();
              void closeSession(id);
            }}
          >
            {t('app.universalTerminalCloseTab')}
          </button>
        </div>
      ) : null}

      <div
        className={`ref-uterm-stage ref-uterm-stage--settings ${settingsOpen ? '' : 'is-hidden'}`}
      >
        <TerminalSettingsPanel
          t={t}
          settings={terminalSettings}
          builtinProfiles={builtinProfiles}
          onChange={persistSettings}
          onLaunchProfile={(profileId) => void createSession(profileId)}
          onRefreshProfiles={() => void refreshBuiltinProfilesForce()}
          refreshingProfiles={refreshingProfiles}
          openProfileRequest={settingsOpenProfileRequest}
        />
      </div>

      <div
        className={`ref-uterm-stage ref-uterm-stage--terminal ${settingsOpen ? 'is-hidden' : ''}`}
        style={terminalStageStyle}
        aria-hidden={settingsOpen}
      >
        {sessions.length === 0 ? (
          <TerminalStartPage
            t={t}
            defaultActionMeta={startPageDefaultMeta}
            profiles={visibleStartPageProfiles}
            remainingProfileCount={Math.max(
              0,
              startPageProfiles.length - visibleStartPageProfiles.length,
            )}
            onCreate={() => void createSession()}
            onOpenSettings={() => setSettingsOpen(true)}
            onLaunchProfile={(profileId) => void createSession(profileId)}
          />
        ) : (
          <>
            <div
              ref={panesRef}
              className={`ref-uterm-panes ${splitLayout.enabled && splitSecondarySession ? `is-split is-split-${splitLayout.orientation}` : ''}`}
            >
              {splitLayout.enabled && splitSecondarySession ? (
                <div
                  className="ref-uterm-split-resizer"
                  role="separator"
                  aria-orientation={
                    splitLayout.orientation === 'horizontal'
                      ? 'vertical'
                      : 'horizontal'
                  }
                  onPointerDown={beginSplitResize}
                />
              ) : null}
              {sessions.map((session) => {
                const isVisible = visibleTerminalSessions.some(
                  (visibleSession) => visibleSession.id === session.id,
                );
                const isActive = session.id === activeSession?.id;
                const exitCode = exitByTab[session.id];
                const sessionProfile =
                  resolvedSessionProfiles[session.id] ?? null;
                const paneActive = !settingsOpen && isVisible;
                const showSshToolbar =
                  paneActive && sessionProfile?.kind === 'ssh';
                const sftpPanelOpen = Boolean(
                  sftpPanelOpenBySession[session.id],
                );
                const portsPanelOpen = Boolean(
                  portsPanelOpenBySession[session.id],
                );
                const renderSftpPanel =
                  sessionProfile?.kind === 'ssh' && sftpPanelOpen;
                const renderPortsPanel =
                  sessionProfile?.kind === 'ssh' && portsPanelOpen;
                return (
                  <div
                    key={session.id}
                    className={`ref-uterm-pane ${paneActive ? 'is-active' : ''} ${isActive ? 'is-focused' : ''}`}
                    aria-hidden={!paneActive}
                    onMouseDown={() => setActiveId(session.id)}
                    onMouseEnter={
                      showSshToolbar ? revealTerminalToolbar : undefined
                    }
                    onMouseLeave={
                      showSshToolbar ? hideTerminalToolbar : undefined
                    }
                  >
                    {paneActive && splitLayout.enabled ? (
                      <div className="ref-uterm-pane-controls">
                        <button
                          type="button"
                          className="ref-uterm-pane-control"
                          onClick={closeSplit}
                        >
                          {t('app.universalTerminalPane.unsplit')}
                        </button>
                        <button
                          type="button"
                          className="ref-uterm-pane-control"
                          onClick={() => void closeSession(session.id)}
                        >
                          {t('app.universalTerminalPane.close')}
                        </button>
                      </div>
                    ) : null}
                    {showSshToolbar ? (
                      <TerminalSessionToolbar
                        t={t}
                        session={session}
                        profile={sessionProfile}
                        visible={toolbarPinned || toolbarRevealed}
                        pinned={toolbarPinned}
                        onPinToggle={toggleTerminalToolbarPinned}
                        onReconnect={() => void reconnectSession(session.id)}
                        onOpenSftp={() => openSftpPanel(session.id)}
                        onOpenPorts={() => openPortsPanel(session.id)}
                        onMouseEnter={revealTerminalToolbar}
                        onMouseLeave={hideTerminalToolbar}
                      />
                    ) : null}
                    <MemoTerminalTabView
                      sessionId={session.id}
                      active={!settingsOpen && paneActive && isActive}
                      shell={shell}
                      theme={getProfileThemeColors(sessionProfile, themeColors)}
                      appSettings={terminalSettings}
                      profile={sessionProfile}
                      t={t}
                      onRequestContextMenu={handleRequestContextMenu}
                      onAuthPrompt={openAuthPrompt}
                      registerRuntime={registerRuntime}
                      onExit={(code) => handleExit(session.id, code)}
                      sessionCwd={session.cwd}
                      onReconnect={() => void reconnectSession(session.id)}
                      onDisconnect={() => void closeSession(session.id)}
                    />
                    {renderPortsPanel ? (
                      <TerminalPortsPanel
                        t={t}
                        profile={sessionProfile}
                        onClose={() => closePortsPanel(session.id)}
                        onCopy={(text) =>
                          void window.yunaShell?.invoke(
                            'clipboard:writeText',
                            text,
                          )
                        }
                        onOpenSettings={() =>
                          openProfileSettingsFromToolbar(
                            sessionProfile,
                            'ports',
                          )
                        }
                      />
                    ) : null}
                    {renderSftpPanel ? (
                      <TerminalSftpPanel
                        t={t}
                        shell={shell}
                        profile={sessionProfile}
                        visible={sftpPanelOpen}
                        path={sftpPanelPathBySession[session.id]}
                        onPathChange={(nextPath) =>
                          updateSftpPanelPath(session.id, nextPath)
                        }
                        onClose={() => closeSftpPanel(session.id)}
                      />
                    ) : null}
                    {exitCode !== undefined ? (
                      <div className="ref-uterm-pane-exitbadge">
                        {t('app.universalTerminalSessionExited', {
                          code: exitCode === null ? '?' : String(exitCode),
                        })}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
            {contextMenu ? (
              <div
                className="ref-uterm-dropdown ref-uterm-context-menu"
                role="menu"
                style={contextMenuStyle}
              >
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  disabled={!contextRuntime?.hasSelection()}
                  onClick={() => void onContextCopy()}
                >
                  {t('app.edit.copy')}
                </button>
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={() => void onContextPaste()}
                >
                  {t('app.edit.paste')}
                </button>
                <div className="ref-uterm-dropdown-sep" role="separator" />
                <button
                  type="button"
                  role="menuitem"
                  className="ref-uterm-dropdown-item"
                  onClick={onContextSelectAll}
                >
                  {t('app.edit.selectAll')}
                </button>
              </div>
            ) : null}
          </>
        )}
      </div>
      {profileSelectorOpen ? (
        <TerminalProfileSelectorModal
          onClose={() => setProfileSelectorOpen(false)}
          onPickProfile={(profileId) => void createSession(profileId)}
          onManageProfiles={() => setSettingsOpen(true)}
          t={t}
          customProfiles={terminalSettings.profiles.map((p) =>
            withTerminalWindowProfileLabel(p, t),
          )}
          displayBuiltinProfiles={displayBuiltinProfiles}
          defaultProfileId={terminalSettings.defaultProfileId}
          profileSelectorRecentMax={terminalSettings.profileSelectorRecentMax}
          profileSelectorShowBuiltin={
            terminalSettings.profileSelectorShowBuiltin
          }
          profileOrder={terminalSettings.profileOrder}
          describeTarget={(p) => describeTerminalProfileTarget(p, t)}
        />
      ) : null}
      {authPromptModal ? (
        <TerminalAuthPromptModal
          t={t}
          kind={authPromptModal.kind}
          prompt={authPromptModal.prompt}
          sessionTitle={authPromptModal.sessionTitle}
          profileName={authPromptModal.profileName}
          onCancel={() => void dismissAuthPrompt()}
          onSubmit={(value, remember) => void submitAuthPrompt(value, remember)}
        />
      ) : null}
      {/* 标签重命名弹窗：getContainer=false 内联渲染在当前窗口组件树内，等价挂载到当前窗口容器 */}
      <Modal
        open={tabRenameTarget != null}
        title={t('app.universalTerminalTabHeader.renameTerminal')}
        okText={t('common.rename')}
        cancelText={t('common.cancel')}
        confirmLoading={tabRenameBusy}
        getContainer={false}
        zIndex={12000}
        destroyOnHidden
        onOk={() => void confirmTabRename()}
        onCancel={closeTabRenameModal}
      >
        <Input
          ref={tabRenameInputRef}
          value={tabRenameValue}
          placeholder={t('app.universalTerminalTabHeader.renamePrompt')}
          onChange={(e) => setTabRenameValue(e.target.value)}
          onPressEnter={() => void confirmTabRename()}
        />
      </Modal>
      {/* 关闭运行中标签确认弹窗：替代阻塞式 window.confirm */}
      <Modal
        open={closeConfirmTarget != null}
        title={t('app.universalTerminalTabHeader.closeConfirmTitle')}
        okText={t('app.universalTerminalTabHeader.closeConfirmOk')}
        cancelText={t('common.cancel')}
        okButtonProps={{ danger: true }}
        getContainer={false}
        zIndex={12000}
        destroyOnHidden
        onOk={confirmCloseSession}
        onCancel={() => setCloseConfirmTarget(null)}
      >
        {closeConfirmTarget
          ? t('app.universalTerminalTabHeader.closeConfirmBody', {
              title: closeConfirmTarget.title,
            })
          : null}
      </Modal>
    </div>
  );
});

function TerminalTabButton({
  active,
  icon,
  label,
  meta,
  exited,
  onSelect,
  onClose,
  onContextMenu,
  onDragStart,
  onDragOver,
  onDrop,
}: {
  active: boolean;
  icon: React.ReactNode;
  label: string;
  meta?: string;
  exited?: boolean;
  onSelect(): void;
  onClose(): void;
  onContextMenu?(event: ReactMouseEvent<HTMLDivElement>): void;
  onDragStart?(event: React.DragEvent<HTMLDivElement>): void;
  onDragOver?(event: React.DragEvent<HTMLDivElement>): void;
  onDrop?(event: React.DragEvent<HTMLDivElement>): void;
}) {
  return (
    <div
      className={`ref-uterm-tab ${active ? 'is-active' : ''} ${exited ? 'is-exited' : ''}`}
      draggable={Boolean(onDragStart)}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      role="tab"
      aria-selected={active}
      onContextMenu={
        onContextMenu
          ? (event) => {
              event.preventDefault();
              onContextMenu(event);
            }
          : undefined
      }
    >
      <button
        type="button"
        className="ref-uterm-tab-select"
        onClick={onSelect}
        title={meta || label}
      >
        {icon}
        <span className="ref-uterm-tab-label">{label}</span>
      </button>
      <button
        type="button"
        className="ref-uterm-tab-close"
        onClick={onClose}
        aria-label={label}
      >
        ×
      </button>
    </div>
  );
}

function TerminalSessionToolbar({
  t,
  session,
  profile,
  visible,
  pinned,
  onPinToggle,
  onReconnect,
  onOpenSftp,
  onOpenPorts,
  onMouseEnter,
  onMouseLeave,
}: {
  t: TFunction;
  session: SessionInfo;
  profile: TerminalProfile | null;
  visible: boolean;
  pinned: boolean;
  onPinToggle(): void;
  onReconnect(): void;
  onOpenSftp(): void;
  onOpenPorts(): void;
  onMouseEnter(): void;
  onMouseLeave(): void;
}) {
  const target = formatTerminalToolbarTarget(profile);

  return (
    <div
      className={`ref-uterm-toolbar-wrap ${visible ? 'is-visible' : ''}`}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
    >
      <div className="ref-uterm-toolbar">
        <div className="ref-uterm-toolbar-main">
          <span
            className={`ref-uterm-toolbar-status ${session.alive ? 'is-live' : 'is-dead'}`}
            aria-hidden="true"
          />
          <strong className="ref-uterm-toolbar-target">{target}</strong>
        </div>

        <div className="ref-uterm-toolbar-actions">
          <button
            type="button"
            className="ref-uterm-toolbar-btn"
            onClick={onReconnect}
          >
            <IconRefresh className="ref-uterm-toolbar-btn-icon" />
            <span>{t('app.universalTerminalToolbarReconnect')}</span>
          </button>
          {session.alive ? (
            <button
              type="button"
              className="ref-uterm-toolbar-btn"
              onClick={onOpenSftp}
            >
              <IconFolderOpen className="ref-uterm-toolbar-btn-icon" />
              <span>{t('app.universalTerminalToolbarSftp')}</span>
            </button>
          ) : null}
          {session.alive ? (
            <button
              type="button"
              className="ref-uterm-toolbar-btn"
              onClick={onOpenPorts}
            >
              <IconPlug className="ref-uterm-toolbar-btn-icon" />
              <span>{t('app.universalTerminalToolbarPorts')}</span>
            </button>
          ) : null}
          <button
            type="button"
            className="ref-uterm-toolbar-btn"
            onClick={onPinToggle}
          >
            <IconPin className="ref-uterm-toolbar-btn-icon" />
            <span>
              {pinned
                ? t('app.universalTerminalToolbarUnpin')
                : t('app.universalTerminalToolbarPin')}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

function loadTerminalTabSnapshot(): RestorableTerminalSnapshot {
  const empty: RestorableTerminalSnapshot = { tabs: [] };
  if (typeof window === 'undefined') {
    return empty;
  }
  try {
    const raw = readLocal(TERMINAL_TAB_SNAPSHOT_KEY);
    if (!raw) {
      return empty;
    }
    const parsed = JSON.parse(raw);
    const rawTabs = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.tabs)
        ? parsed.tabs
        : [];
    const tabs = rawTabs.filter(
      (item: unknown): item is RestorableTerminalTab =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as RestorableTerminalTab).profileId === 'string',
    );
    const activeIndex =
      typeof parsed?.activeIndex === 'number' &&
      parsed.activeIndex >= 0 &&
      parsed.activeIndex < tabs.length
        ? Math.floor(parsed.activeIndex)
        : undefined;
    const rawSplit = parsed?.split;
    const split =
      rawSplit &&
      rawSplit.enabled === true &&
      (rawSplit.orientation === 'horizontal' ||
        rawSplit.orientation === 'vertical') &&
      typeof rawSplit.secondaryIndex === 'number' &&
      rawSplit.secondaryIndex >= 0 &&
      rawSplit.secondaryIndex < tabs.length
        ? {
            enabled: true,
            orientation: rawSplit.orientation as TerminalSplitOrientation,
            secondaryIndex: Math.floor(rawSplit.secondaryIndex),
            ratio:
              typeof rawSplit.ratio === 'number'
                ? Math.max(0.2, Math.min(0.8, rawSplit.ratio))
                : 0.5,
          }
        : undefined;
    return { tabs, activeIndex, split };
  } catch {
    return empty;
  }
}

function saveTerminalTabSnapshot(snapshot: RestorableTerminalSnapshot): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    if (snapshot.tabs.length === 0) {
      removeLocal(TERMINAL_TAB_SNAPSHOT_KEY);
      return;
    }
    writeLocal(TERMINAL_TAB_SNAPSHOT_KEY, JSON.stringify(snapshot));
  } catch {
    /* ignore */
  }
}

function loadTerminalToolbarPinned(): boolean {
  if (typeof window === 'undefined') {
    return true;
  }
  try {
    return readLocal(TERMINAL_TOOLBAR_PIN_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

function saveTerminalToolbarPinned(pinned: boolean): void {
  if (typeof window === 'undefined') {
    return;
  }
  try {
    writeLocal(TERMINAL_TOOLBAR_PIN_STORAGE_KEY, pinned ? 'true' : 'false');
  } catch {
    /* ignore */
  }
}

function readCssVar(name: string, fallback: string): string {
  try {
    const value = getComputedStyle(document.documentElement)
      .getPropertyValue(name)
      .trim();
    return value || fallback;
  } catch {
    return fallback;
  }
}

function readXtermThemeColors(): XTermThemeColors {
  const background = readCssVar('--void-bg-0', '#11171c');
  const foreground = readCssVar('--void-fg-0', '#f3f7f8');
  const cursor = readCssVar('--void-ring', '#37d6d4');
  return {
    background,
    foreground,
    cursor,
    selectionBackground: '#37d6d455',
    black: background,
    brightBlack: '#3f4b57',
  };
}

function getProfileThemeColors(
  profile: TerminalProfile | null,
  fallback: XTermThemeColors,
): XTermThemeColors {
  const scheme = getTerminalColorSchemeById(profile?.terminalColorSchemeId);
  if (!scheme) {
    return fallback;
  }
  return {
    background: scheme.background,
    foreground: scheme.foreground,
    cursor: scheme.cursor,
    selectionBackground: `${scheme.selection ?? scheme.cursor}55`,
    black: scheme.colors[0] ?? scheme.background,
    brightBlack: scheme.colors[8] ?? scheme.colors[0] ?? fallback.brightBlack,
  };
}

function applyInputBackspaceMode(
  data: string,
  mode: TerminalInputBackspaceMode | undefined,
): string {
  if (data !== '\x7f') {
    return data;
  }
  switch (mode) {
    case 'ctrl-h':
      return '\x08';
    case 'ctrl-?':
      return '\x7f';
    case 'delete':
      return '\x1b[3~';
    case 'backspace':
    default:
      return '\x7f';
  }
}

async function maybeRunLoginScripts(
  shell: ShellBridge,
  sessionId: string,
  chunk: string,
  scripts: Array<{
    expect: string;
    send: string;
    isRegex?: boolean;
    optional?: boolean;
  }>,
): Promise<void> {
  if (!scripts.length) {
    return;
  }
  for (let index = 0; index < scripts.length; index += 1) {
    const script = scripts[index];
    if (!script) {
      continue;
    }
    const expect = script.expect || '';
    let matched = false;
    if (!expect) {
      matched = true;
    } else if (script.isRegex) {
      try {
        matched = new RegExp(expect, 'g').test(chunk);
      } catch {
        matched = false;
      }
    } else {
      matched = chunk.includes(expect);
    }
    if (matched) {
      scripts.splice(index, 1);
      await shell.invoke('term:sessionWrite', sessionId, `${script.send}\r`);
      return;
    }
    if (script.optional) {
      scripts.splice(index, 1);
      index -= 1;
      continue;
    }
    return;
  }
}

function formatTerminalToolbarTarget(profile: TerminalProfile | null): string {
  if (!profile || profile.kind !== 'ssh') {
    return '';
  }
  const user = profile.sshUser.trim();
  const host = profile.sshHost.trim();
  const port = profile.sshPort > 0 ? profile.sshPort : 22;
  return `${user}@${host}:${port}`;
}

function describeTerminalProfileTarget(
  profile: Pick<
    TerminalAppSettings['profiles'][number],
    'kind' | 'shell' | 'sshUser' | 'sshHost' | 'sshPort'
  >,
  t: TFunction,
): string {
  return (
    buildTerminalProfileTarget(
      profile as TerminalAppSettings['profiles'][number],
    ) || t('app.universalTerminalSettings.systemDefaultShell')
  );
}

function withTerminalWindowProfileLabel(
  profile: TerminalAppSettings['profiles'][number],
  t: TFunction,
) {
  if (!profile.builtinKey) {
    return profile;
  }
  return {
    ...profile,
    name: t(`app.universalTerminalSettings.builtin.${profile.builtinKey}`),
  };
}
