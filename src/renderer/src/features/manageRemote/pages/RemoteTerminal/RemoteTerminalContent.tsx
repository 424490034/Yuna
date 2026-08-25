import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RGL from 'react-grid-layout';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { TerminalTitleBar } from './components/TerminalTitleBar';
import { TerminalTabLayout } from './components/TerminalTabLayout';
import { TerminalGridLayout } from './components/TerminalGridLayout';
import type { TerminalSocketSessionApi } from './components/TerminalSessionView';
import type {
  TerminalIntegrationLayoutMode,
  TerminalPaneInfo,
} from './types/terminalPane';
import {
  createDefaultTerminalPane,
  createEvenGridLayout,
  createNextTerminalPane,
} from './utils/terminalPane';
import { useWsConnection } from './hooks/useWsConnection';
import { useRemoteTerminalSession } from './hooks/useRemoteTerminalSession';
import { useTerminalContextMenu } from './hooks/useTerminalContextMenu';

/** WS token 类错误码（刷新令牌后自愈重试） */
const WS_TOKEN_ERRORS = ['TOKEN_REQUIRED', 'TOKEN_INVALID', 'TOKEN_EXPIRED', 'TOKEN_STALE'];

/** 判断是否为 WS token 类错误 */
const isWsTokenError = (error: unknown): boolean =>
  error instanceof Error && WS_TOKEN_ERRORS.includes(error.message);

