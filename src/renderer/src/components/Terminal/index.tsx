import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import { ITerminalOptions, Terminal } from '@xterm/xterm';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { ImageAddon } from '@xterm/addon-image';
import { ProgressAddon } from '@xterm/addon-progress';
import { useTerminalSearch } from './hooks/useTerminalSearch';
import { SerializeAddon } from '@xterm/addon-serialize';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { WebglAddon } from '@xterm/addon-webgl';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { IpcMainKey } from '../../consts/ipcRenderer';
import { useDispatch, useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { TerminalSearchOverlay } from './TerminalSearchOverlay';
import { Color } from '../../styles/Color';

// info 终端就绪回调参数（供 AI IPC 桥注册）
export interface TerminalReadyHandle {
  // info 获取终端缓冲区文本
  getOutput: () => string;
  // info 向终端写入命令
  writeCommand: (command: string) => void;
  // info 设置终端输入锁定状态
  setInputLocked: (locked: boolean) => void;
}

type TerminalBoardProps = {
  path?: string;
  command?: string;
  id?: string;
  autoexec?: boolean;
  env?: Record<string, string>;
  wnappKey?: string;
  projectId?: string;
  terminalRef?: React.MutableRefObject<FitAddon | null>;
  contentWidth?: number;
  contentHeight?: number;
  show?: boolean;
  // 链接拦截与地址调整配置
  linkIntercept?: boolean;
  onLinkAdjust?: (uri: string) => string;
  onLinkClick?: (uri: string, event: MouseEvent) => void;
  // 搜索功能开关（默认开启，Ctrl+F 呼出）
  enableSearch?: boolean;
  // info AI 终端就绪回调（xterm 初始化完成后调用）
  onTerminalReady?: (handle: TerminalReadyHandle) => void;
};

const termOptions: ITerminalOptions = {
  fontSize: 13,
  fontFamily: "'Cascadia Code', 'Consolas', 'Courier New', monospace",
  theme: {
    foreground: '#ffffff',
    // info 必须使用不透明背景：透明背景(rgba alpha<1)会触发 xterm WebGL 渲染器残留/重影（xtermjs#5847）
    // info 取色与 feature/terminal 的 TerminalWrapper 背景 #0c0c0c 保持一致
    background: '#0c0c0c',
    cursor: '#ffffff',
    black: '#000000',
    red: '#e06c75',
    brightRed: '#e06c75',
    green: '#A4EFA1',
    brightGreen: '#A4EFA1',
    brightYellow: '#EDDC96',
    yellow: '#EDDC96',
    magenta: '#e39ef7',
    brightMagenta: '#e39ef7',
    cyan: '#5fcbd8',
    brightBlue: '#5fcbd8',
    brightCyan: '#5fcbd8',
    blue: '#5fcbd8',
    white: '#d0d0d0',
    brightBlack: '#808080',
    brightWhite: '#ffffff',
  },
  // info 不设 convertEol：agent TUI（opencode 等）的裸 LF 期望"下移保列"语义，
  // info 转成 CRLF 会列归零，TUI 差分重绘时内容错位与行边缘残留
  cursorBlink: true, // 光标是否闪烁
  cursorStyle: 'bar',
  cursorWidth: 7,
  allowProposedApi: true,
};

// info 安全调用 FitAddon.fit()（防止 dimensions 未就绪时报错）
const safeFit = (addon: FitAddon): void => {
  try {
    addon.fit();
  } catch {
    // info dimensions 未就绪时延迟重试
    requestAnimationFrame(() => {
      try {
        addon.fit();
      } catch {
        // info 忽略二次失败
      }
    });
  }
};

// info 安全加载 WebGL 渲染插件
// info WebGL 上下文丢失或初始化失败时自动回退到 canvas 渲染器，避免旧帧残留（xtermjs#5847）
const loadWebglRenderer = (xtermInit: Terminal): void => {
  try {
    const webglAddon = new WebglAddon();
    webglAddon.onContextLoss(() => {
      // info 销毁 WebGL 插件后 xterm 自动回退到默认 canvas 渲染器
      webglAddon.dispose();
    });
    xtermInit.loadAddon(webglAddon);
  } catch {
    // info WebGL2 不可用时忽略，保持默认 canvas 渲染器
  }
};

export const TerminalCard = ({
  path,
  command,
  id = '1',
  autoexec = false,
  env,
  wnappKey,
  projectId,
  terminalRef,
  contentWidth,
  contentHeight,
  // 默认不拦截，按需调整
  linkIntercept = false,
  onLinkAdjust,
  onLinkClick,
  enableSearch = true,
  onTerminalReady,
}: TerminalBoardProps) => {
  const dispatch = useDispatch();

  const wnapp = useSelector((state: AllReducers) =>
    wnappKey ? state.apps[wnappKey] : undefined,
  );

  const xterm = useRef<Terminal | null>(null);

  const clipboardAddon = useRef<ClipboardAddon | null>(null);
  const imageAddon = useRef<ImageAddon | null>(null);
  const progressAddon = useRef<ProgressAddon | null>(null);
  const serializeAddon = useRef<SerializeAddon | null>(null);
  const unicode11Addon = useRef<Unicode11Addon | null>(null);
  const webLinksAddon = useRef<WebLinksAddon | null>(null);

  const fitAddon = useRef<FitAddon | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);

  const channels = useRef<string[] | null>(null);

  const pidRef = useRef<number | null>(null);

  // info 终端输入锁定状态（AI 操作终端时阻止用户输入）
  const inputLockedRef = useRef(false);

  // info 终端就绪回调引用（避免依赖变化导致重新注册）
  const onTerminalReadyRef = useRef(onTerminalReady);
  onTerminalReadyRef.current = onTerminalReady;

  // info IPC 数据监听器引用（卸载时移除，避免监听器泄漏）
  const ipcChannelRef = useRef<string | null>(null);
  const ipcDataListenerRef = useRef<((data: unknown) => void) | null>(null);
  // info 窗口 resize 处理器引用（卸载时移除，避免全局覆盖与泄漏）
  const resizeHandlerRef = useRef<(() => void) | null>(null);

  // 搜索相关逻辑通过 Hook 管理
  const {
    visible: searchVisible,
    options: searchOptions,
    toggleCase: handleToggleCase,
    toggleCaseAndSearch,
    toggleWhole: handleToggleWhole,
    toggleWholeAndSearch,
    toggleRegex: handleToggleRegex,
    toggleRegexAndSearch,
    resultIndex,
    resultCount,
    attachToTerminal,
    findNext,
    findPrev,
    close: closeSearch,
  } = useTerminalSearch({ enableSearch });
  const searchVisibleMemo = useMemo(() => searchVisible, [searchVisible]);

  const channelFunc = useCallback((pid: number) => {
    return [
      'terminal-accept-' + pid,
      'terminal-write-' + pid,
      'terminal-resize-' + pid,
      'terminal-close-' + pid,
      'terminal-exit' + pid,
      'terminal-error' + pid,
    ];
  }, []);

  const handleLinkClick = useCallback(
    (event: MouseEvent, uri: string) => {
      const adjusted = onLinkAdjust ? onLinkAdjust(uri) : uri;
      if (linkIntercept) {
        onLinkClick?.(adjusted, event);
        return;
      }
      window.electron?.desktopApp.openInBrowser(adjusted);
    },
    [linkIntercept, onLinkAdjust, onLinkClick],
  );

  // Ctrl+F 的快捷键逻辑已移动到 Hook 中管理

  const registerXterm = useCallback(
    async (pid: number) => {
      const xtermInit = new Terminal(termOptions);
      const fitAddonInit = new FitAddon();

      clipboardAddon.current = new ClipboardAddon();

      imageAddon.current = new ImageAddon();

      progressAddon.current = new ProgressAddon();

      // 搜索插件由 Hook 管理

      serializeAddon.current = new SerializeAddon();

      unicode11Addon.current = new Unicode11Addon();

      // WebLinks 插件实例，统一使用同一个实例并传入点击处理
      webLinksAddon.current = new WebLinksAddon((event, uri) => {
        handleLinkClick(event, uri);
      });
      xtermInit.loadAddon(fitAddonInit);
      const containerEl = containerRef.current;
      if (!containerEl) {
        // Guard against missing parent element to avoid xterm open error

        return;
      }
      xtermInit.open(containerEl);
      // WebGL 加速（含上下文丢失自动降级到 canvas 渲染器）
      loadWebglRenderer(xtermInit);

      xtermInit.attachCustomKeyEventHandler((e) => {
        const isCopy = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c';
        if (isCopy && xtermInit.hasSelection()) {
          const text = xtermInit.getSelection() || '';
          if (text && navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text);
            xtermInit.clearSelection();
            return false;
          }
        }
        return true;
      });

      // 启用已实例化但未加载的插件
      if (clipboardAddon.current) {
        xtermInit.loadAddon(clipboardAddon.current);
      }
      if (imageAddon.current) {
        xtermInit.loadAddon(imageAddon.current);
      }
      if (progressAddon.current) {
        xtermInit.loadAddon(progressAddon.current);
      }
      // 挂载搜索插件与结果统计（Hook 内部处理）
      attachToTerminal(xtermInit);
      if (serializeAddon.current) {
        xtermInit.loadAddon(serializeAddon.current);
      }

      // 搜索插件与结果统计由 Hook 处理，无需在此重复

      const channelsInit = channelFunc(pid);

      // 加载 WebLinks 插件（使用已创建实例）
      if (webLinksAddon.current) {
        xtermInit.loadAddon(webLinksAddon.current);
      }

      // 监听xterm输入（AI 操作终端时锁定用户输入）
      xtermInit.onData((data) => {
        if (inputLockedRef.current) {
          return;
        }
        window.electron?.ipcRenderer.sendMessage(channelsInit[1], [data]);
      });
      // xterm尺寸改变
      xtermInit.onResize((size) => {
        window.electron?.ipcRenderer.sendMessage(channelsInit[2], [
          size.cols,
          size.rows,
        ]);
      });
      // 剪贴板集成改由 ClipboardAddon 处理，避免与自定义按键重复触发
      // 接受后台返回数据写入xterm
      const ipcDataListener = (data: unknown) => {
        if (data) {
          xtermInit.write(data as string);
        }
      };
      // info 先移除旧监听器（重复注册时防泄漏）
      if (ipcDataListenerRef.current) {
        window.electron?.ipcRenderer.off(
          ipcChannelRef.current ?? '',
          ipcDataListenerRef.current,
        );
      }
      window.electron?.ipcRenderer.on(channelsInit[0], ipcDataListener);
      ipcChannelRef.current = channelsInit[0];
      ipcDataListenerRef.current = ipcDataListener;

      // 监听窗口改变（使用 addEventListener，避免覆盖全局 onresize）
      const resizeHandler = () => {
        safeFit(fitAddonInit);
      };
      // info 先移除旧处理器（重复注册时防泄漏）
      if (resizeHandlerRef.current) {
        window.removeEventListener('resize', resizeHandlerRef.current);
      }
      window.addEventListener('resize', resizeHandler);
      resizeHandlerRef.current = resizeHandler;

      // 调整终端大小
      safeFit(fitAddonInit);

      // Unicode 11 支持
      unicode11Addon.current?.activate(xtermInit);
      // info 显式切到 Unicode 11：activate 仅注册宽度 provider；不切版本则 CJK/emoji 宽度
      // info 仍按 v6 计算，与 agent TUI（opencode/claude code 等）的 v11 列定位不一致，
      // info 差分重绘时行边缘出现旧帧残留碎片
      xtermInit.unicode.activeVersion = '11';

      const copyFunc = () => {
        return xtermInit.getSelection();
      };

      const pasteFunc = (command: string, autoexec = false) => {
        const payload = autoexec ? `${command}\r` : command;
        window.electron?.ipcRenderer.sendMessage(channelsInit[1], [payload]);
      };
      // info 右键菜单复制功能
      if (window.terminalHandle) {
        window.terminalHandle = {
          ...window.terminalHandle,
          [pid]: {
            terminalCopy: copyFunc,
            terminalPaste: pasteFunc,
          },
        };
      } else {
        window.terminalHandle = {
          [pid]: {
            terminalCopy: copyFunc,
            terminalPaste: pasteFunc,
          },
        };
      }

      // 初始化命令
      if (command) {
        window.electron?.ipcRenderer.sendMessage(channelsInit[1], [
          `${command} ${autoexec ? '\r' : ''}`,
        ]);
      }
      pidRef.current = pid;
      xterm.current = xtermInit;
      fitAddon.current = fitAddonInit;
      channels.current = channelsInit;
      if (terminalRef) {
        terminalRef.current = fitAddonInit;
      }
      // info 通知 AI IPC 桥终端已就绪
      if (onTerminalReadyRef.current) {
        onTerminalReadyRef.current({
          getOutput: () => {
            return serializeAddon.current?.serialize() ?? '';
          },
          writeCommand: (cmd: string) => {
            const data = `${cmd}\r\n`;
            window.electron?.ipcRenderer.sendMessage(channelsInit[1], [data]);
          },
          setInputLocked: (locked: boolean) => {
            inputLockedRef.current = locked;
          },
        });
      }
    },
    [
      attachToTerminal,
      channelFunc,
      command,
      autoexec,
      terminalRef,
      handleLinkClick,
    ],
  );

  const initConnect = useCallback(async () => {
    const pid = (await window.electron?.ipcRenderer.invokeMessage(
      IpcMainKey.TerminalCreate,
      [path, env],
    )) as unknown as number;
    registerXterm(pid);
    return;
  }, [env, path, registerXterm]);

  const destoryTerm = useCallback(() => {
    // 删除基于 pid 的上下文句柄，避免泄漏（之前误用 projectId）
    const pid = pidRef.current;
    if (pid && window.terminalHandle?.[pid]) {
      delete window.terminalHandle[pid];
    }
    // info 移除 IPC 数据监听器，避免泄漏（xterm 已 dispose 后仍在监听会写入报错）
    if (ipcDataListenerRef.current) {
      window.electron?.ipcRenderer.off(
        ipcChannelRef.current ?? '',
        ipcDataListenerRef.current,
      );
      ipcDataListenerRef.current = null;
      ipcChannelRef.current = null;
    }
    // info 移除窗口 resize 监听器，避免泄漏与全局覆盖
    if (resizeHandlerRef.current) {
      window.removeEventListener('resize', resizeHandlerRef.current);
      resizeHandlerRef.current = null;
    }
    if (xterm.current) {
      xterm.current.dispose();
      xterm.current = null;
    }
    if (fitAddon.current) {
      fitAddon.current.dispose();
      fitAddon.current = null;
    }
    if (channels.current) {
      window.electron?.ipcRenderer.sendMessage(channels.current[3]);
      channels.current = null;
    }
  }, []);

  // 触发搜索
  const handleSearchNext = useCallback(
    (query: string) => {
      if (!query) return;
      findNext(query);
    },
    [findNext],
  );

  const handleSearchPrev = useCallback(
    (query: string) => {
      if (!query) return;
      findPrev(query);
    },
    [findPrev],
  );

  useEffect(() => {
    initConnect();
    return () => {
      destoryTerm();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (fitAddon.current) {
      safeFit(fitAddon.current);

      setTimeout(() => {
        if (fitAddon.current) {
          safeFit(fitAddon.current);
        }
      }, 600);
    }
  }, [wnapp?.dim, wnapp?.z, wnapp?.size, contentWidth, contentHeight]);

  const handleContextMenu = useCallback(
    (e: React.MouseEvent<HTMLDivElement, MouseEvent>) => {
      if (!projectId) {
        return;
      }

      e.stopPropagation();

      e.preventDefault();

      const dataMenu = e.currentTarget.dataset.menu as string;

      const data = {
        top: e.clientY,
        left: e.clientX,
        menu: dataMenu,
        attr: (e.target as HTMLDivElement).attributes,
        dataset: (e.target as HTMLDivElement).dataset,
        projectId,
        params: {
          pid: pidRef.current,
          // info 应用内终端标识（切换编码 CLI 时用于重启会话）
          terminalId: id,
        },
      };

      dispatch({
        type: 'MENUSHOW',
        payload: data,
      });
    },
    [dispatch, id, projectId],
  );

  // 切换逻辑由 Hook 提供

  return (
    <Wrapper
      data-menu="terminal"
      onContextMenu={handleContextMenu}
      className="term"
      id={`terminal${id}`}
      ref={containerRef}
    >
      {enableSearch && searchVisibleMemo ? (
        <TerminalSearchOverlay
          visible={searchVisibleMemo}
          onClose={closeSearch}
          onSubmitNext={(keyword) => handleSearchNext(keyword)}
          onSubmitPrev={(keyword) => handleSearchPrev(keyword)}
          onToggleCase={handleToggleCase}
          onToggleCaseSearch={(q) => toggleCaseAndSearch(q)}
          onToggleWhole={handleToggleWhole}
          onToggleWholeSearch={(q) => toggleWholeAndSearch(q)}
          onToggleRegex={handleToggleRegex}
          onToggleRegexSearch={(q) => toggleRegexAndSearch(q)}
          options={searchOptions}
          resultIndex={resultIndex}
          resultCount={resultCount}
        />
      ) : null}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  position: relative;
  background: ${Color.BackgroundPrimary};
  &::selection {
    color: #333;
    background-color: #fff;
  }

  .xterm {
    height: 100%;
  }
`;
