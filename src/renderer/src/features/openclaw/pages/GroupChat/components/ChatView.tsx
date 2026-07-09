/**
 * 聊天视图组件
 * 整合消息列表、消息气泡、消息输入、Gateway事件监听、强制响应、提及通知
 * 支持消息历史加载、流式响应、@提及强制响应、滚动到底部
 */
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { DownOutlined, MessageOutlined } from '@ant-design/icons';
import { Button } from 'antd';
import { useMessageStore } from '../stores/messageStore';
import { useSummaryStore } from '../stores/summaryStore';
import { useGroupMessageSend, useGroupMessageHistory } from '../../../apis';
import { useRelTracker } from '../hooks/useRelTracker';
import { useGroupChatGatewayEvents } from '../hooks/useGroupChatGatewayEvents';
import { useForceResponse } from '../hooks/useForceResponse';
import { MessageBubble } from './MessageBubble';
import { MessageInput } from './MessageInput';
import { DeliveryReportCard } from './DeliveryReportCard';
import { MentionNotificationBadge } from './MentionNotificationBadge';
import { GroupMessageStatus, GroupMessageSenderType } from '../types/message';
import type { GroupMessage } from '../types/message';
import {
  ChatViewWrapper,
  MessageListScroll,
  LoadingHint,
  EmptyChatState,
  EmptyChatIcon,
  EmptyChatText,
  EmptyChatSubText,
  DateDivider,
  DateDividerText,
  DateDividerLine,
  ScrollToBottomBtn,
  ChatHeader,
  ChatHeaderTitle,
  ChatHeaderActions,
} from './ChatViewStyles';

/* 组件属性 */
interface ChatViewProps {
  /* 当前房间ID */
  roomId: string;
  /* 打开提及通知面板回调 */
  onOpenMentionPanel?: () => void;
}

/* 格式化日期 */
function formatDate(timestamp: number): string {
  const date = new Date(timestamp);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  if (isToday) return '今天';
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  const isYesterday = date.toDateString() === yesterday.toDateString();
  if (isYesterday) return '昨天';
  return `${date.getMonth() + 1}月${date.getDate()}日`;
}

/* 判断是否需要日期分隔线 */
function needDateDivider(
  prev: GroupMessage | null,
  curr: GroupMessage,
): boolean {
  if (!prev) return true;
  const prevDate = new Date(prev.createdAt).toDateString();
  const currDate = new Date(curr.createdAt).toDateString();
  return prevDate !== currDate;
}

