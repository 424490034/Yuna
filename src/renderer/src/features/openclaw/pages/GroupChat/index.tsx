/**
 * GroupChat 群聊主页面
 * 整合 RoomList、ChatView、CreateRoomModal、MemberPanel、CompanyEditorDialog、TaskListPanel、TaskPublishDialog、MentionNotificationPanel 组件
 * 左侧房间列表 + 中间聊天视图 + 右侧面板布局
 */
import { useCallback, useMemo, useState } from 'react';
import {
  UnorderedListOutlined,
  SwapOutlined,
  BellOutlined,
} from '@ant-design/icons';
import { RoomList } from './components/RoomList';
import { ChatView } from './components/ChatView';
import { CreateRoomModal } from './components/CreateRoomModal';
import { MemberPanel } from './components/MemberPanel';
import { CompanyEditorDialog } from './components/CompanyEditorDialog';
import { CompanyPanel } from './components/CompanyPanel';
import { TaskListPanel } from './components/TaskListPanel';
import { TaskPublishDialog } from './components/TaskPublishDialog';
import { MentionNotificationPanel } from './components/MentionNotificationPanel';
import { OrchestrationPanel } from './components/OrchestrationPanel';
import { ErrorDecisionDialog } from './components/ErrorDecisionDialog';
import { RevisionDialog } from './components/RevisionDialog';
import { StrategySelector } from './components/StrategySelector';
import { StrategyPreviewDialog } from './components/StrategyPreviewDialog';
import { RepoImportModal } from './components/RepoImportModal';
import { RoleEditorDialog } from './components/RoleEditorDialog';
import { useRoomStore } from './stores/roomStore';
import { useSummaryStore } from './stores/summaryStore';
import { useOrchestrationStore } from './stores/orchestrationStore';
import {
  GroupChatWrapper,
  ChatAreaWrapper,
  EmptyChatArea,
  ChatToolbar,
  ToolbarBtn,
} from './GroupChatStyles';

