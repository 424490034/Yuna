import React, { memo, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { ImageAddon } from '@xterm/addon-image';
import { LigaturesAddon } from '@xterm/addon-ligatures';
import { ProgressAddon } from '@xterm/addon-progress';
import { SerializeAddon } from '@xterm/addon-serialize';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { FitAddon } from '@xterm/addon-fit';
import { ITerminalOptions, Terminal } from '@xterm/xterm';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import { Color } from '../../../styles/Color';
import type {
  TerminalSessionExitEvent,
  TerminalSessionOutputEvent,
} from '../../../../preload';
import type { TerminalReadyHandle } from '../../../components/Terminal';

// 终端会话视图属性
interface TerminalSessionViewProps {
  sessionId?: string;
  path?: string;
  order?: string;
  autoExec?: boolean;
  contentWidth?: number;
  contentHeight?: number;
  sessionVersion?: number;
  onSessionReady?: (sessionId: string) => void;
  // info AI 终端就绪回调
  onTerminalReady?: (handle: TerminalReadyHandle) => void;
  // info 会话退出后请求重启（3s 延迟自动触发，无参调用，由父组件注入 paneId）
  onRestartRequest?: () => void;
}

// 终端基础配置
const termOptions: ITerminalOptions = {
  fontSize: 13,
  theme: {
    foreground: '#ffffff',
    background: 'rgba(0,0,0,0)',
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
  convertEol: true,
  cursorBlink: true,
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

// 终端会话视图
export const TerminalSessionView = memo<TerminalSessionViewProps>(
  ({
    sessionId,
    path,
    order,
    autoExec,
    contentWidth,
    contentHeight,
    sessionVersion,
    onSessionReady,
    onTerminalReady,
    onRestartRequest,
  }) => {
    // 终端容器引用
    const containerRef = useRef<HTMLDivElement | null>(null);

    // xterm 实例引用
    const terminalRef = useRef<Terminal | null>(null);

    // 终端适配插件引用
    const fitAddonRef = useRef<FitAddon | null>(null);

    // 剪贴板插件引用
    const clipboardAddonRef = useRef<ClipboardAddon | null>(null);

    // 图片显示插件引用
    const imageAddonRef = useRef<ImageAddon | null>(null);

    // 字体连字插件引用
    const ligaturesAddonRef = useRef<LigaturesAddon | null>(null);

    // 进度条插件引用
    const progressAddonRef = useRef<ProgressAddon | null>(null);

    // 序列化插件引用
    const serializeAddonRef = useRef<SerializeAddon | null>(null);

    // Unicode 11 支持插件引用
    const unicode11AddonRef = useRef<Unicode11Addon | null>(null);

    // 网页链接插件引用
    const webLinksAddonRef = useRef<WebLinksAddon | null>(null);

    // info 重启定时器引用
    const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // 当前会话 ID 引用
    const currentSessionIdRef = useRef<string | null>(null);

    // 最新会话就绪回调引用
    const onSessionReadyRef = useRef(onSessionReady);

    // 初始会话 ID 引用
    const initialSessionIdRef = useRef(sessionId);

    // 初始终端路径引用
    const initialPathRef = useRef(path);

    // 初始终端指令引用
    const initialOrderRef = useRef(order);

    // 初始终端指令自动执行引用
    const initialAutoExecRef = useRef(autoExec);

    // 会话版本引用
    const sessionVersionRef = useRef(sessionVersion);

    // info 终端输入锁定状态（AI 操作终端时阻止用户输入）
    const inputLockedRef = useRef(false);

    // info 终端就绪回调引用
    const onTerminalReadyRef = useRef(onTerminalReady);
    onTerminalReadyRef.current = onTerminalReady;

    // info 重启请求回调引用
    const onRestartRequestRef = useRef(onRestartRequest);
    onRestartRequestRef.current = onRestartRequest;

    if (sessionVersionRef.current !== sessionVersion) {
      initialSessionIdRef.current = sessionId;
      initialPathRef.current = path;
      initialOrderRef.current = order;
      initialAutoExecRef.current = autoExec;
      sessionVersionRef.current = sessionVersion;
    }

    onSessionReadyRef.current = onSessionReady;

    useEffect(() => {
      if (terminalRef.current) {
        return undefined;
      }

      let isActive = true;
      const terminal = new Terminal(termOptions);
      const fitAddon = new FitAddon();
      const container = containerRef.current;

      if (!container) {
        return undefined;
      }

      terminal.loadAddon(fitAddon);
      terminal.open(container);
      terminal.loadAddon(new WebglAddon());

      // 加载剪贴板插件
      clipboardAddonRef.current = new ClipboardAddon();
      terminal.loadAddon(clipboardAddonRef.current);

      // 加载图片显示插件
      imageAddonRef.current = new ImageAddon();
      terminal.loadAddon(imageAddonRef.current);

      // 加载字体连字插件
      ligaturesAddonRef.current = new LigaturesAddon();
      terminal.loadAddon(ligaturesAddonRef.current);

      // 加载进度条插件
      progressAddonRef.current = new ProgressAddon();
      terminal.loadAddon(progressAddonRef.current);

      // 加载序列化插件
      serializeAddonRef.current = new SerializeAddon();
      terminal.loadAddon(serializeAddonRef.current);

      // 加载 Unicode 11 支持插件
      unicode11AddonRef.current = new Unicode11Addon();
      unicode11AddonRef.current.activate(terminal);

      // 加载网页链接插件，点击链接在浏览器中打开
      webLinksAddonRef.current = new WebLinksAddon((_event, uri) => {
        window.electron?.desktopApp.openInBrowser(uri);
      });
      terminal.loadAddon(webLinksAddonRef.current);

      const writeCurrentSession = (data: string) => {
        const currentSessionId = currentSessionIdRef.current;

        if (!currentSessionId) {
          return;
        }

        void window.electron?.terminalIntegration.writeSession(
          currentSessionId,
          data,
        );
      };

      const handleCopy = () => {
        const selection = terminal.getSelection();

        if (selection) {
          window.electron?.clipboard.writeText(selection);
          terminal.clearSelection();
          return true;
        }

        return false;
      };

      // 处理粘贴
      const handlePaste = () => {
        const text = window.electron?.clipboard.getLatestText();

        if (!text) {
          return;
        }

        writeCurrentSession(text);
      };

      const handleKeyDown = (event: KeyboardEvent) => {
        const isModifierPressed = event.ctrlKey || event.metaKey;
        const key = event.key.toLowerCase();

        if (!isModifierPressed) {
          return true;
        }

        if (key === 'c') {
          return !handleCopy();
        }

        // Ctrl+V 仅阻止 xterm 默认处理，由浏览器 paste 事件统一处理粘贴
        if (key === 'v') {
          return false;
        }

        return true;
      };

      const handleCopyEvent = (event: ClipboardEvent) => {
        if (handleCopy()) {
          event.preventDefault();
        }
      };

      const handlePasteEvent = (event: ClipboardEvent) => {
        handlePaste();
        event.preventDefault();
      };

      container.addEventListener('copy', handleCopyEvent);
      container.addEventListener('paste', handlePasteEvent);
      terminal.attachCustomKeyEventHandler(handleKeyDown);

      terminal.onData((data) => {
        // info AI 操作终端时锁定用户输入
        if (inputLockedRef.current) {
          return;
        }

        const currentSessionId = currentSessionIdRef.current;

        if (!currentSessionId) {
          return;
        }

        void window.electron?.terminalIntegration.writeSession(
          currentSessionId,
          data,
        );
      });

      terminalRef.current = terminal;
      fitAddonRef.current = fitAddon;

      const resizeCurrentSession = () => {
        const currentSessionId = currentSessionIdRef.current;

        if (!currentSessionId) {
          return;
        }

        safeFit(fitAddon);
        void window.electron?.terminalIntegration.resizeSession(
          currentSessionId,
          terminal.cols,
          terminal.rows,
        );
      };

      const initSession = async () => {
        const initialSessionId = initialSessionIdRef.current;

        // info 是否为新建会话（非重连已有会话）
        // info 仅新建会话时执行初始指令，避免切换 Grid 布局/Tab 导致组件重挂重连时重复执行指令
        const isFreshSession = !initialSessionId;

        const snapshot = initialSessionId
          ? await window.electron?.terminalIntegration.attachSession(
              initialSessionId,
            )
          : await window.electron?.terminalIntegration.createSession({
              cwd: initialPathRef.current,
            });

        if (!snapshot) {
          return;
        }

        if (!isActive) {
          void window.electron?.terminalIntegration.detachSession(
            snapshot.sessionId,
          );
          return;
        }

        currentSessionIdRef.current = snapshot.sessionId;
        onSessionReadyRef.current?.(snapshot.sessionId);

        // info 通知 AI IPC 桥终端已就绪
        if (onTerminalReadyRef.current) {
          onTerminalReadyRef.current({
            getOutput: () => {
              return serializeAddonRef.current?.serialize() ?? '';
            },
            writeCommand: (cmd: string) => {
              void window.electron?.terminalIntegration.writeSession(
                snapshot.sessionId,
                `${cmd}\r\n`,
              );
            },
            setInputLocked: (locked: boolean) => {
              inputLockedRef.current = locked;
            },
          });
        }

        if (snapshot.output) {
          terminal.write(snapshot.output);
        }

        resizeCurrentSession();

        // info 仅新建会话时执行初始指令；重连已有会话（切换布局/Tab 重挂）时不重复执行
        if (isFreshSession && initialOrderRef.current) {
          const nextOrder = initialAutoExecRef.current
            ? `${initialOrderRef.current}\r\n`
            : initialOrderRef.current;

          window.requestAnimationFrame(() => {
            void window.electron?.terminalIntegration.writeSession(
              snapshot.sessionId,
              nextOrder,
            );
          });
        }
      };

      void initSession();
      const removeOutputListener =
        window.electron?.terminalIntegration.onSessionOutput(
          (payload: TerminalSessionOutputEvent) => {
            if (payload.sessionId !== currentSessionIdRef.current) {
              return;
            }

            terminal.write(payload.data);
          },
        );
      const removeExitListener =
        window.electron?.terminalIntegration.onSessionExit(
          (payload: TerminalSessionExitEvent) => {
            if (payload.sessionId !== currentSessionIdRef.current) {
              return;
            }

            terminal.write(`\r\n[进程已退出，退出码：${payload.exitCode}]\r\n`);
            // info 清空会话引用，阻止 onData 继续发送输入到已失效的会话
            currentSessionIdRef.current = null;
            // info 重置输入锁定，防止 AI 锁定未解锁导致终端永久卡死
            inputLockedRef.current = false;

            // info 10s 后自动重启终端（由父组件创建新会话）
            restartTimerRef.current = setTimeout(() => {
              onRestartRequestRef.current?.();
            }, 10000);
          },
        );

      return () => {
        isActive = false;

        // info 清理重启定时器（组件卸载时取消 3s 自动重启）
        if (restartTimerRef.current !== null) {
          clearTimeout(restartTimerRef.current);
          restartTimerRef.current = null;
        }

        const currentSessionId = currentSessionIdRef.current;

        if (currentSessionId) {
          void window.electron?.terminalIntegration.detachSession(
            currentSessionId,
          );
        }

        container.removeEventListener('copy', handleCopyEvent);
        container.removeEventListener('paste', handlePasteEvent);
        removeOutputListener?.();
        removeExitListener?.();
        terminal.dispose();
        fitAddon.dispose();
        terminalRef.current = null;
        fitAddonRef.current = null;
        currentSessionIdRef.current = null;
      };
    }, []);

    useEffect(() => {
      const currentSessionId = currentSessionIdRef.current;
      const fitAddon = fitAddonRef.current;
      const terminal = terminalRef.current;

      if (!currentSessionId || !fitAddon || !terminal) {
        return;
      }

      safeFit(fitAddon);
      void window.electron?.terminalIntegration.resizeSession(
        currentSessionId,
        terminal.cols,
        terminal.rows,
      );
    }, [contentHeight, contentWidth]);

    return <TerminalViewWrapper ref={containerRef} />;
  },
);

TerminalSessionView.displayName = 'TerminalSessionView';

// 终端会话容器
const TerminalViewWrapper = styled.div`
  flex: 1;
  width: 100%;
  height: 100%;
  overflow: hidden;
  position: relative;
  background: ${Color.BackgroundPrimary};

  .xterm {
    height: 100%;
  }
`;
