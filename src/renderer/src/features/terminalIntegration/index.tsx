import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import RGL from 'react-grid-layout';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { XProvider } from '@ant-design/x';
import { useUserThemeContext } from '../../providers/userThemeConfig';
import { Theme } from '../../consts/theme';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { TerminalIntegrationResizeHandles } from './components/TerminalIntegrationResizeHandles';
import { TerminalIntegrationTitleBar } from './components/TerminalIntegrationTitleBar';
import { TerminalTabLayout } from './components/TerminalTabLayout';
import { TerminalGridLayout } from './components/TerminalGridLayout';
import type {
  TerminalIntegrationLayoutMode,
  TerminalPaneInfo,
  TerminalProjectOption,
} from './types/terminalPane';
import {
  createDefaultTerminalPane,
  createEvenGridLayout,
  createNextTerminalPane,
} from './utils/terminalPane';
import { useProjectList } from '../project/apis/project';
import { TerminalAiDrawer } from '../terminal/shared/components/TerminalAiDrawer';
import { useTerminalConversationSessions } from '../terminal/shared/components/TerminalAiDrawer/hooks/useTerminalConversationSessions';
import {
  useAiChat,
  type AiChatMessage,
} from '../../components/ai/shared/hooks/useAiChat';
import { useEnsureActiveSessionSend } from '../../components/ai/shared/hooks/useEnsureActiveSessionSend';
import type { FileUIPart } from '../../components/ai/shared/Messages/Inputbar/types';
// import type { TerminalChatMessage } from '../terminal/shared/types/terminalAi';
import { fetchTerminalAiStream } from '../../apis/aiRuntime/terminal';
import type { TerminalChatRequest } from '../terminal/shared/types/terminalAi';
import { useTerminalIpc } from '../terminal/shared/hooks/useTerminalIpc';
import type { TerminalReadyHandle } from '../../components/Terminal';