/* 群聊主页面 */
export function GroupChat() {
  /* 创建房间弹窗显示状态 */
  const [createModalOpen, setCreateModalOpen] = useState(false);
  /* 成员面板可见状态 */
  const [memberPanelVisible, setMemberPanelVisible] = useState(false);
  /* 任务面板可见状态 */
  const [taskPanelVisible, setTaskPanelVisible] = useState(false);
  /* 提及通知面板可见状态 */
  const [mentionPanelVisible, setMentionPanelVisible] = useState(false);
  /* 策略选择器可见状态 */
  const [strategySelectorVisible, setStrategySelectorVisible] = useState(false);
  /* 公司面板可见状态 */
  const [companyPanelVisible, setCompanyPanelVisible] = useState(false);
  /* 当前活跃房间ID */
  const activeRoomId = useRoomStore((s) => s.activeRoomId);
  /* 重新执行对话框关联的任务ID */
  const revisionTaskId = useSummaryStore((s) => s.revisionTaskId);
  /* 编排面板可见状态 */
  const orchestrationPanelVisible = useOrchestrationStore(
    (s) => s.isOrchestrationPanelVisible,
  );
  /* 关闭编排面板 */
  const hideOrchestrationPanel = useOrchestrationStore(
    (s) => s.hideOrchestrationPanel,
  );

  /* 打开创建房间弹窗 */
  const handleOpenCreate = useCallback(() => {
    setCreateModalOpen(true);
  }, []);

  /* 关闭创建房间弹窗 */
  const handleCloseCreate = useCallback(() => {
    setCreateModalOpen(false);
  }, []);

  /* 关闭成员面板 */
  const handleCloseMemberPanel = useCallback(() => {
    setMemberPanelVisible(false);
  }, []);

  /* 切换成员面板可见性 */
  const handleToggleMemberPanel = useCallback(() => {
    setMemberPanelVisible((prev) => !prev);
  }, []);

  /* 切换任务面板可见性 */
  const handleToggleTaskPanel = useCallback(() => {
    setTaskPanelVisible((prev) => !prev);
  }, []);

  /* 关闭任务面板 */
  const handleCloseTaskPanel = useCallback(() => {
    setTaskPanelVisible(false);
  }, []);

  /* 切换提及通知面板可见性 */
  const handleToggleMentionPanel = useCallback(() => {
    setMentionPanelVisible((prev) => !prev);
  }, []);

  /* 关闭提及通知面板 */
  const handleCloseMentionPanel = useCallback(() => {
    setMentionPanelVisible(false);
  }, []);

  /* 关闭编排面板 */
  const handleCloseOrchestrationPanel = useCallback(() => {
    hideOrchestrationPanel();
  }, [hideOrchestrationPanel]);

  /* 切换策略选择器可见性 */
  const handleToggleStrategySelector = useCallback(() => {
    setStrategySelectorVisible((prev) => !prev);
  }, []);

  /* 关闭策略选择器 */
  const handleCloseStrategySelector = useCallback(() => {
    setStrategySelectorVisible(false);
  }, []);

  /* 切换公司面板可见性 */
  const handleToggleCompanyPanel = useCallback(() => {
    setCompanyPanelVisible((prev) => !prev);
  }, []);

  /* 关闭公司面板 */
  const handleCloseCompanyPanel = useCallback(() => {
    setCompanyPanelVisible(false);
  }, []);

  /* 跳转到提及消息（参照Botgroup.chat的ChatBubble滚动定位逻辑） */
  const handleNavigateToMention = useCallback((messageId: string) => {
    if (!messageId) return;
    /* 通过DOM ID定位消息元素并滚动到可见区域 */
    const messageEl = document.getElementById(`msg-${messageId}`);
    if (messageEl) {
      messageEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      /* 高亮闪烁提示 */
      messageEl.classList.add('mention-highlight');
      setTimeout(() => {
        messageEl.classList.remove('mention-highlight');
      }, 2000);
    }
  }, []);

  /* 是否有选中的房间 */
  const hasActiveRoom = useMemo(() => !!activeRoomId, [activeRoomId]);

  return (
    <GroupChatWrapper>
      {/* 左侧：房间列表 */}
      <RoomList
        onCreateClick={handleOpenCreate}
        onToggleMemberPanel={handleToggleMemberPanel}
        onToggleCompanyPanel={handleToggleCompanyPanel}
        onToggleTaskPanel={handleToggleTaskPanel}
      />

      {/* 右侧：聊天区域 */}
      {hasActiveRoom ? (
        <ChatAreaWrapper>
          <ChatToolbar>
            <ToolbarBtn
              icon={<UnorderedListOutlined />}
              onClick={handleToggleTaskPanel}
              title="任务面板"
            />
            <ToolbarBtn
              icon={<SwapOutlined />}
              onClick={handleToggleStrategySelector}
              title="策略选择"
            />
            <ToolbarBtn
              icon={<BellOutlined />}
              onClick={handleToggleMentionPanel}
              title="提及通知"
            />
          </ChatToolbar>
          <ChatView
            roomId={activeRoomId!}
            onOpenMentionPanel={handleToggleMentionPanel}
          />
          {/* 成员面板 */}
          <MemberPanel
            roomId={activeRoomId!}
            visible={memberPanelVisible}
            onClose={handleCloseMemberPanel}
          />
          {/* 任务面板 */}
          <TaskListPanel
            roomId={activeRoomId!}
            visible={taskPanelVisible}
            onClose={handleCloseTaskPanel}
          />
          {/* 提及通知面板（右侧） */}
          {mentionPanelVisible && (
            <MentionNotificationPanel
              roomId={activeRoomId!}
              visible={mentionPanelVisible}
              onClose={handleCloseMentionPanel}
              onNavigate={handleNavigateToMention}
            />
          )}
          {/* 编排面板（右侧） */}
          {orchestrationPanelVisible && (
            <OrchestrationPanel
              roomId={activeRoomId!}
              visible={orchestrationPanelVisible}
              onClose={handleCloseOrchestrationPanel}
            />
          )}
          {/* 策略选择器（右侧） */}
          {strategySelectorVisible && (
            <StrategySelector
              roomId={activeRoomId!}
              visible={strategySelectorVisible}
              onClose={handleCloseStrategySelector}
            />
          )}
        </ChatAreaWrapper>
      ) : (
        <EmptyChatArea>选择一个群聊房间开始对话</EmptyChatArea>
      )}

      {/* 创建房间弹窗 */}
      <CreateRoomModal open={createModalOpen} onClose={handleCloseCreate} />

      {/* 公司编辑弹窗 */}
      <CompanyEditorDialog />

      {/* 公司管理面板（右侧抽屉） */}
      <CompanyPanel
        visible={companyPanelVisible}
        onClose={handleCloseCompanyPanel}
      />

      {/* 任务发布弹窗 */}
      <TaskPublishDialog />

      {/* 错误决策对话框 */}
      <ErrorDecisionDialog roomId={activeRoomId ?? ''} />

      {/* 重新执行对话框（使用store中存储的任务ID） */}
      <RevisionDialog taskId={revisionTaskId} roomId={activeRoomId ?? ''} />

      {/* 策略预览对话框 */}
      <StrategyPreviewDialog roomId={activeRoomId ?? ''} />

      {/* 仓库导入对话框（角色管理面板入口） */}
      <RepoImportModal />

      {/* 角色编辑对话框 */}
      <RoleEditorDialog />
    </GroupChatWrapper>
  );
}
