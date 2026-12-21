import React, { memo, useEffect, useRef } from 'react';
import styled from 'styled-components';
import { ClipboardAddon } from '@xterm/addon-clipboard';
import { ImageAddon } from '@xterm/addon-image';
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
  // info 会话退出后请求重启
  onRestartRequest?: () => void;
}

// 终端基础配置
const termOptions: ITerminalOptions = {
  fontSize: 13,
  fontFamily: "'Cascadia Code', 'Consolas', 'Courier New', monospace",
  theme: {
    foreground: '#ffffff',
    // info 必须使用不透明背景：透明背景(alpha<1)会触发 xterm WebGL 渲染器滚动残留/重影（xtermjs#5847）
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
  // info 不设 convertEol（与全能终端一致）：agent TUI 的裸 LF 期望“下移保列”语义，
  // info 转成 CRLF 会列归零，擦除序列错位执行导致内容错位与残留碎片
  cursorBlink: true,
  cursorStyle: 'bar',
  cursorWidth: 7,
  allowProposedApi: true,
};

// info 安全调用 FitAddon.fit()（dimensions 未就绪时延迟重试）
const safeFit = (addon: FitAddon): void => {
  try {
    addon.fit();
  } catch {
    requestAnimationFrame(() => {
      try {
        addon.fit();
      } catch {
        // info 忽略二次失败
      }
    });
  }
};

// 终端会话视图（极简版：仅保留会话通信与核心渲染，增强插件暂停注入）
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

    // 适配插件引用
    const fitAddonRef = useRef<FitAddon | null>(null);

    // 剪贴板插件引用
    const clipboardAddonRef = useRef<ClipboardAddon | null>(null);

    // 图片显示插件引用
    const imageAddonRef = useRef<ImageAddon | null>(null);

    // 进度条插件引用
    const progressAddonRef = useRef<ProgressAddon | null>(null);

    // 序列化插件引用（AI 桥 getOutput 依赖）
    const serializeAddonRef = useRef<SerializeAddon | null>(null);

    // Unicode 11 支持插件引用
    const unicode11AddonRef = useRef<Unicode11Addon | null>(null);

    // 网页链接插件引用
    const webLinksAddonRef = useRef<WebLinksAddon | null>(null);

    // 重启定时器引用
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

    // 初始指令自动执行引用
    const initialAutoExecRef = useRef(autoExec);

    // 会话版本引用
    const sessionVersionRef = useRef(sessionVersion);

    // 终端输入锁定状态（AI 操作终端时阻止用户输入）
    const inputLockedRef = useRef(false);

    // 终端就绪回调引用
    const onTerminalReadyRef = useRef(onTerminalReady);

    // 重启请求回调引用
    const onRestartRequestRef = useRef(onRestartRequest);

    // 已下发 pty 的会话尺寸（同尺寸不重复下发，避免触发 conpty 缓冲重放）
    const lastSentSizeRef = useRef<{ cols: number; rows: number } | null>(null);

    // pty 尺寸下发防抖定时器（拖拽期间合并为停顿后一次）
    const resizeDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    onSessionReadyRef.current = onSessionReady;
    onTerminalReadyRef.current = onTerminalReady;
    onRestartRequestRef.current = onRestartRequest;

    if (sessionVersionRef.current !== sessionVersion) {
      initialSessionIdRef.current = sessionId;
      initialPathRef.current = path;
      initialOrderRef.current = order;
      initialAutoExecRef.current = autoExec;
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
      // info 字体运行时显式赋值：仅构造传参时样式未注入 DOM，
      // info 非等宽字体渲染导致 cell 宽度与字符绘制失配、TUI 内容错位
      terminal.options.fontFamily = termOptions.fontFamily;
      terminal.options.fontSize = termOptions.fontSize;
      // info WebGL 渲染器：矢量绘制跨 cell 无缝；上下文丢失时回退默认渲染器
      try {
        const webglAddon = new WebglAddon();
        webglAddon.onContextLoss(() => {
          webglAddon.dispose();
        });
        terminal.loadAddon(webglAddon);
      } catch {
        // info WebGL2 不可用时保持默认渲染器
      }
      // info 序列化插件：AI 桥读取终端缓冲区内容
      serializeAddonRef.current = new SerializeAddon();
      terminal.loadAddon(serializeAddonRef.current);

      // info 剪贴板插件：终端内复制粘贴集成
      clipboardAddonRef.current = new ClipboardAddon();
      terminal.loadAddon(clipboardAddonRef.current);

      // info 图片显示插件：支持终端内 sixel/kitty 图形协议
      imageAddonRef.current = new ImageAddon();
      terminal.loadAddon(imageAddonRef.current);

      // info 进度条插件：Windows conpty 进度上报（OSC 9;4）
      progressAddonRef.current = new ProgressAddon();
      terminal.loadAddon(progressAddonRef.current);

      // info Unicode 11 宽字符标准：CJK/emoji 宽度按该标准计算，保证 agent TUI 的列定位
      // info （activate 仅注册 provider，需显式切 activeVersion 才生效）
      unicode11AddonRef.current = new Unicode11Addon();
      unicode11AddonRef.current.activate(terminal);
      terminal.unicode.activeVersion = '11';

      // info 网页链接插件：点击链接在浏览器中打开
      webLinksAddonRef.current = new WebLinksAddon((_event, uri) => {
        window.electron?.desktopApp.openInBrowser(uri);
      });
      terminal.loadAddon(webLinksAddonRef.current);

      // info 向当前会话写入数据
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

      // info 复制选中文本
      const handleCopy = () => {
        const selection = terminal.getSelection();

        if (selection) {
          window.electron?.clipboard.writeText(selection);
          terminal.clearSelection();
          return true;
        }

        return false;
      };

      // info 粘贴剪贴板文本到会话
      const handlePaste = async () => {
        const text = await window.electron?.clipboard.getLatestText();

        if (text) {
          writeCurrentSession(text);
        }
      };

      // info 自定义按键处理（Ctrl+C 复制 / Ctrl+V 交给 paste 事件）
      const handleKeyDown = (event: KeyboardEvent) => {
        if (!event.ctrlKey && !event.metaKey) {
          return true;
        }

        const key = event.key.toLowerCase();

        if (key === 'c') {
          return !handleCopy();
        }

        if (key === 'v') {
          return false;
        }

        return true;
      };

      // info 复制事件处理
      const handleCopyEvent = (event: ClipboardEvent) => {
        if (handleCopy()) {
          event.preventDefault();
        }
      };

      // info 粘贴事件处理
      const handlePasteEvent = (event: ClipboardEvent) => {
        event.preventDefault();
        void handlePaste();
      };

      container.addEventListener('copy', handleCopyEvent);
      container.addEventListener('paste', handlePasteEvent);
      terminal.attachCustomKeyEventHandler(handleKeyDown);

      // info 用户输入写入会话（AI 锁定期间拦截）
      terminal.onData((data) => {
        if (inputLockedRef.current) {
          return;
        }

        writeCurrentSession(data);
      });

      terminalRef.current = terminal;
      fitAddonRef.current = fitAddon;

      // info 向 pty 下发会话尺寸（防抖 + 同尺寸去重）
      const resizeCurrentSession = () => {
        const currentSessionId = currentSessionIdRef.current;

        if (!currentSessionId) {
          return;
        }

        safeFit(fitAddon);
        // info 无效尺寸不下发
        if (terminal.cols <= 0 || terminal.rows <= 0) {
          return;
        }
        // info 同尺寸不下发：conpty 对同尺寸 resize 同样触发缓冲重放
        const last = lastSentSizeRef.current;
        if (last && last.cols === terminal.cols && last.rows === terminal.rows) {
          return;
        }
        // info 本地网格立即适配，pty 尺寸停顿后一次性下发
        if (resizeDebounceRef.current) {
          clearTimeout(resizeDebounceRef.current);
        }
        resizeDebounceRef.current = setTimeout(() => {
          resizeDebounceRef.current = null;
          lastSentSizeRef.current = {
            cols: terminal.cols,
            rows: terminal.rows,
          };
          void window.electron?.terminalIntegration.resizeSession(
            currentSessionId,
            terminal.cols,
            terminal.rows,
          );
        }, 250);
      };

      // info 初始化会话
      const initSession = async () => {
        const initialSessionId = initialSessionIdRef.current;
        // info 是否为新建会话（非重连已有会话）
        const isFreshSession = !initialSessionId;

        // info 新建会话前等待布局稳定（连续两帧尺寸一致）：spawn 即终态尺寸，
        // info 避免 conpty 对启动后 resize 下发尺寸序列并重放缓冲产生行边缘残留
        if (isFreshSession) {
          safeFit(fitAddon);
          let lastCols = terminal.cols;
          let lastRows = terminal.rows;
          let stableFrames = lastCols > 0 && lastRows > 0 ? 1 : 0;
          // info 最多等 60 帧：布局动画/容器挂载通常在前几帧完成
          for (let i = 0; i < 60 && stableFrames < 2; i++) {
            await new Promise((r) => window.requestAnimationFrame(r));
            if (!isActive) {
              return;
            }
            safeFit(fitAddon);
            if (terminal.cols === lastCols && terminal.rows === lastRows) {
              stableFrames++;
            } else {
              stableFrames = 1;
              lastCols = terminal.cols;
              lastRows = terminal.rows;
            }
          }
          if (!isActive) {
            return;
          }
        }

        const snapshot = initialSessionId
          ? await window.electron?.terminalIntegration.attachSession(
              initialSessionId,
            )
          : await window.electron?.terminalIntegration.createSession({
              cwd: initialPathRef.current,
              cols: terminal.cols,
              rows: terminal.rows,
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

        // info 记录 spawn 时的下发尺寸
        lastSentSizeRef.current = { cols: terminal.cols, rows: terminal.rows };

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

        // info 仅新建会话时执行初始指令，重连时跳过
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

      // info 订阅会话输出写入终端
      const removeOutputListener =
        window.electron?.terminalIntegration.onSessionOutput(
          (payload: TerminalSessionOutputEvent) => {
            if (payload.sessionId !== currentSessionIdRef.current) {
              return;
            }

            terminal.write(payload.data);
          },
        );

      // info 订阅会话退出事件（提示 + 延迟自动重启）
      const removeExitListener =
        window.electron?.terminalIntegration.onSessionExit(
          (payload: TerminalSessionExitEvent) => {
            if (payload.sessionId !== currentSessionIdRef.current) {
              return;
            }

            terminal.write(`\r\n[进程已退出，退出码：${payload.exitCode}]\r\n`);
            currentSessionIdRef.current = null;
            inputLockedRef.current = false;

            restartTimerRef.current = setTimeout(() => {
              onRestartRequestRef.current?.();
            }, 10000);
          },
        );

      return () => {
        isActive = false;

        // info 清理重启定时器
        if (restartTimerRef.current !== null) {
          clearTimeout(restartTimerRef.current);
          restartTimerRef.current = null;
        }

        // info 清理未触发的尺寸防抖下发
        if (resizeDebounceRef.current) {
          clearTimeout(resizeDebounceRef.current);
          resizeDebounceRef.current = null;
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

    // info 布局尺寸变化时重新适配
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