export const TerminalIntegrationPage = () => {
  // 主题切换
  const { theme: userTheme } = useUserThemeContext();
  const algorithm = userTheme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;

  // 窗口是否最大化
  const [isMaximized, setIsMaximized] = useState(false);

  // 终端布局模式
  const [layoutMode, setLayoutMode] =
    useState<TerminalIntegrationLayoutMode>('tab');

  // 窗口地址参数
  const searchParams = useMemo(
    () => new URLSearchParams(window.location.search),
    [],
  );

  // 初始终端会话 ID
  const initialSessionId = useMemo(() => {
    return searchParams.get('sessionId') || undefined;
  }, [searchParams]);

  // 初始项目 ID
  const initialProjectId = useMemo(() => {
    const projectId = searchParams.get('projectId');

    if (!projectId) {
      return undefined;
    }

    const parsedProjectId = Number(projectId);

    return Number.isFinite(parsedProjectId) ? parsedProjectId : undefined;
  }, [searchParams]);

  // 初始项目名称
  const initialProjectName = useMemo(() => {
    return searchParams.get('projectName') || undefined;
  }, [searchParams]);

  // 初始终端路径
  const initialPath = useMemo(() => {
    return searchParams.get('path') || undefined;
  }, [searchParams]);

  // 初始终端指令
  const initialOrder = useMemo(() => {
    return searchParams.get('order') || undefined;
  }, [searchParams]);

  // 初始终端标题
  const initialTitle = useMemo(() => {
    return searchParams.get('title') || undefined;
  }, [searchParams]);

  // 初始指令是否自动执行
  const initialAutoExec = useMemo(() => {
    return searchParams.get('autoExec') === 'true';
  }, [searchParams]);

  // 终端 Pane 列表
  const [panes, setPanes] = useState<TerminalPaneInfo[]>(() => [
    createDefaultTerminalPane({
      sessionId: initialSessionId,
      projectId: initialProjectId,
      projectName: initialProjectName,
      path: initialPath,
      order: initialOrder,
      title: initialTitle,
      autoExec: initialAutoExec,
    }),
  ]);

  // 当前激活 Pane ID
  const [activePaneId, setActivePaneId] = useState(() => panes[0].id);

  // Grid 布局配置
  const [gridLayout, setGridLayout] = useState<RGL.Layout[]>(() =>
    createEvenGridLayout(panes),
  );

  // Grid 模式高亮 Pane ID
  const [highlightedPaneId, setHighlightedPaneId] = useState<string>();

  // 项目列表请求
  const [{ data: projectData }] = useProjectList(200);

  // 项目选择列表
  const projectOptions = useMemo<TerminalProjectOption[]>(() => {
    return (projectData?.list || [])
      .filter((project) => Boolean(project.projectLocalPath))
      .map((project) => ({
        id: project.id,
        projectName: project.projectName,
        projectLocalPath: project.projectLocalPath,
      }));
  }, [projectData?.list]);

  // 终端内容区域尺寸
  const { width, height, ref } = useResizeDetector();

  // info AI 抽屉可见状态
  const [aiDrawerVisible, setAiDrawerVisible] = useState(false);

  // info AI 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  const [aiMode, setAiMode] = useState<'resident' | 'claude' | 'opencode'>(
    'resident',
  );

  // info 会话内存槽位 Key（由会话管理器驱动切换，确保新建/切换会话时 useAiChat 使用独立 storeKey）
  const [sessionKey, setSessionKey] = useState('default');

  // info 当前 AI 抽屉对应的窗格 ID
  const [activeAiPaneId, setActiveAiPaneId] = useState<string>('');

  // info 每窗格 AI 消息缓存（paneId → 消息列表）
  const aiMessageCacheRef = useRef<Map<string, AiChatMessage[]>>(new Map());

  // info 终止 IPC 桥 Hook
  const terminalHandleMapRef = useRef<Map<string, TerminalReadyHandle>>(
    new Map(),
  );

  // info 终端 IPC 桥 Hook
  const { registerTerminal, unregisterTerminal, unlockAllTerminals } =
    useTerminalIpc();

  // info 获取指定窗格的终端输出
  const getTerminalOutput = useCallback(() => {
    const handle = terminalHandleMapRef.current.get(activeAiPaneId);
    return handle?.getOutput() ?? '';
  }, [activeAiPaneId]);

  // info 终端就绪回调（注册到 IPC 桥）
  const handleTerminalReady = useCallback(
    (paneId: string, handle: TerminalReadyHandle) => {
      terminalHandleMapRef.current.set(paneId, handle);
      registerTerminal(paneId, handle);
    },
    [registerTerminal],
  );

  // info 获取当前 AI 窗格的缓存消息
  const initialAiMessages = useMemo(() => {
    return aiMessageCacheRef.current.get(activeAiPaneId) || [];
  }, [activeAiPaneId]);

  // info 获取当前 AI 窗格的项目工作区路径（用于 AI 文件操作上下文）
  const activeAiPane = useMemo(() => {
    return panes.find((p) => p.id === activeAiPaneId);
  }, [panes, activeAiPaneId]);

  const activeAiCwd = activeAiPane?.path || undefined;

  // info AI 面板状态管理 — 直接使用共享 useAiChat
  // info sessionKey 从状态动态读取，当会话切换或新建时由 onSessionChange 驱动 setSessionKey 切换 storeKey
  const activeSessionIdRef = useRef<string>('default');
  const chat = useAiChat({
    // info featureType='terminal'：与 terminal 同 Agent，共享同一会话槽，避免与 edge/app 串台
    featureType: 'terminal',
    sessionKey,
    apiCall: fetchTerminalAiStream,
    buildParams: (message: string, modelId?: string, files?: FileUIPart[], capabilities?: Record<string, unknown>): TerminalChatRequest => ({
      message,
      terminalOutput: getTerminalOutput(),
      terminalKey: activeAiPaneId || 'none',
      terminalType: 'terminalIntegration' as const,
      cwd: activeAiCwd,
      terminalTitle: activeAiPane?.title,
      conversationId: activeSessionIdRef.current,
      modelId,
      stream: true,
      mode: aiMode,
      ...(files?.length ? { files } : {}),
      ...(capabilities?.permissionMode ? { permissionMode: capabilities.permissionMode as 'default' | 'plan' } : {}),
      // info 分支消息父锚点 ID（regenerate/resend 时使用）
      ...(capabilities?.parentAnchorId ? { parentAnchorId: capabilities.parentAnchorId as string } : {}),
      // info 透传知识库 ID 列表和实体引用
      ...(capabilities?.knowledgeBaseIds ? { knowledgeBaseIds: capabilities.knowledgeBaseIds as number[] } : {}),
      ...(capabilities?.references ? { references: capabilities.references as { id: string; promptText: string }[] } : {}),
      // info 透传网络搜索开关
      ...(capabilities?.webSearch ? { webSearch: capabilities.webSearch as boolean } : {}),
    }),
    onUnlockInput: unlockAllTerminals,
    initialMessages: initialAiMessages as AiChatMessage[],
  });

  // info 终端集成 AI 会话状态管理器（featureType='terminal'，与会话历史保持一致）
  const conversationSessions = useTerminalConversationSessions(chat, (id) => {
    setSessionKey(id);
  });
  activeSessionIdRef.current = conversationSessions.activeSessionId ?? '';
  const { messages, stopGeneration } = chat;

  // info 保持 messages / stopGeneration 最新引用
  const messagesRef = useRef(messages);
  messagesRef.current = messages;

  const stopGenerationRef = useRef(stopGeneration);
  stopGenerationRef.current = stopGeneration;

  // info 统一首问自动建会 + 发送包装（公共 hook，避免重复实现）
  const { handleSendMessage: customSendMessage } = useEnsureActiveSessionSend({
    chat,
    conversationSessions,
    activeSessionIdRef,
  });

  // info AI 按钮点击处理（支持 Grid 模式每窗格独立切换）
  const handlePaneAiToggle = useCallback(
    (paneId: string) => {
      // 同一窗格且抽屉已打开 → 保存消息并关闭
      if (activeAiPaneId === paneId && aiDrawerVisible) {
        aiMessageCacheRef.current.set(paneId, messagesRef.current);
        setAiDrawerVisible(false);
        return;
      }

      // 不同窗格切换 → 保存当前窗格消息，停止生成，切换到新窗格
      if (activeAiPaneId && activeAiPaneId !== paneId) {
        aiMessageCacheRef.current.set(activeAiPaneId, messagesRef.current);
        stopGenerationRef.current?.();
      }

      setActiveAiPaneId(paneId);
      setAiDrawerVisible(true);
    },
    [activeAiPaneId, aiDrawerVisible],
  );

  // info Grid 模式：判断指定窗格的 AI 是否激活
  const isAiActiveForPane = useCallback(
    (paneId: string) => {
      return aiDrawerVisible && activeAiPaneId === paneId;
    },
    [aiDrawerVisible, activeAiPaneId],
  );

  // info Tab 模式：AI 按钮切换（使用当前 activePaneId）
  const handleTabAiToggle = useCallback(() => {
    handlePaneAiToggle(activePaneId);
  }, [handlePaneAiToggle, activePaneId]);

  // 处理布局模式切换
  const handleLayoutModeChange = useCallback(
    (mode: TerminalIntegrationLayoutMode) => {
      setLayoutMode(mode);
    },
    [],
  );

  // 处理标题栏 Pane 标签点击
  const handlePaneTabClick = useCallback(
    (paneId: string) => {
      // info Tab 模式自动跟随：若 AI 抽屉打开且切换到不同 Tab，切换 AI 上下文
      if (
        layoutMode === 'tab' &&
        aiDrawerVisible &&
        activeAiPaneId !== paneId
      ) {
        if (activeAiPaneId) {
          aiMessageCacheRef.current.set(activeAiPaneId, messagesRef.current);
        }
        stopGenerationRef.current?.();
        setActiveAiPaneId(paneId);
      }

      setActivePaneId(paneId);

      if (layoutMode === 'grid') {
        setHighlightedPaneId(undefined);
        window.requestAnimationFrame(() => {
          setHighlightedPaneId(paneId);
        });
      }
    },
    [layoutMode, aiDrawerVisible, activeAiPaneId],
  );

  // 处理新增终端 Pane
  const handleAddPane = useCallback(
    (params: Omit<Partial<TerminalPaneInfo>, 'id'> = {}) => {
      setPanes((prevPanes) => {
        const nextPane = createNextTerminalPane(prevPanes.length + 1, params);
        const nextPanes = [...prevPanes, nextPane];

        setActivePaneId(nextPane.id);
        setGridLayout(createEvenGridLayout(nextPanes));

        return nextPanes;
      });
    },
    [],
  );

  // 新增 Pane 回调引用
  const handleAddPaneRef = useRef(handleAddPane);

  handleAddPaneRef.current = handleAddPane;

  // 处理 Grid 重新排列
  const handleResetGridLayout = useCallback(() => {
    setGridLayout(createEvenGridLayout(panes));
  }, [panes]);

  // 处理快捷导入项目路径
  const handleImportProjectPath = useCallback(
    (paneId: string, project: TerminalProjectOption) => {
      setPanes((prevPanes) => {
        const targetPane = prevPanes.find((pane) => pane.id === paneId);

        if (targetPane?.sessionId) {
          void window.electron?.terminalIntegration.closeSession(
            targetPane.sessionId,
          );
        }

        return prevPanes.map((pane) => {
          if (pane.id !== paneId) {
            return pane;
          }

          return {
            ...pane,
            title: project.projectName,
            sessionId: undefined,
            projectId: project.id,
            projectName: project.projectName,
            path: project.projectLocalPath,
            order: undefined,
            autoExec: false,
            sessionVersion: (pane.sessionVersion || 0) + 1,
          };
        });
      });
    },
    [],
  );

  // 处理项目内部指令运行
  const handleRunProjectOrder = useCallback(
    (paneId: string, order: string, title?: string) => {
      const targetPane = panes.find((pane) => pane.id === paneId);

      if (!targetPane?.path) {
        return;
      }

      if (targetPane.order) {
        handleAddPane({
          projectId: targetPane.projectId,
          projectName: targetPane.projectName,
          path: targetPane.path,
          order,
          title,
          autoExec: true,
        });

        return;
      }

      if (targetPane.sessionId) {
        void window.electron?.terminalIntegration.closeSession(
          targetPane.sessionId,
        );
      }

      setPanes((prevPanes) =>
        prevPanes.map((pane) => {
          if (pane.id !== paneId) {
            return pane;
          }

          return {
            ...pane,
            title:
              title && pane.projectName
                ? `${pane.projectName} | ${title}`
                : title || pane.title,
            sessionId: undefined,
            order,
            autoExec: true,
            sessionVersion: (pane.sessionVersion || 0) + 1,
          };
        }),
      );
    },
    [handleAddPane, panes],
  );

  // 处理终端会话就绪
  const handleSessionReady = useCallback(
    (paneId: string, sessionId: string) => {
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
    },
    [],
  );

  // 处理关闭终端 Pane
  const handleClosePane = useCallback(
    (paneId: string) => {
      // info 清理 AI IPC 桥注册
      unregisterTerminal(paneId);
      terminalHandleMapRef.current.delete(paneId);

      // info 清理 AI 消息缓存
      aiMessageCacheRef.current.delete(paneId);

      // info 如果关闭的窗格正在 AI 抽屉中展示，复位
      if (activeAiPaneId === paneId) {
        stopGenerationRef.current?.();
        setAiDrawerVisible(false);
        setActiveAiPaneId('');
      }

      setPanes((prevPanes) => {
        if (prevPanes.length <= 1) {
          return prevPanes;
        }

        const targetPane = prevPanes.find((pane) => pane.id === paneId);
        const nextPanes = prevPanes.filter((pane) => pane.id !== paneId);

        if (targetPane?.sessionId) {
          void window.electron?.terminalIntegration.closeSession(
            targetPane.sessionId,
          );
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
    },
    [unregisterTerminal, activeAiPaneId],
  );

  // 处理终端会话重启（3s 延迟自动触发）
  const handleRestartPane = useCallback(
    (paneId: string) => {
      // 关闭旧会话
      const targetPane = panes.find((pane) => pane.id === paneId);

      if (targetPane?.sessionId) {
        void window.electron?.terminalIntegration.closeSession(
          targetPane.sessionId,
        );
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

  // 处理 Grid 布局变更
  const handleGridLayoutChange = useCallback((layout: RGL.Layout[]) => {
    setGridLayout(layout);
  }, []);

  useEffect(() => {
    void window.electron?.terminalIntegration
      .isCurrentWindowMaximized()
      .then(setIsMaximized);
  }, []);

  useEffect(() => {
    return window.electron?.terminalIntegration.onOpenPaneRequested((params) => {
      handleAddPaneRef.current({
        sessionId: params.sessionId,
        projectId: params.projectId,
        projectName: params.projectName,
        path: params.path,
        order: params.order,
        title: params.title,
        autoExec: params.autoExec,
      });
    });
  }, []);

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
    <TerminalIntegrationWrapper id="terminalIntegrationApp">
      <TerminalIntegrationTitleBar
        isMaximized={isMaximized}
        layoutMode={layoutMode}
        panes={panes}
        activePaneId={activePaneId}
        highlightedPaneId={highlightedPaneId}
        onActivePaneChange={handlePaneTabClick}
        onClosePane={handleClosePane}
        onLayoutModeChange={handleLayoutModeChange}
        onAddPane={handleAddPane}
        onMaximizedChange={setIsMaximized}
        // info Tab 模式下 AI 按钮由 TitleBar 管理
        aiPanelVisible={layoutMode === 'tab' ? aiDrawerVisible : undefined}
        onAiPanelToggle={layoutMode === 'tab' ? handleTabAiToggle : undefined}
      />
      <ConfigProvider theme={{ algorithm }}>
        <XProvider theme={{ algorithm }}>
          <ContentRow>
            <TerminalContent ref={ref}>
              {layoutMode === 'tab' ? (
                <TerminalTabLayout
                  panes={panes}
                  activePaneId={activePaneId}
                  contentWidth={width}
                  contentHeight={height}
                  onSessionReady={handleSessionReady}
                  onClosePane={handleClosePane}
                  onOpenPaneInNewWindow={() => handleAddPane()}
                  projectOptions={projectOptions}
                  onAddPane={handleAddPane}
                  onImportProject={handleImportProjectPath}
                  onRunProjectOrder={handleRunProjectOrder}
                  onResetLayout={handleResetGridLayout}
                  onTerminalReady={handleTerminalReady}
                  // info Tab 模式 AI 按钮由 TitleBar 管理，TerminalPane 不显示
                  showAiButton={false}
                  // info Tab 模式仅一个 Pane 可见，使用 activePaneId
                  onRestartRequest={() => handleRestartPane(activePaneId)}
                />
              ) : (
                <TerminalGridLayout
                  panes={panes}
                  gridLayout={gridLayout}
                  contentWidth={width}
                  contentHeight={height}
                  highlightedPaneId={highlightedPaneId}
                  onGridLayoutChange={handleGridLayoutChange}
                  onSessionReady={handleSessionReady}
                  onClosePane={handleClosePane}
                  projectOptions={projectOptions}
                  onAddPane={handleAddPane}
                  onImportProject={handleImportProjectPath}
                  onRunProjectOrder={handleRunProjectOrder}
                  onResetLayout={handleResetGridLayout}
                  onTerminalReady={handleTerminalReady}
                  // info Grid 模式每窗格独立 AI 按钮
                  showAiButton
                  isAiActiveForPane={isAiActiveForPane}
                  onAiToggleForPane={handlePaneAiToggle}
                  // info Grid 模式每窗格独立重启，传递 paneId 由 GridLayout 注入
                  onRestartRequest={handleRestartPane}
                />
              )}
            </TerminalContent>

            <TerminalAiDrawer
              visible={aiDrawerVisible}
              chat={chat}
              conversationSessions={conversationSessions}
              customSendMessage={customSendMessage}
              workspacePath={activeAiCwd}
              terminalTitle={activeAiPane?.title}
              mode={aiMode}
              onModeChange={setAiMode}
              onClose={() => setAiDrawerVisible(false)}
            />
          </ContentRow>
        </XProvider>
      </ConfigProvider>
      <TerminalIntegrationResizeHandles />
    </TerminalIntegrationWrapper>
  );
};

// 终端集成页面容器
const TerminalIntegrationWrapper = styled.div`
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-color: var(--background-primary);
`;

// info 内容行（终端 + AI 抽屉）
const ContentRow = styled.div`
  display: flex;
  flex: 1;
  overflow: hidden;
  min-height: 0;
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
