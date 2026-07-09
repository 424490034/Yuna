/**
 * ChatToolbar 聊天工具栏组件
 * 包含 Session 切换器、模型切换器、刷新按钮、思考过程切换
 * 使用 styled-components 和 antd Design Token
 */
import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import {
  BarsOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
  ToolOutlined,
  PlusOutlined,
  MessageOutlined,
  RobotOutlined,
  UndoOutlined,
} from '@ant-design/icons';
import { Tooltip, TooltipContent, TooltipTrigger } from '../../components/ui/tooltip';
import { useMessage } from '../../../../hooks/useMessage';
import { useChatStore } from '../../stores/chat';
import type { ChatSession } from '../../stores/chat';
import { useAgentsStore } from '../../stores/agents';
import {
  getAgentIdFromKey,
  getSessionDisplayName,
  getModelDisplayName,
  groupModelsByProvider,
} from './utils/toolbar-helpers';
import type { SessionGroup, ModelProviderGroup } from './utils/toolbar-helpers';
import type { FloatingDropdownPosition } from './ChatToolbarStyles';
import { SessionGroupSection } from './components/SessionGroupSection';
import { SessionRenameModal } from './components/SessionRenameModal';
import { ModelProviderSection } from './components/ModelProviderSection';
import type { QuestionDirectoryItem } from './index';
import { getModelIconPath } from '../../lib/model-icons';
import {
  ToolbarContainer,
  ToolbarLeft,
  ToolbarRight,
  SessionSelectWrapper,
  SessionSelectButton,
  SessionLabel,
  SessionArrow,
  SessionDropdown,
  NewSessionButton,
  IconButton,
  ModelSelectWrapper,
  ModelSelectButton,
  ModelLabel,
  ModelArrow,
  ModelDropdown,
  ModelProviderLabel,
  ResetModelButton,
  QuestionDirectoryWrapper,
  QuestionDirectoryDropdown,
  QuestionDirectoryHeader,
  QuestionDirectoryItemButton,
  QuestionDirectoryItemIndex,
  QuestionDirectoryItemTitle,
} from './ChatToolbarStyles';

/* 工具栏组件属性 */
interface ChatToolbarProps {
  /* 问题目录列表 */
  questionDirectoryItems?: QuestionDirectoryItem[];
  /* 问题目录点击回调 */
  onQuestionJump?: (index: number) => void;
}

/* 浮层与触发器间距 */
const DROPDOWN_GAP = 6;

/* 浮层视口边距 */
const DROPDOWN_VIEWPORT_PADDING = 16;

/* 历史对话浮层宽度 */
const SESSION_DROPDOWN_WIDTH = 420;

/* 历史对话浮层 ID */
const SESSION_DROPDOWN_ID = 'openclaw-session-dropdown';

/* 模型浮层宽度 */
const MODEL_DROPDOWN_WIDTH = 384;

/* 模型浮层 ID */
const MODEL_DROPDOWN_ID = 'openclaw-model-dropdown';

/* 问题目录浮层宽度 */
const QUESTION_DROPDOWN_WIDTH = 352;

/* 问题目录浮层 ID */
const QUESTION_DIRECTORY_DROPDOWN_ID = 'openclaw-question-directory';

/* 计算浮层坐标 */
function getDropdownPosition(
  element: HTMLElement | null,
  width: number,
  align: 'left' | 'right',
): FloatingDropdownPosition {
  if (!element) return { top: DROPDOWN_VIEWPORT_PADDING, left: DROPDOWN_VIEWPORT_PADDING };
  const rect = element.getBoundingClientRect();
  const rawLeft = align === 'right' ? rect.right - width : rect.left;
  const maxLeft = window.innerWidth - width - DROPDOWN_VIEWPORT_PADDING;
  const left = Math.max(DROPDOWN_VIEWPORT_PADDING, Math.min(rawLeft, maxLeft));
  return {
    top: rect.bottom + DROPDOWN_GAP,
    left,
  };
}