/** 远程终端内容组件（状态管理 + socket 桥接） */
export const RemoteTerminalContent = (props: {
  initialParams?: Record<string, unknown>;
}) => {
  // socket.io 连接（携带 WS token）
  const { socketRef, connected, refreshWsToken } = useWsConnection();
  // 会话能力（create/write/resize/close + 事件订阅）
  const sessionApi = useRemoteTerminalSession(socketRef.current);
  // 内容区右键菜单（编码 CLI 写入当前激活会话）
  const { handleTerminalContextMenu } = useTerminalContextMenu();

  // 终端布局模式
  const [layoutMode, setLayoutMode] = useState<TerminalIntegrationLayoutMode>('tab');

  // 初始工作目录（来自打开参数，如 path）
  const initialPath = useMemo(
    () => (typeof props.initialParams?.path === 'string' ? props.initialParams.path : undefined),
    [props.initialParams],
  );

  // 终端 Pane 列表
  const [panes, setPanes] = useState<TerminalPaneInfo[]>(() => [
    createDefaultTerminalPane({ path: initialPath }),
  ]);

  // 当前激活 Pane ID
  const [activePaneId, setActivePaneId] = useState(() => panes[0].id);

  // Grid 布局配置
  const [gridLayout, setGridLayout] = useState<RGL.Layout[]>(() =>
    createEvenGridLayout(panes),
  );

  // Grid 模式高亮 Pane ID
  const [highlightedPaneId, setHighlightedPaneId] = useState<string>();

  // 终端内容区域尺寸
  const { width, height, ref } = useResizeDetector();

  // 会话 API 引用（避免 useRemoteTerminalSession 每次重渲染返回新函数导致子组件重挂）
  const sessionApiRef = useRef(sessionApi);
  sessionApiRef.current = sessionApi;
  // 令牌刷新方法引用（供 useMemo 内稳定调用）
  const refreshWsTokenRef = useRef(refreshWsToken);
  refreshWsTokenRef.current = refreshWsToken;

  /** 组装 socket 会话能力（注入 TerminalSessionView） */
  const socketApi = useMemo<TerminalSocketSessionApi>(
    () => ({
      // 创建会话：WS token 失效时刷新令牌并重试一次，自愈恢复终端连接
      createSession: async (params) => {
        try {
          return await sessionApiRef.current.createSession(params);
        } catch (error) {
          if (isWsTokenError(error)) {
            const refreshed = await refreshWsTokenRef.current();
            if (refreshed) {
              return await sessionApiRef.current.createSession(params);
            }
          }
          throw error;
        }
      },
      attachSession: (sessionId) => sessionApiRef.current.attachSession(sessionId),
      detachSession: (sessionId) => sessionApiRef.current.detachSession(sessionId),
      writeSession: (sessionId, data) => sessionApiRef.current.writeSession(sessionId, data),
      resizeSession: (sessionId, cols, rows) =>
        sessionApiRef.current.resizeSession(sessionId, cols, rows),
      onOutput: (cb) => {
        sessionApiRef.current.registerOnOutput(cb);
        return () => {
          // 无返回值订阅，卸载由 hook 统一清理
        };
      },
      onExit: (cb) => {
        sessionApiRef.current.registerOnExit(cb);
        return () => {
          // 无返回值订阅，卸载由 hook 统一清理
        };
      },
    }),
    [],
  );

  // 处理布局模式切换
  const handleLayoutModeChange = useCallback((mode: TerminalIntegrationLayoutMode) => {
    setLayoutMode(mode);
  }, []);

  // 处理标题栏 Pane 标签点击
  const handlePaneTabClick = useCallback((paneId: string) => {
    setActivePaneId(paneId);
    setHighlightedPaneId(undefined);
    window.requestAnimationFrame(() => {
      setHighlightedPaneId(paneId);
    });
  }, []);

  // 处理新增终端 Pane
  const handleAddPane = useCallback(() => {
    setPanes((prevPanes) => {
      const nextPane = createNextTerminalPane(prevPanes.length + 1);
      const nextPanes = [...prevPanes, nextPane];

      setActivePaneId(nextPane.id);
      setGridLayout(createEvenGridLayout(nextPanes));

      return nextPanes;
    });
  }, []);

  // 处理 Grid 布局变更
  const handleGridLayoutChange = useCallback((layout: RGL.Layout[]) => {
    setGridLayout(layout);
  }, []);

  // 处理终端会话就绪
  const handleSessionReady = useCallback((paneId: string, sessionId: string) => {
    setPanes((prevPanes) =>
      prevPanes.map((pane) => {
        if (pane.id !== paneId || pane.sessionId === sessionId) {
          return pane;
        }

        return {
          ...pane,
          sessionId,
        };
      }),
    );
  }, []);

  // 处理关闭终端 Pane
  const handleClosePane = useCallback((paneId: string) => {
    setPanes((prevPanes) => {
      if (prevPanes.length <= 1) {
        return prevPanes;
      }

      const targetPane = prevPanes.find((pane) => pane.id === paneId);
      const nextPanes = prevPanes.filter((pane) => pane.id !== paneId);

      if (targetPane?.sessionId) {
        sessionApiRef.current.closeSession(targetPane.sessionId);
      }

      setGridLayout(createEvenGridLayout(nextPanes));
      setActivePaneId((currentActivePaneId) => {
        if (currentActivePaneId !== paneId) {
          return currentActivePaneId;
        }

        return nextPanes[0].id;
      });

      return nextPanes;
    });
  }, []);

  // 处理终端会话重启（10s 延迟自动触发）
  const handleRestartPane = useCallback(
    (paneId: string) => {
      // 关闭旧会话
      const targetPane = panes.find((pane) => pane.id === paneId);

      if (targetPane?.sessionId) {
        sessionApiRef.current.closeSession(targetPane.sessionId);
      }

      // 重置 pane 状态（清空 sessionId，递增 sessionVersion 触发 TerminalSessionView 重挂）
      setPanes((prevPanes) =>
        prevPanes.map((pane) => {
          if (pane.id !== paneId) {
            return pane;
          }

          return {
            ...pane,
            sessionId: undefined,
            sessionVersion: (pane.sessionVersion || 0) + 1,
          };
        }),
      );
    },
    [panes],
  );

  // 高亮 Pane 自动清除
  useEffect(() => {
    if (!highlightedPaneId) {
      return undefined;
    }
    const timer = window.setTimeout(() => {
      setHighlightedPaneId(undefined);
    }, 900);
    return () => {
      window.clearTimeout(timer);
    };
  }, [highlightedPaneId]);

  return (
    <TerminalWrapper>
      <TerminalTitleBar
        layoutMode={layoutMode}
        panes={panes}
        activePaneId={activePaneId}
        highlightedPaneId={highlightedPaneId}
        onActivePaneChange={handlePaneTabClick}
        onClosePane={handleClosePane}
        onLayoutModeChange={handleLayoutModeChange}
        onAddPane={handleAddPane}
      />
      <TerminalContent ref={ref}>
        {connected && (layoutMode === 'tab' ? (
          <TerminalTabLayout
            panes={panes}
            activePaneId={activePaneId}
            contentWidth={width}
            contentHeight={height}
            socketApi={socketApi}
            onSessionReady={handleSessionReady}
            onClosePane={handleClosePane}
            onOpenPaneInNewWindow={handleAddPane}
            onTerminalContextMenu={handleTerminalContextMenu}
            onRestartRequest={() => handleRestartPane(activePaneId)}
          />
        ) : (
          <TerminalGridLayout
            panes={panes}
            gridLayout={gridLayout}
            contentWidth={width}
            contentHeight={height}
            highlightedPaneId={highlightedPaneId}
            socketApi={socketApi}
            onGridLayoutChange={handleGridLayoutChange}
            onSessionReady={handleSessionReady}
            onClosePane={handleClosePane}
            onAddPane={handleAddPane}
            onTerminalContextMenu={handleTerminalContextMenu}
            onRestartRequest={handleRestartPane}
          />
        ))}
      </TerminalContent>
      {!connected ? (
        <ConnectionBanner>正在连接远程终端服务…</ConnectionBanner>
      ) : null}
    </TerminalWrapper>
  );
};

// 终端页面容器
const TerminalWrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--background-primary);
`;

// 终端内容区域
const TerminalContent = styled.div`
  flex: 1;
  display: flex;
  min-height: 0;
  box-sizing: border-box;
  padding: 0 0 8px;
  overflow: hidden;
  background-color: #0c0c0c;
`;

// 连接状态横幅
const ConnectionBanner = styled.div`
  position: absolute;
  top: 8px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 100;
  padding: 4px 12px;
  border-radius: 6px;
  font-size: 12px;
  color: #ffffff;
  background-color: rgba(255, 170, 0, 0.85);
`;
