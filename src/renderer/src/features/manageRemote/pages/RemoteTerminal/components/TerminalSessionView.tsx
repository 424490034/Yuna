import { memo, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { ImageAddon } from '@xterm/addon-image';
import { ProgressAddon } from '@xterm/addon-progress';
import { Unicode11Addon } from '@xterm/addon-unicode11';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { FitAddon } from '@xterm/addon-fit';
import { ITerminalOptions, Terminal } from '@xterm/xterm';
import { WebglAddon } from '@xterm/addon-webgl';
import '@xterm/xterm/css/xterm.css';
import { Color } from '../../../../../styles/Color';

/** socket 会话能力（由父组件注入） */
export type TerminalSocketSessionApi = {
  /** 创建会话 */
  createSession: (params: { cwd?: string; cols: number; rows: number }) => Promise<string>;
  /** 附着会话（回放快照） */
  attachSession: (sessionId: string) => void;
  /** 分离会话 */
  detachSession: (sessionId: string) => void;
  /** 写入输入 */
  writeSession: (sessionId: string, data: string) => void;
  /** 调整尺寸 */
  resizeSession: (sessionId: string, cols: number, rows: number) => void;
  /** 注册输出监听，返回取消函数 */
  onOutput: (cb: (sessionId: string, data: string) => void) => () => void;
  /** 注册退出监听，返回取消函数 */
  onExit: (cb: (sessionId: string, exitCode: number) => void) => () => void;
};

/** 终端会话视图属性 */
interface TerminalSessionViewProps {
  sessionId?: string;
  path?: string;
  contentWidth?: number;
  contentHeight?: number;
  sessionVersion?: number;
  /** socket 会话能力 */
  socketApi: TerminalSocketSessionApi;
  /** 会话就绪回调（上传 sessionId 到 Pane） */
  onSessionReady?: (sessionId: string) => void;
  /** 会话退出后请求重启（10s 延迟自动触发） */
  onRestartRequest?: () => void;
}

/** 终端基础配置（复刻 terminalIntegration） */
const termOptions: ITerminalOptions = {
  fontSize: 13,
  fontFamily: "'Cascadia Code', 'Consolas', 'Courier New', monospace",
  theme: {
    foreground: '#ffffff',
    // info 必须使用不透明背景：透明背景(alpha<1)会触发 xterm WebGL 渲染器滚动残留/重影（xtermjs#5847）
    // info 取色与主终端 components/Terminal 的 #0c0c0c 保持一致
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
  cursorBlink: true,
  cursorStyle: 'bar',
  cursorWidth: 7,
  allowProposedApi: true,
};

/** 安全调用 FitAddon.fit()（防止 dimensions 未就绪时报错） */
const safeFit = (addon: FitAddon): void => {
  try {
    addon.fit();
  } catch {
    requestAnimationFrame(() => {
      try {
        addon.fit();
      } catch {
        // 忽略二次失败
      }
    });
  }
};

/** 终端会话视图（socket.io 通信版） */
export const TerminalSessionView = memo<TerminalSessionViewProps>(
  ({
    sessionId,
    path,
    contentWidth,
    contentHeight,
    sessionVersion,
    socketApi,
    onSessionReady,
    onRestartRequest,
  }) => {
    // 终端容器引用
    const containerRef = useRef<HTMLDivElement | null>(null);
    // xterm 实例引用
    const terminalRef = useRef<Terminal | null>(null);
    // 终端适配插件引用
    const fitAddonRef = useRef<FitAddon | null>(null);
    // 重启定时器引用
    const restartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    // 当前会话 ID 引用
    const currentSessionIdRef = useRef<string | null>(null);
    // 会话就绪回调引用
    const onSessionReadyRef = useRef(onSessionReady);
    // 重启请求回调引用
    const onRestartRequestRef = useRef(onRestartRequest);
    // socket API 引用
    const socketApiRef = useRef(socketApi);
    // 初始会话 ID 引用
    const initialSessionIdRef = useRef(sessionId);
    // 初始终端路径引用
    const initialPathRef = useRef(path);
    // 会话版本引用
    const sessionVersionRef = useRef(sessionVersion);

    onSessionReadyRef.current = onSessionReady;
    onRestartRequestRef.current = onRestartRequest;
    socketApiRef.current = socketApi;

    if (sessionVersionRef.current !== sessionVersion) {
      initialSessionIdRef.current = sessionId;
      initialPathRef.current = path;
      sessionVersionRef.current = sessionVersion;
    }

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
      terminal.loadAddon(new ClipboardAddon());
      terminal.loadAddon(new ImageAddon());
      terminal.loadAddon(new ProgressAddon());
      const unicode11Addon = new Unicode11Addon();
      unicode11Addon.activate(terminal);
      // info 显式切到 Unicode 11：activate 仅注册宽度 provider；不切版本则 CJK/emoji 宽度
      // info 仍按 v6 计算，与 agent TUI（opencode/claude code 等）的 v11 列定位不一致，
      // info 差分重绘时行边缘出现旧帧残留碎片
      terminal.unicode.activeVersion = '11';
      // 网页链接插件：浏览器原生打开（无 Electron API）
      terminal.loadAddon(
        new WebLinksAddon((_event, uri) => {
          window.open(uri, '_blank', 'noopener,noreferrer');
        }),
      );

      /** 通过 socket 写入会话 */
      const socketWrite = (sid: string, data: string) => {
        socketApiRef.current.writeSession(sid, data);
      };

      const handleCopy = () => {
        const selection = terminal.getSelection();
        if (selection) {
          // 安全上下文（https/localhost）可直接使用 Clipboard API
          if (navigator.clipboard?.writeText) {
            void navigator.clipboard.writeText(selection);
          } else {
            // 非安全上下文（局域网 http）navigator.clipboard 不可用，降级为 execCommand 复制
            try {
              const textarea = document.createElement('textarea');
              textarea.value = selection;
              textarea.style.position = 'fixed';
              textarea.style.opacity = '0';
              document.body.appendChild(textarea);
              textarea.select();
              document.execCommand('copy');
              document.body.removeChild(textarea);
            } catch {
              // 降级复制失败时静默忽略，避免崩溃
            }
          }
          terminal.clearSelection();
          return true;
        }
        return false;
      };

      const handlePaste = async () => {
        // 非安全上下文（局域网 http）navigator.clipboard 不可用，无法读取剪贴板，静默跳过
        if (!navigator.clipboard?.readText) {
          return;
        }
        const text = await navigator.clipboard.readText();
        const currentSessionId = currentSessionIdRef.current;
        if (!text || !currentSessionId) {
          return;
        }
        socketWrite(currentSessionId, text);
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
        event.preventDefault();
        void handlePaste();
      };

      container.addEventListener('copy', handleCopyEvent);
      container.addEventListener('paste', handlePasteEvent);
      terminal.attachCustomKeyEventHandler(handleKeyDown);

      terminal.onData((data) => {
        const currentSessionId = currentSessionIdRef.current;
        if (!currentSessionId) {
          return;
        }
        socketWrite(currentSessionId, data);
      });

      terminalRef.current = terminal;
      fitAddonRef.current = fitAddon;

      const resizeCurrentSession = () => {
        const currentSessionId = currentSessionIdRef.current;
        if (!currentSessionId) {
          return;
        }
        safeFit(fitAddon);
        socketApiRef.current.resizeSession(
          currentSessionId,
          terminal.cols,
          terminal.rows,
        );
      };

      const initSession = async () => {
        const initialSessionId = initialSessionIdRef.current;

        let newSessionId: string | undefined;
        try {
          if (initialSessionId) {
            await socketApiRef.current.attachSession(initialSessionId);
            newSessionId = initialSessionId;
          } else {
            newSessionId = await socketApiRef.current.createSession({
              cwd: initialPathRef.current,
              cols: terminal.cols,
              rows: terminal.rows,
            });
          }
        } catch (error) {
          // 创建/附着失败时在终端区域展示错误信息
          const message = error instanceof Error ? error.message : String(error);
          terminal.write(`\r\n[无法连接远程终端服务：${message}]\r\n`);
          return;
        }

        if (!newSessionId) {
          return;
        }
        if (!isActive) {
          socketApiRef.current.detachSession(newSessionId);
          return;
        }

        currentSessionIdRef.current = newSessionId;
        onSessionReadyRef.current?.(newSessionId);
        resizeCurrentSession();
      };

      void initSession();

      // 监听输出与退出
      const removeOutput = socketApiRef.current.onOutput((sid, data) => {
        if (sid !== currentSessionIdRef.current) {
          return;
        }
        terminal.write(data);
      });
      const removeExit = socketApiRef.current.onExit((sid, exitCode) => {
        if (sid !== currentSessionIdRef.current) {
          return;
        }
        terminal.write(`\r\n[进程已退出，退出码：${exitCode}]\r\n`);
        currentSessionIdRef.current = null;
        // 10s 后自动重启终端（由父组件创建新会话）
        restartTimerRef.current = setTimeout(() => {
          onRestartRequestRef.current?.();
        }, 10000);
      });

      return () => {
        isActive = false;

        if (restartTimerRef.current !== null) {
          clearTimeout(restartTimerRef.current);
          restartTimerRef.current = null;
        }

        const currentSessionId = currentSessionIdRef.current;
        if (currentSessionId) {
          socketApiRef.current.detachSession(currentSessionId);
        }

        container.removeEventListener('copy', handleCopyEvent);
        container.removeEventListener('paste', handlePasteEvent);
        removeOutput();
        removeExit();
        terminal.dispose();
        fitAddon.dispose();
        terminalRef.current = null;
        fitAddonRef.current = null;
        currentSessionIdRef.current = null;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    useEffect(() => {
      const currentSessionId = currentSessionIdRef.current;
      const fitAddon = fitAddonRef.current;
      const terminal = terminalRef.current;

      if (!currentSessionId || !fitAddon || !terminal) {
        return;
      }

      safeFit(fitAddon);
      socketApiRef.current.resizeSession(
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