/* 主工具栏组件 */
export function ChatToolbar({
  questionDirectoryItems = [],
  onQuestionJump,
}: ChatToolbarProps) {
  const refresh = useChatStore((s) => s.refresh);
  const loading = useChatStore((s) => s.loading);
  const showThinking = useChatStore((s) => s.showThinking);
  const toggleThinking = useChatStore((s) => s.toggleThinking);
  const showTools = useChatStore((s) => s.showTools);
  const toggleTools = useChatStore((s) => s.toggleTools);
  const currentAgentId = useChatStore((s) => s.currentAgentId);
  const sessions = useChatStore((s) => s.sessions);
  const currentSessionKey = useChatStore((s) => s.currentSessionKey);
  const sessionLabels = useChatStore((s) => s.sessionLabels);
  const sessionLastActivity = useChatStore((s) => s.sessionLastActivity);
  const switchSession = useChatStore((s) => s.switchSession);
  const newSession = useChatStore((s) => s.newSession);
  const renameSession = useChatStore((s) => s.renameSession);
  const deleteSession = useChatStore((s) => s.deleteSession);
  const agents = useAgentsStore((s) => s.agents);
  const chatModelOverrides = useChatStore((s) => s.chatModelOverrides);
  const modelCatalog = useChatStore((s) => s.modelCatalog);
  const modelCatalogLoading = useChatStore((s) => s.modelCatalogLoading);
  const modelCatalogLoaded = useChatStore((s) => s.modelCatalogLoaded);
  const switchChatModel = useChatStore((s) => s.switchChatModel);
  const loadModelCatalog = useChatStore((s) => s.loadModelCatalog);
  const defaultModelId = useChatStore((s) => s.defaultModelId);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [modelDropdownOpen, setModelDropdownOpen] = useState(false);
  const [questionDropdownOpen, setQuestionDropdownOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<{ session: ChatSession; label: string } | null>(null);
  const [renameLoading, setRenameLoading] = useState(false);
  const [sessionDropdownPosition, setSessionDropdownPosition] = useState<FloatingDropdownPosition>({ top: 0, left: 0 });
  const [modelDropdownPosition, setModelDropdownPosition] = useState<FloatingDropdownPosition>({ top: 0, left: 0 });
  const [questionDropdownPosition, setQuestionDropdownPosition] = useState<FloatingDropdownPosition>({ top: 0, left: 0 });
  const dropdownRef = useRef<HTMLDivElement>(null);
  const modelDropdownRef = useRef<HTMLDivElement>(null);
  const questionDropdownRef = useRef<HTMLDivElement>(null);
  const { success, error, confirm } = useMessage();

  /* 当前Agent名称 */
  const currentAgentName = useMemo(
    () =>
      (agents ?? []).find((agent) => agent.id === currentAgentId)?.name ??
      currentAgentId,
    [agents, currentAgentId],
  );

  /* 当前 session 显示名称 */
  const currentSessionDisplay = useMemo(() => {
    const current = sessions.find((s) => s.key === currentSessionKey);
    if (!current) return currentAgentName;
    return getSessionDisplayName(current, sessionLabels);
  }, [sessions, currentSessionKey, sessionLabels, currentAgentName]);

  /* 当前会话的模型覆盖 */
  const currentModelOverride = useMemo(
    () => chatModelOverrides[currentSessionKey],
    [chatModelOverrides, currentSessionKey],
  );

  /* 当前会话的 session 级模型（从 sessions 列表获取） */
  const currentSessionModel = useMemo(
    () => sessions.find((s) => s.key === currentSessionKey)?.model,
    [sessions, currentSessionKey],
  );

  /* 当前生效的模型 ID（优先级：手动覆盖 > 会话模型 > 系统默认模型） */
  const activeModelId = currentModelOverride || currentSessionModel || defaultModelId || undefined;

  /* 当前模型显示名称 */
  const currentModelDisplay = useMemo(
    () => getModelDisplayName(activeModelId, modelCatalog),
    [activeModelId, modelCatalog],
  );

  /* 当前模型图标路径 */
  const currentModelIcon = useMemo(() => {
    if (!activeModelId) return undefined;
    /* 从模型目录中查找当前模型的 provider */
    const modelItem = modelCatalog.find((m) => m.id === activeModelId);
    return getModelIconPath(modelItem?.provider);
  }, [activeModelId, modelCatalog]);

  /* 是否有模型覆盖 */
  const hasModelOverride = !!currentModelOverride;

  /* 按 provider 分组模型目录 */
  const modelGroups = useMemo(
    () => groupModelsByProvider(modelCatalog),
    [modelCatalog],
  );

  /* 按 agent 分组 sessions */
  const sessionGroups = useMemo((): SessionGroup[] => {
    const agentMap = new Map<string, SessionGroup>();
    const agentList = agents ?? [];

    for (const session of sessions) {
      const agentId = getAgentIdFromKey(session.key);
      if (!agentMap.has(agentId)) {
        const agentInfo = agentList.find((a) => a.id === agentId);
        agentMap.set(agentId, {
          agentId,
          agentName: agentInfo?.name ?? agentId,
          sessions: [],
        });
      }
      agentMap.get(agentId)!.sessions.push(session);
    }

    for (const group of agentMap.values()) {
      group.sessions.sort((a, b) => {
        const aTime = sessionLastActivity[a.key] ?? a.updatedAt ?? 0;
        const bTime = sessionLastActivity[b.key] ?? b.updatedAt ?? 0;
        return bTime - aTime;
      });
    }

    return Array.from(agentMap.values());
  }, [sessions, agents, sessionLastActivity]);

  /* 打开历史对话下拉 */
  const handleSessionDropdownToggle = useCallback(() => {
    setDropdownOpen((prev) => {
      const nextOpen = !prev;
      if (nextOpen) {
        setSessionDropdownPosition(
          getDropdownPosition(dropdownRef.current, SESSION_DROPDOWN_WIDTH, 'left'),
        );
        setModelDropdownOpen(false);
        setQuestionDropdownOpen(false);
      }
      return nextOpen;
    });
  }, []);

  /* 切换 session */
  const handleSwitchSession = useCallback(
    (key: string) => {
      switchSession(key);
      setDropdownOpen(false);
    },
    [switchSession],
  );

  /* 新建 session */
  const handleNewSession = useCallback(() => {
    newSession();
    setDropdownOpen(false);
  }, [newSession]);

  /* 打开重命名弹窗 */
  const handleOpenRename = useCallback((session: ChatSession, label: string) => {
    setRenameTarget({ session, label });
    setDropdownOpen(false);
  }, []);

  /* 关闭重命名弹窗 */
  const handleCloseRename = useCallback(() => {
    setRenameTarget(null);
  }, []);

  /* 提交重命名 */
  const handleSubmitRename = useCallback(async (label: string) => {
    if (!renameTarget) return;
    setRenameLoading(true);
    try {
      await renameSession(renameTarget.session.key, label);
      success('会话已重命名');
      setRenameTarget(null);
    } catch (err) {
      error(err instanceof Error ? err.message : '会话重命名失败');
    } finally {
      setRenameLoading(false);
    }
  }, [error, renameSession, renameTarget, success]);

  /* 删除 session */
  const handleDeleteSession = useCallback((session: ChatSession, label: string) => {
    setDropdownOpen(false);
    confirm({
      title: '删除会话',
      content: `确认删除「${label}」吗？该操作会清理本地会话记录。`,
      okText: '删除',
      okType: 'danger',
      cancelText: '取消',
      onOk: async () => {
        try {
          await deleteSession(session.key);
          success('会话已删除');
        } catch (err) {
          error(err instanceof Error ? err.message : '会话删除失败');
        }
      },
    });
  }, [confirm, deleteSession, error, success]);

  /* 切换模型 */
  const handleSwitchModel = useCallback(
    (modelId: string) => {
      switchChatModel(currentSessionKey, modelId);
      setModelDropdownOpen(false);
    },
    [switchChatModel, currentSessionKey],
  );

  /* 重置模型覆盖 */
  const handleResetModel = useCallback(async () => {
    if (!currentModelOverride) return;
    const overrides = { ...useChatStore.getState().chatModelOverrides };
    delete overrides[currentSessionKey];
    useChatStore.setState({ chatModelOverrides: overrides });
    try {
      const { openClawRequest } = await import('../../lib/openclaw-request');
      const { NodeIPCServerUrl } = await import('../../../../consts/request');
      await openClawRequest<{ success: boolean; error?: string }>({
        url: NodeIPCServerUrl.OpenClawSessionsPatch,
        data: { sessionKey: currentSessionKey, model: null },
      });
    } catch (err) {
      console.warn('[handleResetModel] Failed to reset model override:', err);
    }
    setModelDropdownOpen(false);
  }, [currentModelOverride, currentSessionKey]);

  /* 打开模型下拉时加载目录 */
  const handleModelDropdownToggle = useCallback(() => {
    const nextOpen = !modelDropdownOpen;
    setModelDropdownOpen(nextOpen);
    if (nextOpen) {
      setModelDropdownPosition(
        getDropdownPosition(modelDropdownRef.current, MODEL_DROPDOWN_WIDTH, 'left'),
      );
      setDropdownOpen(false);
      setQuestionDropdownOpen(false);
    }
    if (nextOpen && !modelCatalogLoaded && !modelCatalogLoading) {
      loadModelCatalog();
    }
  }, [modelDropdownOpen, modelCatalogLoaded, modelCatalogLoading, loadModelCatalog]);

  /* 打开问题目录 */
  const handleQuestionDropdownToggle = useCallback(() => {
    setQuestionDropdownOpen((prev) => {
      const nextOpen = !prev;
      if (nextOpen) {
        setQuestionDropdownPosition(
          getDropdownPosition(questionDropdownRef.current, QUESTION_DROPDOWN_WIDTH, 'right'),
        );
        setDropdownOpen(false);
        setModelDropdownOpen(false);
      }
      return nextOpen;
    });
  }, []);

  /* 跳转到问题消息 */
  const handleQuestionItemClick = useCallback((index: number) => {
    onQuestionJump?.(index);
    setQuestionDropdownOpen(false);
  }, [onQuestionJump]);

  /* 点击外部关闭下拉 + Escape 键关闭 */
  useEffect(() => {
    if (!dropdownOpen && !modelDropdownOpen && !questionDropdownOpen) return;
    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node;
      if (dropdownOpen && !dropdownRef.current?.contains(target)) {
        setDropdownOpen(false);
      }
      if (modelDropdownOpen && !modelDropdownRef.current?.contains(target)) {
        setModelDropdownOpen(false);
      }
      if (questionDropdownOpen && !questionDropdownRef.current?.contains(target)) {
        setQuestionDropdownOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setDropdownOpen(false);
        setModelDropdownOpen(false);
        setQuestionDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen, modelDropdownOpen, questionDropdownOpen]);

  return (
    <ToolbarContainer>
      <ToolbarLeft>
        {/* Session 选择器 */}
        <SessionSelectWrapper ref={dropdownRef}>
          <SessionSelectButton
            $open={dropdownOpen}
            onClick={handleSessionDropdownToggle}
            aria-label="历史对话"
            aria-expanded={dropdownOpen}
            aria-haspopup="dialog"
            aria-controls={dropdownOpen ? SESSION_DROPDOWN_ID : undefined}
          >
            <MessageOutlined style={{ fontSize: 14, flexShrink: 0 }} />
            <SessionLabel>历史对话 · {currentSessionDisplay}</SessionLabel>
            <SessionArrow $open={dropdownOpen}>▼</SessionArrow>
          </SessionSelectButton>

          {dropdownOpen && (
            <SessionDropdown
              id={SESSION_DROPDOWN_ID}
              role="dialog"
              aria-label="历史对话"
              top={sessionDropdownPosition.top}
              left={sessionDropdownPosition.left}
            >
              {sessionGroups.map((group) => (
                <SessionGroupSection
                  key={group.agentId}
                  group={group}
                  currentSessionKey={currentSessionKey}
                  sessionLabels={sessionLabels}
                  sessionLastActivity={sessionLastActivity}
                  agents={agents ?? []}
                  onSwitch={handleSwitchSession}
                  onRename={handleOpenRename}
                  onDelete={handleDeleteSession}
                />
              ))}
              <NewSessionButton onClick={handleNewSession}>
                <PlusOutlined style={{ fontSize: 14 }} />
                <span>新建对话</span>
              </NewSessionButton>
            </SessionDropdown>
          )}
        </SessionSelectWrapper>

        {/* 模型选择器 */}
        <ModelSelectWrapper ref={modelDropdownRef}>
          <ModelSelectButton
            $open={modelDropdownOpen}
            $overridden={hasModelOverride}
            onClick={handleModelDropdownToggle}
            aria-label="模型选择"
            aria-expanded={modelDropdownOpen}
            aria-haspopup="dialog"
            aria-controls={modelDropdownOpen ? MODEL_DROPDOWN_ID : undefined}
          >
            {currentModelIcon ? (
              <img
                src={currentModelIcon}
                alt=""
                className="dark:invert"
                style={{ width: 14, height: 14, flexShrink: 0 }}
              />
            ) : (
              <RobotOutlined style={{ fontSize: 12, flexShrink: 0 }} />
            )}
            <ModelLabel>{currentModelDisplay}</ModelLabel>
            <ModelArrow $open={modelDropdownOpen}>▼</ModelArrow>
          </ModelSelectButton>

          {modelDropdownOpen && (
            <ModelDropdown
              id={MODEL_DROPDOWN_ID}
              role="dialog"
              aria-label="模型选择"
              top={modelDropdownPosition.top}
              left={modelDropdownPosition.left}
            >
              {modelCatalogLoading ? (
                <ModelProviderLabel>加载模型目录中...</ModelProviderLabel>
              ) : modelGroups.length === 0 ? (
                <ModelProviderLabel>暂无可用模型</ModelProviderLabel>
              ) : (
                modelGroups.map((group: ModelProviderGroup) => (
                  <ModelProviderSection
                    key={group.provider}
                    group={group}
                    activeModelId={activeModelId}
                    onSelect={handleSwitchModel}
                  />
                ))
              )}
              {hasModelOverride && (
                <ResetModelButton onClick={handleResetModel}>
                  <UndoOutlined style={{ fontSize: 12 }} />
                  <span>恢复默认模型</span>
                </ResetModelButton>
              )}
            </ModelDropdown>
          )}
        </ModelSelectWrapper>
      </ToolbarLeft>

      <ToolbarRight>
        {questionDirectoryItems.length > 1 && (
          <QuestionDirectoryWrapper ref={questionDropdownRef}>
            <Tooltip>
              <TooltipTrigger asChild>
                <IconButton
                  onClick={handleQuestionDropdownToggle}
                  $active={questionDropdownOpen}
                  title="问题目录"
                  aria-label="问题目录"
                  aria-expanded={questionDropdownOpen}
                  aria-haspopup="dialog"
                  aria-controls={questionDropdownOpen ? QUESTION_DIRECTORY_DROPDOWN_ID : undefined}
                >
                  <BarsOutlined style={{ fontSize: 16 }} />
                </IconButton>
              </TooltipTrigger>
              <TooltipContent>
                <p>问题目录</p>
              </TooltipContent>
            </Tooltip>
            {questionDropdownOpen && (
              <QuestionDirectoryDropdown
                id={QUESTION_DIRECTORY_DROPDOWN_ID}
                role="dialog"
                aria-label="问题目录"
                top={questionDropdownPosition.top}
                left={questionDropdownPosition.left}
              >
                <QuestionDirectoryHeader>问题目录</QuestionDirectoryHeader>
                {questionDirectoryItems.map((item, itemIndex) => (
                  <QuestionDirectoryItemButton
                    key={item.key}
                    onClick={() => handleQuestionItemClick(item.index)}
                  >
                    <QuestionDirectoryItemIndex>{itemIndex + 1}</QuestionDirectoryItemIndex>
                    <QuestionDirectoryItemTitle>{item.title}</QuestionDirectoryItemTitle>
                  </QuestionDirectoryItemButton>
                ))}
              </QuestionDirectoryDropdown>
            )}
          </QuestionDirectoryWrapper>
        )}

        {/* 刷新按钮 */}
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton
              onClick={refresh}
              disabled={loading}
              $loading={loading}
              title="刷新"
              aria-label="刷新"
            >
              <ReloadOutlined style={{ fontSize: 16 }} />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>
            <p>刷新</p>
          </TooltipContent>
        </Tooltip>

        {/* 思考过程切换按钮 */}
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton
              onClick={toggleThinking}
              $active={showThinking}
              title={showThinking ? '隐藏思考过程' : '显示思考过程'}
              aria-label={showThinking ? '隐藏思考过程' : '显示思考过程'}
              aria-pressed={showThinking}
            >
              <ThunderboltOutlined style={{ fontSize: 16 }} />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>
            <p>{showThinking ? '隐藏思考过程' : '显示思考过程'}</p>
          </TooltipContent>
        </Tooltip>

        {/* 工具调用切换按钮 */}
        <Tooltip>
          <TooltipTrigger asChild>
            <IconButton
              onClick={toggleTools}
              $active={showTools}
              title={showTools ? '隐藏工具调用' : '显示工具调用'}
              aria-label={showTools ? '隐藏工具调用' : '显示工具调用'}
              aria-pressed={showTools}
            >
              <ToolOutlined style={{ fontSize: 16 }} />
            </IconButton>
          </TooltipTrigger>
          <TooltipContent>
            <p>{showTools ? '隐藏工具调用' : '显示工具调用'}</p>
          </TooltipContent>
        </Tooltip>
      </ToolbarRight>
      <SessionRenameModal
        open={!!renameTarget}
        initialLabel={renameTarget?.label ?? ''}
        loading={renameLoading}
        onSubmit={handleSubmitRename}
        onCancel={handleCloseRename}
      />
    </ToolbarContainer>
  );
}
