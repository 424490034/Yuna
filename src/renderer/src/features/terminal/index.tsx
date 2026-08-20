import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useSelector } from 'react-redux';
import { ToolBar } from './components/ToolBar';
import { TerminalCard } from '../../components/Terminal';
import type { TerminalReadyHandle } from '../../components/Terminal';
import { AllReducers } from '../../reducers';
import {
  TerminalType,
  useUserTerminalConfigContext,
} from '../../providers/userTerminalConfig';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { WinContentWrapper } from '../../components/winContentWrapper';
import { TerminalAiDrawer } from './shared/components/TerminalAiDrawer';
import { useAiChat } from '../../components/ai/shared/hooks/useAiChat';
import { useEnsureActiveSessionSend } from '../../components/ai/shared/hooks/useEnsureActiveSessionSend';
import { fetchTerminalAiStream } from '../../apis/aiRuntime/terminal';
import type { TerminalChatRequest } from './shared/types/terminalAi';
import { useTerminalConversationSessions } from './shared/components/TerminalAiDrawer/hooks/useTerminalConversationSessions';
import { useTerminalIpc } from './shared/hooks/useTerminalIpc';
import { ConfigProvider, theme as antdTheme } from 'antd';
import { XProvider } from '@ant-design/x';
import { useUserThemeContext } from '../../providers/userThemeConfig';
import { Theme } from '../../consts/theme';

