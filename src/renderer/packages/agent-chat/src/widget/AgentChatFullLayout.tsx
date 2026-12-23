// full 形态：左侧会话列表 + 右侧对话流（sidebar 默认）
import React, { useMemo } from 'react';
import styled from 'styled-components';
import type { AgentChatSlots } from '../types/surface';
import type { EditorChatRailProps } from '../components/shell/EditorChatRail';
import type { YunaPanelProps } from '../runtime/types';
import { useI18n } from '../i18n/I18nContext';
import { EmbeddedChatDock } from '../runtime/EmbeddedChatDock';

// 左右两栏根容器
const FullRoot = styled.div`
  display: flex;
  flex-direction: row;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
  background: var(--void-bg-0);
`;

// 左侧会话列表列
const ThreadsColumn = styled.aside`
  display: flex;
  flex-direction: column;
  width: 260px;
  min-width: 200px;
  min-height: 0;
  border-right: 1px solid var(--void-border-soft);
  background: var(--void-bg-1);
`;

// 列表头部（搜索 + 新建会话）
const ThreadsHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px;
  border-bottom: 1px solid var(--void-border-soft);
`;

// 会话搜索输入框
const ThreadSearchInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-sm);
  background: var(--void-bg-0);
  color: var(--void-fg-0);
  font-size: 12px;
  outline: none;
`;

// 新建会话按钮
const NewThreadButton = styled.button`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--void-border-soft);
  border-radius: var(--void-radius-sm);
  background: var(--void-bg-0);
  color: var(--void-fg-1);
  cursor: pointer;
  font-size: 16px;
  line-height: 1;

  &:disabled {
    opacity: 0.5;
    cursor: default;
  }
`;

// 会话列表滚动区
const ThreadsScroll = styled.div`
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 6px;
`;

// 分组标题
const GroupLabel = styled.div`
  padding: 8px 6px 4px;
  font-size: 12px;
  color: var(--void-fg-3);
`;

// 空列表提示
const EmptyHint = styled.div`
  padding: 12px 6px;
  font-size: 12px;
  color: var(--void-fg-3);
`;

// full 形态属性
export interface AgentChatFullLayoutProps {
  // 顶栏属性（会话搜索词与分组数据复用）
  rail: EditorChatRailProps;
  // 面板必填属性
  panel: YunaPanelProps;
  // 面板插槽
  slots?: AgentChatSlots;
}

// 左侧会话列表 + 右侧对话流
export const AgentChatFullLayout: React.FC<AgentChatFullLayoutProps> = ({ rail, panel, slots }) => {
  // 翻译函数
  const { t } = useI18n();

  // 会话分组（今日 / 归档）与渲染行
  const { todayThreads, archivedThreads, renderThreadItem } = rail;

  // 空态内容：会话列表为空时提示
  const emptyHint = useMemo(
    () => (todayThreads.length === 0 && archivedThreads.length === 0 ? <EmptyHint>{t('app.newAgent')}</EmptyHint> : null),
    [archivedThreads.length, t, todayThreads.length],
  );

  return (
    <FullRoot>
      <ThreadsColumn className="agent-chat-threads">
        <ThreadsHeader>
          <ThreadSearchInput
            value={rail.threadSearch}
            onChange={(event) => rail.onThreadSearchChange(event.target.value)}
            placeholder={t('app.editorChatSearchThreads')}
            aria-label={t('app.editorChatSearchThreads')}
          />
          <NewThreadButton
            type="button"
            title={t('app.newAgent')}
            aria-label={t('app.newAgent')}
            onClick={() => {
              void rail.onNewThread();
            }}
          >
            +
          </NewThreadButton>
        </ThreadsHeader>
        <ThreadsScroll>
          {todayThreads.length > 0 ? <GroupLabel>{t('app.today')}</GroupLabel> : null}
          {todayThreads.map((thread) => renderThreadItem(thread))}
          {archivedThreads.length > 0 ? <GroupLabel>{t('app.archived')}</GroupLabel> : null}
          {archivedThreads.map((thread) => renderThreadItem(thread))}
          {emptyHint}
        </ThreadsScroll>
      </ThreadsColumn>
      <EmbeddedChatDock
        rail={rail}
        panel={panel}
        aboveMessages={slots?.aboveMessages}
        senderPrefix={slots?.senderPrefix}
        headerExtra={slots?.headerExtra}
        footer={slots?.footer}
      />
    </FullRoot>
  );
};