/* 聊天视图组件 */
export const ChatView: React.FC<ChatViewProps> = ({
  roomId,
  onOpenMentionPanel,
}) => {
  /* Store状态 */
  const messages = useMessageStore((s) => s.messages);
  const loading = useMessageStore((s) => s.loading);
  const hasMore = useMessageStore((s) => s.hasMore);
  const streamingByAgent = useMessageStore((s) => s.streamingByAgent);
  const setMessages = useMessageStore((s) => s.setMessages);
  const appendMessage = useMessageStore((s) => s.appendMessage);
  const prependMessages = useMessageStore((s) => s.prependMessages);
  const setLoading = useMessageStore((s) => s.setLoading);
  const setHasMore = useMessageStore((s) => s.setHasMore);
  const setError = useMessageStore((s) => s.setError);
  const setCurrentRoomId = useMessageStore((s) => s.setCurrentRoomId);
  const clearMessages = useMessageStore((s) => s.clearMessages);
  const setReplyToId = useMessageStore((s) => s.setReplyToId);

  /* 汇总Store状态 */
  const currentSummary = useSummaryStore((s) => s.currentSummary);

  /* 是否展示交付报告卡片 */
  const showDeliveryReport = useMemo(
    () =>
      !!currentSummary &&
      currentSummary.roomId === roomId &&
      [
        'architect_merging',
        'pm_generating',
        'awaiting_acceptance',
        'revision_requested',
        'accepted',
        'failed',
      ].includes(currentSummary.phase),
    [currentSummary, roomId],
  );

  /* 交付报告关联的任务ID */
  const deliveryTaskId = useMemo(
    () => currentSummary?.taskId ?? '',
    [currentSummary],
  );

  /* API Hooks */
  const [sendResponse, sendMessageFetch] = useGroupMessageSend();
  const [historyResponse, loadHistoryFetch] = useGroupMessageHistory();

  /* Gateway SSE事件监听（接入messageStore流式处理） */
  useGroupChatGatewayEvents();

  /* 强制响应Hook */
  const { trigger: triggerForceResponse } = useForceResponse(roomId);

  /* 关系事件追踪（参照agents-uni/chat的RelTracker） */
  const { inferFromMessage } = useRelTracker();

  /* 用ref保存loadHistoryFetch避免useEffect无限循环 */
  const loadHistoryRef = useRef(loadHistoryFetch);
  loadHistoryRef.current = loadHistoryFetch;
  const processedHistoryDataRef = useRef<unknown>(null);
  const processedHistoryErrorRef = useRef<unknown>(null);
  const historyLoadModeRef = useRef<'replace' | 'prepend'>('replace');

  /* 滚动容器ref */
  const scrollRef = useRef<HTMLDivElement>(null);
  /* 是否显示滚动到底部按钮 */
  const [showScrollBtn, setShowScrollBtn] = React.useState(false);
  /* 是否正在发送 */
  const [sending, setSending] = React.useState(false);

  /* 是否有Agent正在流式响应 */
  const isAnyStreaming = useMemo(
    () => Object.values(streamingByAgent).some((s) => s.isStreaming),
    [streamingByAgent],
  );

  /* 切换房间时加载消息历史 */
  useEffect(() => {
    if (roomId) {
      setCurrentRoomId(roomId);
      setLoading(true);
      historyLoadModeRef.current = 'replace';
      loadHistoryRef.current({ data: { roomId, cursor: null, limit: 50 } });
    } else {
      clearMessages();
    }
    return () => {
      clearMessages();
    };
  }, [roomId, setCurrentRoomId, setLoading, clearMessages]);

  /* 处理历史消息响应 */
  useEffect(() => {
    if (
      historyResponse.data?.success &&
      historyResponse.data.data &&
      processedHistoryDataRef.current !== historyResponse.data
    ) {
      processedHistoryDataRef.current = historyResponse.data;
      const result = historyResponse.data.data;
      if (historyLoadModeRef.current === 'prepend') {
        prependMessages(result.messages);
      } else {
        setMessages(result.messages);
      }
      for (const msg of result.messages) {
        if (msg.senderType === GroupMessageSenderType.Agent && msg.roleId) {
          const textBlock = msg.content.find((b) => b.type === 'text');
          if (textBlock?.text) {
            inferFromMessage(
              msg.roleId,
              'user',
              roomId,
              msg.id,
              textBlock.text,
            );
          }
        }
      }
      setHasMore(result.hasMore);
      setLoading(false);
    }
    if (
      historyResponse.error &&
      processedHistoryErrorRef.current !== historyResponse.error
    ) {
      processedHistoryErrorRef.current = historyResponse.error;
      setError(historyResponse.error.message ?? '加载历史消息失败');
      setLoading(false);
    }
  }, [
    historyResponse.data,
    historyResponse.error,
    roomId,
    setMessages,
    prependMessages,
    setHasMore,
    setLoading,
    setError,
    inferFromMessage,
  ]);

  /* 处理发送消息响应（含@提及强制响应触发） */
  useEffect(() => {
    if (sendResponse.data?.success && sendResponse.data.data) {
      const result = sendResponse.data.data;
      /* 添加用户消息到列表 */
      if (result.userMessage) {
        appendMessage(result.userMessage);
      }
      /* 为每个Agent创建流式占位消息 */
      for (const binding of result.agentBindings) {
        const agentMsg: GroupMessage = {
          id:
            result.agentMessageIds[result.agentBindings.indexOf(binding)] ??
            `msg_agent_${Date.now()}`,
          roomId,
          senderType: GroupMessageSenderType.Agent,
          senderId: binding.agentId,
          senderName: binding.agentName ?? binding.agentId,
          senderAvatar: null,
          roleId: binding.roleId,
          status: GroupMessageStatus.Streaming,
          content: [],
          relatedTaskId: null,
          replyToId: null,
          createdAt: Date.now() + 1,
          runId: null,
        };
        appendMessage(agentMsg);
        /* 对被@提及的角色触发强制响应 */
        const userText =
          result.userMessage?.content?.find((b) => b.type === 'text')?.text ??
          '';
        triggerForceResponse(
          binding.roleId,
          binding.agentId,
          userText,
          result.userMessage?.id ?? '',
          roomId,
        );
      }
      setSending(false);
    }
    /* 发送消息业务失败时重置发送状态 */
    if (sendResponse.data && !sendResponse.data.success) {
      setError(sendResponse.data.error?.message ?? null);
      setSending(false);
    }
    /* 发送消息网络错误时重置发送状态，防止永久sending */
    if (sendResponse.error) {
      setError(sendResponse.error.message ?? '发送消息失败');
      setSending(false);
    }
  }, [
    sendResponse.data,
    sendResponse.error,
    roomId,
    appendMessage,
    setError,
    triggerForceResponse,
  ]);

  /* 滚动到底部 */
  const scrollToBottom = useCallback(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, []);

  /* 新消息时自动滚动到底部 */
  useEffect(() => {
    scrollToBottom();
  }, [messages.length, scrollToBottom]);

  /* 监听滚动位置 */
  const handleScroll = useCallback(() => {
    if (!scrollRef.current) return;
    const { scrollTop, scrollHeight, clientHeight } = scrollRef.current;
    const isNearBottom = scrollHeight - scrollTop - clientHeight < 100;
    setShowScrollBtn(!isNearBottom);
  }, []);

  /* 加载更多历史消息 */
  const handleLoadMore = useCallback(() => {
    if (loading || !hasMore) return;
    const oldestMsg = messages[0];
    historyLoadModeRef.current = 'prepend';
    loadHistoryFetch({
      data: {
        roomId,
        cursor: oldestMsg?.id ?? null,
        limit: 50,
      },
    });
  }, [loading, hasMore, messages, roomId, loadHistoryFetch]);

  /* 发送消息（含@提及角色ID） */
  const handleSend = useCallback(
    (text: string, replyToId: string | null, mentionRoleIds: string[]) => {
      setSending(true);
      sendMessageFetch({ data: { roomId, text, replyToId, mentionRoleIds } });
      setReplyToId(null);
    },
    [roomId, sendMessageFetch, setReplyToId],
  );

  /* 点击回复引用 */
  const handleReplyClick = useCallback(
    (messageId: string) => {
      setReplyToId(messageId);
    },
    [setReplyToId],
  );

  /* 获取消息的回复内容 */
  const getReplyContent = useCallback(
    (replyToId: string | null): string | null => {
      if (!replyToId) return null;
      const msg = messages.find((m) => m.id === replyToId);
      if (!msg) return null;
      const textBlock = msg.content.find((b) => b.type === 'text');
      return textBlock?.text ?? msg.senderName;
    },
    [messages],
  );

  /* 是否为空状态 */
  const isEmpty = useMemo(
    () => !loading && messages.length === 0,
    [loading, messages],
  );

  return (
    <ChatViewWrapper>
      {/* 聊天头部（含提及通知徽章） */}
      <ChatHeader>
        <ChatHeaderTitle>群聊</ChatHeaderTitle>
        <ChatHeaderActions>
          <MentionNotificationBadge
            roomId={roomId}
            onClick={onOpenMentionPanel ?? (() => {})}
          />
        </ChatHeaderActions>
      </ChatHeader>

      {/* 消息列表 */}
      <MessageListScroll ref={scrollRef} onScroll={handleScroll}>
        {/* 加载更多 */}
        {hasMore && (
          <Button type="link" block onClick={handleLoadMore} loading={loading}>
            {loading ? '' : '加载更多消息'}
          </Button>
        )}
        {loading && messages.length > 0 && <LoadingHint>加载中...</LoadingHint>}

        {/* 空状态 */}
        {isEmpty ? (
          <EmptyChatState>
            <EmptyChatIcon>
              <MessageOutlined />
            </EmptyChatIcon>
            <EmptyChatText>暂无消息</EmptyChatText>
            <EmptyChatSubText>发送第一条消息开始群聊</EmptyChatSubText>
          </EmptyChatState>
        ) : (
          /* 消息列表 */
          messages.map((msg, idx) => {
            const prevMsg = idx > 0 ? messages[idx - 1] : null;
            const showDivider = needDateDivider(prevMsg, msg);
            const streaming = streamingByAgent[msg.senderId];
            const replyContent = getReplyContent(msg.replyToId);
            return (
              <React.Fragment key={msg.id}>
                {showDivider && (
                  <DateDivider>
                    <DateDividerLine />
                    <DateDividerText>
                      {formatDate(msg.createdAt)}
                    </DateDividerText>
                    <DateDividerLine />
                  </DateDivider>
                )}
                <MessageBubble
                  message={msg}
                  streamingState={streaming}
                  replyToContent={replyContent}
                  onReplyClick={handleReplyClick}
                />
              </React.Fragment>
            );
          })
        )}

        {/* 交付报告卡片（汇总完成后在消息流底部展示） */}
        {showDeliveryReport && (
          <DeliveryReportCard taskId={deliveryTaskId} roomId={roomId} />
        )}
      </MessageListScroll>

      {/* 滚动到底部按钮 */}
      {showScrollBtn && (
        <ScrollToBottomBtn onClick={scrollToBottom}>
          <DownOutlined />
        </ScrollToBottomBtn>
      )}

      {/* 消息输入 */}
      <MessageInput
        onSend={handleSend}
        isStreaming={isAnyStreaming || sending}
      />
    </ChatViewWrapper>
  );
};