export const WnTerminal = () => {
  const [moreVisible, setMoreVisible] = useState(false);

  // info 主题切换
  const { theme: userTheme } = useUserThemeContext();
  const algorithm = userTheme === Theme.Dark ? antdTheme.darkAlgorithm : antdTheme.defaultAlgorithm;

  // info 终端内容区域尺寸监听 — 必须挂在 WinContentWrapper 上（不是根容器）
  // info 原因：AI 抽屉打开时根容器宽度不变，但 WinContentWrapper 因 flex 布局被抽屉挤压而变窄
  // info 只有监听 WinContentWrapper 才能让 contentWidth 反映真实可用宽度，触发 xterm fit() 重算 cols
  const { width, height, ref: contentAreaRef } = useResizeDetector();

  const wnapp = useSelector((state: AllReducers) => state.apps.terminal);

  const WrapperID = wnapp.icon + 'App';

  const winShow = useRef<boolean>(false);

  const {
    terminalKey,
    setTerminalKey,
    terminalGlobalList,
    delTerminal,
    clearTerminal,
  } = useUserTerminalConfigContext();

  // info AI 面板可见状态
  const [aiPanelVisible, setAiPanelVisible] = useState(false);

  // info AI 工作模式（resident 常驻 / claude Claude Code / opencode OpenCode）
  const [aiMode, setAiMode] = useState<'resident' | 'claude' | 'opencode'>('resident');

  // info 会话内存槽位 Key（由会话管理器驱动切换，确保新建/切换会话时 useAiChat 使用独立 storeKey）
  const [sessionKey, setSessionKey] = useState('default');

  // info 切换 AI 面板
  const handleAiPanelToggle = useCallback(() => {
    setAiPanelVisible((prev) => !prev);
  }, []);

  // info 终端句柄映射（terminalKey → TerminalReadyHandle）
  const terminalHandleMapRef = useRef<Map<string, TerminalReadyHandle>>(
    new Map(),
  );

  // info 终端 IPC 桥 Hook
  const { registerTerminal, unregisterTerminal, unlockAllTerminals } =
    useTerminalIpc();

  // info 终端 Tab 列表（按索引命名"终端 N"，仅剩一个时不可关闭）
  const tabs = useMemo(() => {
    return terminalGlobalList.map((item, index) => ({
      key: item.id as string,
      label: `终端 ${index + 1}`,
      closable: terminalGlobalList.length > 1,
    }));
  }, [terminalGlobalList]);

  // info 获取当前终端输出
  const getTerminalOutput = useCallback(() => {
    const handle = terminalHandleMapRef.current.get(terminalKey);
    return handle?.getOutput() ?? '';
  }, [terminalKey]);

  // info 终端就绪回调（注册到 IPC 桥）
  const handleTerminalReady = useCallback(
    (itemId: string, handle: TerminalReadyHandle) => {
      terminalHandleMapRef.current.set(itemId, handle);
      registerTerminal(itemId, handle);
    },
    [registerTerminal],
  );

  // info 当前终端标题
  const terminalTitle = useMemo(() => {
    return tabs.find((t) => t.key === terminalKey)?.label;
  }, [tabs, terminalKey]);

  // info 当前终端工作目录
  const cwd = useMemo(() => {
    return terminalGlobalList.find((t) => t.id === terminalKey)?.projectPath;
  }, [terminalGlobalList, terminalKey]);

  // info AI 面板状态管理 — 直接使用共享 useAiChat
  // info sessionKey 从状态动态读取，当会话切换或新建时由 onSessionChange 驱动 setSessionKey 切换 storeKey
  const activeSessionIdRef = useRef<string>('default');
  const terminalChat = useAiChat({
    // info featureType='terminal'：按 Agent 隔离共享 hook 的模块级会话内存态，避免与 edge/app 串台
    featureType: 'terminal',
    sessionKey,
    apiCall: fetchTerminalAiStream,
    buildParams: (message, modelId?, files?, capabilities?): TerminalChatRequest => ({
      message, terminalOutput: getTerminalOutput(), terminalKey, terminalType: 'terminal' as const,
      cwd, terminalTitle, conversationId: activeSessionIdRef.current, modelId, stream: true, mode: aiMode,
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
  });

  // info 终端 AI 会话状态管理器（featureType='terminal'，协调 activeSessionId + 历史切换）
  const conversationSessions = useTerminalConversationSessions(terminalChat, (id) => {
    setSessionKey(id);
  });
  activeSessionIdRef.current = conversationSessions.activeSessionId ?? '';

  // info 统一首问自动建会 + 发送包装（公共 hook，避免重复实现）
  const { handleSendMessage } = useEnsureActiveSessionSend({
    chat: terminalChat,
    conversationSessions,
    activeSessionIdRef,
  });

  const terminalList = useMemo((): TerminalType[] => {
    return terminalGlobalList;
  }, [terminalGlobalList]);

  const handleDeleteTerminal = useCallback(
    (terminalKey: string) => {
      unregisterTerminal(terminalKey);
      terminalHandleMapRef.current.delete(terminalKey);
      delTerminal(terminalKey);
    },
    [delTerminal, unregisterTerminal],
  );

  const resetModalVisible = useCallback(() => {
    if (moreVisible) {
      setMoreVisible(false);
    }
  }, [moreVisible]);

  useEffect(() => {
    if (!wnapp.hide && wnapp.z !== -1 && wnapp.z !== 0) {
      winShow.current = true;
    } else if (wnapp.hide && winShow.current) {
      setTerminalKey('init-key');
      clearTerminal();
      winShow.current = false;
    } else if (wnapp.hide || wnapp.z === -1) {
      resetModalVisible();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wnapp.hide, wnapp.z]);

  return (
    <ConfigProvider theme={{ algorithm }}>
      <XProvider theme={{ algorithm }}>
        <div
          className="wnterm floatTab dpShad relative"
          data-size={wnapp.size}
          data-max={wnapp.max}
          style={{
            ...(wnapp.size == 'cstm' ? (wnapp.dim as unknown as object) : null),
            zIndex: wnapp.z,
            minWidth: 815,
          }}
          data-hide={wnapp.hide}
          id={WrapperID}
        >
          <ToolBar
            app={wnapp.action}
            icon={wnapp.icon}
            size={wnapp.size}
            name="命令提示符"
            invert
            bg="#2e2e2e"
            terminalTabProps={{
              tabs: tabs,
              tabKey: terminalKey,
              handleTabKey: setTerminalKey,
              handleDeleteTabKey: handleDeleteTerminal,
              moreVisible,
              setMoreVisible,
            }}
            aiPanelVisible={aiPanelVisible}
            onAiPanelToggle={handleAiPanelToggle}
          />
          <ContentRow>
            <WinContentWrapper
              action={wnapp.action as string}
              className="windowScreen relative"
              customRef={contentAreaRef as React.Ref<HTMLDivElement>}
            >
              {!wnapp.hide &&
                terminalList.map((item) => {
                  return (
                    <TerminalWrapper
                      show={item.id === terminalKey}
                      key={item.id}
                      data-dock="true"
                      className="flex-1 windowScreen"
                    >
                      <TerminalCard
                        id={item.id}
                        path={item.projectPath}
                        command={item.order}
                        autoexec={!!item.autoExec}
                        env={item.env}
                        wnappKey="terminal"
                        projectId={item.projectId}
                        contentWidth={width}
                        contentHeight={height}
                        show={item.id === terminalKey}
                        onTerminalReady={(handle) =>
                          handleTerminalReady(item.id!, handle)
                        }
                      />
                    </TerminalWrapper>
                  );
                })}
            </WinContentWrapper>
            <TerminalAiDrawer
              visible={aiPanelVisible}
              chat={terminalChat}
              customSendMessage={handleSendMessage}
              conversationSessions={conversationSessions}
              workspacePath={cwd}
              terminalTitle={terminalTitle}
              mode={aiMode}
              onModeChange={setAiMode}
              onClose={() => setAiPanelVisible(false)}
            />
          </ContentRow>
        </div>
      </XProvider>
    </ConfigProvider>
  );
};

// info 内容行（终端 + AI 抽屉）
const ContentRow = styled.div`
  display: flex;
  flex: 1;
  overflow: hidden;
  min-height: 0;
`;

const TerminalWrapper = styled.div<{ show: boolean }>`
  position: absolute;
  z-index: ${({ show }) => (show ? 9 : -1)};
  opacity: ${({ show }) => (show ? 1 : 0)};
  display: flex;
  top: 0;
  right: 0;
  left: 0;
  bottom: 0;
  background-color: #0c0c0c;
`;
