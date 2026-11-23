import React, { Suspense, lazy, useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { ChatMessage } from '../../../../../packages/ide/src/features/yuna/types/threadTypes';
import type { PetTaskSelectedThread } from './hooks/usePetTasks';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { Radius } from '../../../../styles/Radius';
import { formatRunningDuration } from './utils/taskTime';

/** 消息渲染器懒加载：仅在详情出现助手消息时才拉取 markdown 链路，避免桌宠入口静态闭包 */
const ChatMarkdown = lazy(() =>
  import('../../../../../packages/ide/src/features/yuna/components/panel/ChatMarkdown').then(
    (mod) => ({ default: mod.ChatMarkdown }),
  ),
);

/** 详情列（右栏，撑满剩余宽度） */
const DetailShell = styled.div`
  display: flex;
  flex-direction: column;
  flex: 1 1 auto;
  min-width: 0;
  height: 100%;
`;

/** 详情头部 */
const DetailHeader = styled.div`
  flex: 0 0 auto;
  padding: 10px 14px 8px;
  border-bottom: 1px solid var(--void-border-soft);
`;

/** 标题行 */
const TitleRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 会话标题 */
const DetailTitle = styled.span`
  flex: 1 1 auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--void-fg-0);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.SemiBold};
`;

/** 运行中徽标 */
const RunningBadge = styled.span`
  flex: 0 0 auto;
  padding: 2px 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Full};
  background: var(--void-accent-soft);
  color: var(--void-accent-cool);
  font-size: ${FontSize.XSmall};
  font-weight: ${FontWeight.Medium};
`;

/** 元信息行（工作区名 + 运行时长） */
const MetaRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
  color: var(--void-fg-3);
  font-size: ${FontSize.XSmall};
`;

/** 元信息文本（单行省略） */
const MetaText = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/** 操作行 */
const ActionRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
`;

/** 操作按钮 */
const ActionButton = styled.button<{ $danger?: boolean; $primary?: boolean }>`
  padding: 5px 12px;
  border: 1px solid
    ${({ $danger, $primary }) =>
      $danger
        ? 'var(--void-status-danger)'
        : $primary
          ? 'var(--void-accent-cool)'
          : 'var(--void-border-soft)'};
  border-radius: ${Radius.Small};
  background: ${({ $primary }) => ($primary ? 'var(--void-accent-soft)' : 'transparent')};
  color: ${({ $danger, $primary }) =>
    $danger
      ? 'var(--void-status-danger)'
      : $primary
        ? 'var(--void-accent-cool)'
        : 'var(--void-fg-1)'};
  font-size: ${FontSize.Small};
  cursor: pointer;

  &:hover:not(:disabled) {
    background: var(--surface-control-bg-hover);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/** 二次确认条 */
const ConfirmBar = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
  padding: 6px 10px;
  border-radius: ${Radius.Small};
  background: color-mix(in srgb, var(--void-status-danger) 14%, transparent);
`;

/** 确认文案 */
const ConfirmText = styled.span`
  flex: 1 1 auto;
  color: var(--void-status-danger);
  font-size: ${FontSize.Small};
`;

/** 错误提示 */
const ErrorText = styled.div`
  margin-top: 6px;
  color: var(--void-status-danger);
  font-size: ${FontSize.XSmall};
`;

/** 消息滚动区 */
const DetailBody = styled.div`
  flex: 1 1 auto;
  min-height: 0;
  overflow-y: auto;
  padding: 10px 14px 16px;
  color: var(--void-fg-1);
  scrollbar-width: thin;
  scrollbar-color: var(--void-scrollbar-thumb) transparent;

  &::-webkit-scrollbar {
    width: 8px;
  }

  &::-webkit-scrollbar-thumb {
    background: var(--void-scrollbar-thumb);
    border-radius: ${Radius.Full};
  }

  &::-webkit-scrollbar-thumb:hover {
    background: var(--void-scrollbar-thumb-hover);
  }
`;

/** 状态提示（加载/空） */
const Hint = styled.div`
  padding: 24px 10px;
  color: var(--void-fg-3);
  font-size: ${FontSize.Small};
  text-align: center;
`;

/** 用户消息行（气泡靠右） */
const UserRow = styled.div`
  display: flex;
  justify-content: flex-end;
  margin: 8px 0;
`;

/** 用户消息气泡 */
const UserBubble = styled.div`
  max-width: 78%;
  padding: 8px 12px;
  border: 1px solid var(--void-border-soft);
  border-radius: ${Radius.Large};
  background: var(--surface-bubble-user);
  color: var(--void-fg-0);
  font-size: ${FontSize.Small};
  line-height: 20px;
  white-space: pre-wrap;
  word-break: break-word;
`;

/** 助手消息块 */
const AssistantBlock = styled.div`
  margin: 8px 0;
  color: var(--void-fg-1);
  font-size: ${FontSize.Small};
  line-height: 20px;
`;

/** 提取消息展示文本（content 为空时回退 parts 的文本/引用） */
const extractMessageText = (message: ChatMessage): string => {
  const direct = (message.content ?? '').trim();
  if (direct) {
    return message.content;
  }
  const texts: string[] = [];
  for (const part of message.parts ?? []) {
    if (part.kind === 'text') {
      texts.push(part.text);
    } else if (part.kind === 'file_ref' || part.kind === 'image_ref') {
      texts.push(`@${part.relPath}`);
    }
  }
  return texts.join(' ').trim();
};

/** 任务详情入参 */
export type TaskDetailProps = {
  /** 当前选中会话（含工作区名；null=未选择） */
  thread: PetTaskSelectedThread | null;
  /** 历史消息 */
  messages: ChatMessage[];
  /** 详情加载中 */
  loading: boolean;
  /** 详情错误 */
  error: string | null;
  /** 终止进行中 */
  aborting: boolean;
  /** 终止错误 */
  abortError: string | null;
  /** 打开 ide 进行中 */
  opening: boolean;
  /** 在 ide 中打开会话 */
  onOpenIde: (threadId: string) => void;
  /** 终止会话 */
  onAbort: (threadId: string) => void;
  /** 清除终止错误 */
  onClearAbortError: () => void;
};

/** 任务详情面板（只读文本对话 + 打开 ide / 终止会话） */
export const TaskDetail: React.FC<TaskDetailProps> = ({
  thread,
  messages,
  loading,
  error,
  aborting,
  abortError,
  opening,
  onOpenIde,
  onAbort,
  onClearAbortError,
}) => {
  /** 终止二次确认态 */
  const [confirming, setConfirming] = useState(false);

  /** 点击终止（先进入二次确认） */
  const handleAbortClick = useCallback(() => {
    onClearAbortError();
    setConfirming(true);
  }, [onClearAbortError]);

  /** 确认终止 */
  const handleConfirmAbort = useCallback(() => {
    if (!thread) {
      return;
    }
    setConfirming(false);
    onAbort(thread.row.id);
  }, [onAbort, thread]);

  /** 取消终止 */
  const handleCancelAbort = useCallback(() => {
    setConfirming(false);
  }, []);

  /** 在 ide 中打开 */
  const handleOpenIde = useCallback(() => {
    if (thread) {
      onOpenIde(thread.row.id);
    }
  }, [onOpenIde, thread]);

  /** 可见消息（剔除系统旁注与空内容；content 为空时回退 parts 文本） */
  const visibleMessages = useMemo(
    () =>
      messages
        .filter(
          (message) =>
            message.meta?.asyncJob == null &&
            message.meta?.compaction == null &&
            message.meta?.compactionDivider == null,
        )
        .map((message) => ({
          id: message.id,
          role: message.role,
          text: extractMessageText(message),
        }))
        .filter((message) => message.text.length > 0),
    [messages],
  );

  /** 未选择会话空态 */
  if (!thread) {
    return (
      <DetailShell>
        <Hint>选择左侧会话查看详情</Hint>
      </DetailShell>
    );
  }

  /** 运行中时长文案 */
  const runningText =
    thread.row.running && thread.row.startedAt !== null
      ? formatRunningDuration(thread.row.startedAt)
      : null;

  return (
    <DetailShell>
      <DetailHeader>
        <TitleRow>
          <DetailTitle title={thread.row.title}>{thread.row.title}</DetailTitle>
          {thread.row.running && <RunningBadge>运行中</RunningBadge>}
        </TitleRow>
        <MetaRow>
          <MetaText title={thread.workspaceName}>工作区：{thread.workspaceName}</MetaText>
          {runningText && <MetaText>{runningText}</MetaText>}
        </MetaRow>
        <ActionRow>
          <ActionButton
            type="button"
            $primary
            disabled={opening}
            onClick={handleOpenIde}
          >
            {opening ? '打开中…' : '在 IDE 中打开'}
          </ActionButton>
          <ActionButton
            type="button"
            $danger
            disabled={!thread.row.running || aborting}
            title={thread.row.running ? '终止该会话' : '仅运行中的会话可终止'}
            onClick={handleAbortClick}
          >
            {aborting ? '终止中…' : '终止会话'}
          </ActionButton>
        </ActionRow>
        {confirming && (
          <ConfirmBar>
            <ConfirmText>确认终止该会话？</ConfirmText>
            <ActionButton type="button" $danger disabled={aborting} onClick={handleConfirmAbort}>
              确认终止
            </ActionButton>
            <ActionButton type="button" disabled={aborting} onClick={handleCancelAbort}>
              取消
            </ActionButton>
          </ConfirmBar>
        )}
        {abortError && <ErrorText>{abortError}</ErrorText>}
        {error && <ErrorText>{error}</ErrorText>}
      </DetailHeader>
      <DetailBody>
        {loading && <Hint>加载中…</Hint>}
        {!loading && visibleMessages.length === 0 && <Hint>暂无消息</Hint>}
        {!loading &&
          visibleMessages.map((message, index) =>
            message.role === 'user' ? (
              <UserRow key={message.id ?? `user-${index}`}>
                <UserBubble>{message.text}</UserBubble>
              </UserRow>
            ) : (
              <AssistantBlock key={message.id ?? `assistant-${index}`}>
                <Suspense fallback={<Hint>加载渲染器…</Hint>}>
                  <ChatMarkdown content={message.text} />
                </Suspense>
              </AssistantBlock>
            ),
          )}
      </DetailBody>
    </DetailShell>
  );
};
