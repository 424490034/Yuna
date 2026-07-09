// 消息列表主容器 — 使用 Bubble.List 渲染消息列表，集成 Think/ThoughtChain 和 XMarkdown
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
// 样式组件
import styled from 'styled-components';
// Bubble 气泡组件 + Actions 操作栏
import { Actions, Bubble } from '@ant-design/x';
// Bubble.List 类型定义
import type { BubbleListProps, BubbleItemType } from '@ant-design/x';
// Ant Design 组件
import { Avatar, Checkbox } from 'antd';
// Ant Design 图标
import {
  DeleteOutlined,
  EditOutlined,
  ReloadOutlined,
  TranslationOutlined,
  UserOutlined,
  WindowsOutlined,
} from '@ant-design/icons';
// 消息列表 Props 类型
import type { MessagesProps } from './types';
// 消息数据类型
import type { YuanUIMessage } from '../types/message';
// 气泡内容渲染组件（Think + XMarkdown）
import { BubbleContent } from './components/BubbleContent';
// 消息编辑器组件
import { MessageEditor } from './MessageEditor';
// 系统提示消息组件
import { Prompt } from './Prompt';
// 对话导航组件
import ChatNavigation from './ChatNavigation';
// 多选操作栏组件
import { MultiSelectActionBar } from './MultiSelectActionBar';
// 共享样式组件
import { ScrollToBottomButton as ScrollButton } from './shared';
// 上下文 hooks
import { useChatContext, useV2Chat, useTranslationOverlaySetter } from '../context';
// 字体大小常量
import { FontSize } from '../../../../styles/FontSize';

/** 消息容器 — 相对定位，确保 Bubble.List 有足够高度可正常滚动 */
const MessagesWrapper = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  flex: 1;
  overflow: hidden;
  background: #1a1a1a;
`;

/** 回到底部按钮箭头图标 */
const ArrowDown = styled.span`
  font-size: ${FontSize.Medium};
  line-height: 1;
`;

/** 多选行容器 — Checkbox + 消息内容水平排列 */
const MultiSelectRow = styled.div`
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
`;

/** 多选复选框容器 — 固定宽度不收缩 */
const CheckboxWrap = styled.div`
  padding-top: 4px;
  flex-shrink: 0;
`;

/** Bubble.List ref 接口（对齐 @ant-design/x BubbleListRef） */
interface BubbleListHandle {
  /** 根 DOM 元素 */
  nativeElement: HTMLDivElement;
  /** 滚动容器 DOM 元素 */
  scrollBoxNativeElement: HTMLDivElement;
  /** 滚动到指定位置 */
  scrollTo: (o: {
    key?: string | number;
    top?: number | 'bottom' | 'top';
    behavior?: ScrollBehavior;
    block?: ScrollLogicalPosition;
  }) => void;
}

/** Messages 组件 — 使用 Bubble.List 渲染消息列表 */
const Messages: React.FC<MessagesProps> = ({
  messages,
  isStreaming,
  loadOlder,
  hasOlder,
  topicId: _topicId,
}) => {
  // Bubble.List ref
  const listRef = useRef<BubbleListHandle>(null);
  // info 滚动重试 rAF 句柄，用于卸载时取消未完成的重试
  const scrollRafRef = useRef<number | null>(null);
  // 是否显示回到底部按钮
  const [showScrollBtn, setShowScrollBtn] = useState(false);
  // 当前编辑中的消息 ID
  const [editingId, setEditingId] = useState<string | null>(null);
  // 上下文 hooks
  const chatCtx = useChatContext();
  const overrides = useV2Chat();
  const translationSetter = useTranslationOverlaySetter();
  // 多选状态
  const isMultiSelect = chatCtx?.isMultiSelectMode ?? false;
  // 已选消息 ID 集合（useMemo 避免每次渲染创建新 Set）
  const selectedIds = useMemo(
    () => chatCtx?.selectedMessageIds ?? new Set<string>(),
    [chatCtx?.selectedMessageIds],
  );
  const selectedCount = chatCtx?.selectedCount ?? 0;

  // 消息 ID → 消息映射，供 Actions 回调查找
  const msgMap = useMemo(() => {
    const m = new Map<string, YuanUIMessage>();
    for (const msg of messages) m.set(msg.id, msg);
    return m;
  }, [messages]);

  // 最后一条 assistant 消息 ID，控制 typing 和 footer
  const lastAiId = useMemo(() => {
    const ai = messages.filter((m) => m.role === 'assistant');
    return ai.length > 0 ? ai[ai.length - 1].id : null;
  }, [messages]);

  // 编辑保存
  const onSaveEdit = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
      setEditingId(null);
    },
    [overrides],
  );

  // 编辑保存并重发
  const onResendEdit = useCallback(
    async (id: string, content: string) => {
      await overrides?.editMessage(id, content);
      await overrides?.resend(id);
      setEditingId(null);
    },
    [overrides],
  );

  // 取消编辑
  const onCancelEdit = useCallback(() => setEditingId(null), []);

  // 批量删除
  const onDeleteSelected = useCallback(async () => {
    if (!chatCtx || !overrides) return;
    await chatCtx.deleteSelectedMessages(async (ids) => {
      for (const id of ids) await overrides.deleteMessage(id);
    });
  }, [chatCtx, overrides]);

  // 取消多选
  const onCancelMultiSelect = useCallback(
    () => chatCtx?.exitMultiSelectMode(),
    [chatCtx],
  );

  // 滚动到底部
  const scrollToBottom = useCallback(() => {
    // info 取消上一次未完成的滚动重试，避免多个 rAF 链并行
    if (scrollRafRef.current != null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
    // info Bubble.List 内部 scrollBoxDom 通过 ref callback 的 setState 异步就绪
    // info 二次进入时 messages 已由模块级 sessionStore 持久化，useEffect 立即触发滚动，
    // info 此时 scrollBoxNativeElement 可能尚未就绪，直接调用 scrollTo 会在库内部对 undefined 解构 scrollHeight 报错
    // info 故先校验就绪状态，未就绪时下一帧重试
    function tryScroll() {
      const handle = listRef.current;
      if (!handle?.scrollBoxNativeElement) {
        scrollRafRef.current = requestAnimationFrame(tryScroll);
        return;
      }
      scrollRafRef.current = null;
      handle.scrollTo({ top: 'bottom', behavior: 'smooth' });
    }
    tryScroll();
  }, []);

  // info 新消息到达时自动滚动到底部
  useEffect(() => {
    if (messages.length > 0) {
      scrollToBottom();
    }
  }, [messages.length, scrollToBottom]);

  // info 卸载时取消未完成的滚动重试，避免对已卸载组件调用 scrollTo
  useEffect(() => {
    return () => {
      if (scrollRafRef.current != null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, []);

  // 翻译消息
  const onTranslate = useCallback(
    (id: string) => {
      const msg = msgMap.get(id);
      if (!msg?.content || !translationSetter) return;
      translationSetter.setTranslationOverlay(id, {
        sourceText: msg.content,
        translatedText: '',
        targetLang: 'zh',
      });
    },
    [msgMap, translationSetter],
  );

  // 监听 Bubble.List 滚动，距底部 >100px 时显示回到底部按钮
  useEffect(() => {
    const el = listRef.current?.scrollBoxNativeElement;
    if (!el) return;
    const onScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = el;
      setShowScrollBtn(scrollHeight - scrollTop - clientHeight > 100);
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [messages]);

  // 渲染单条消息内容（编辑模式或正常内容）
  const renderContent = useCallback(
    (msg: YuanUIMessage) => {
      // 编辑模式：渲染 MessageEditor
      if (msg.id === editingId) {
        return (
          <MessageEditor
            message={msg}
            onSave={onSaveEdit}
            onResend={onResendEdit}
            onCancel={onCancelEdit}
          />
        );
      }
      // 正常模式：渲染 BubbleContent（Think + XMarkdown）
      // info 从 metadata 提取 Token 用量传入 BubbleContent
      const tokenUsage = msg.metadata?.totalTokens
        ? {
            inputTokens: msg.metadata.promptTokens ?? 0,
            outputTokens: msg.metadata.completionTokens ?? 0,
            totalTokens: msg.metadata.totalTokens,
          }
        : undefined;
      return (
        <BubbleContent
          parts={msg.parts}
          content={msg.content}
          isStreaming={isStreaming}
          role={msg.role as 'user' | 'assistant'}
          messageId={msg.id}
          lastAssistantId={lastAiId}
          tokenUsage={tokenUsage}
        />
      );
    },
    [editingId, isStreaming, onSaveEdit, onResendEdit, onCancelEdit, lastAiId],
  );

  // 分离 system 消息，构建 Bubble.List items
  const { sysMsgs, items } = useMemo(() => {
    const sys: YuanUIMessage[] = [];
    const list: BubbleItemType[] = [];
    const sorted = [...messages].sort((a, b) => a.createdAt - b.createdAt);
    for (const msg of sorted) {
      // system 消息单独收集
      if (msg.role === 'system') {
        sys.push(msg);
        continue;
      }
      // 渲染消息内容
      let bubbleContent: React.ReactNode = renderContent(msg);
      // 多选模式下在内容前添加 Checkbox
      if (isMultiSelect) {
        bubbleContent = (
          <MultiSelectRow>
            <CheckboxWrap>
              <Checkbox
                checked={selectedIds.has(msg.id)}
                onChange={() => chatCtx?.toggleMessageSelection(msg.id)}
              />
            </CheckboxWrap>
            <div style={{ flex: 1 }}>{bubbleContent}</div>
          </MultiSelectRow>
        );
      }
      list.push({
        key: msg.id,
        role: msg.role,
        content: bubbleContent,
      });
    }
    return { sysMsgs: sys, items: list };
  }, [messages, isMultiSelect, selectedIds, chatCtx, renderContent]);

  // 角色渲染配置 — assistant/user 的样式和操作按钮
  const roleConfig: BubbleListProps['role'] = useMemo(
    () => ({
      assistant: (data: BubbleItemType) => ({
        // info 仅最后一条空 assistant 显示 typing
        typing: data.key === lastAiId && isStreaming && !msgMap.get(String(data.key))?.content,
        header: 'AI',
        avatar: () => (
          <Avatar style={{ background: '#2c68ff' }} icon={<WindowsOutlined />} />
        ),
        footer:
          data.key === lastAiId ? (
            <Actions
              items={[
                {
                  key: 'copy',
                  actionRender: (
                    <Actions.Copy
                      text={msgMap.get(String(data.key))?.content ?? ''}
                    />
                  ),
                },
                {
                  key: 'translate',
                  icon: <TranslationOutlined />,
                  label: '翻译',
                },
                { key: 'retry', icon: <ReloadOutlined />, label: '重新生成' },
                {
                  key: 'delete',
                  icon: <DeleteOutlined />,
                  label: '删除',
                  danger: true,
                },
              ]}
              onClick={(item) => {
                const k = String(data.key);
                if (item.key === 'translate') onTranslate(k);
                if (item.key === 'retry') overrides?.regenerate(k);
                if (item.key === 'delete') overrides?.deleteMessage(k);
              }}
            />
          ) : undefined,
      }),
      user: (data: BubbleItemType) => ({
        placement: 'end' as const,
        header: '用户',
        avatar: () => (
          <Avatar style={{ background: '#2c68ff' }} icon={<UserOutlined />} />
        ),
        footer: (
          <Actions
            items={[
              {
                key: 'copy',
                actionRender: (
                  <Actions.Copy
                    text={msgMap.get(String(data.key))?.content ?? ''}
                  />
                ),
              },
              { key: 'edit', icon: <EditOutlined />, label: '编辑' },
              {
                key: 'delete',
                icon: <DeleteOutlined />,
                label: '删除',
                danger: true,
              },
            ]}
            onClick={(item) => {
              const k = String(data.key);
              if (item.key === 'edit') setEditingId(k);
              if (item.key === 'delete') overrides?.deleteMessage(k);
            }}
          />
        ),
      }),
    }),
    [lastAiId, isStreaming, msgMap, onTranslate, overrides],
  );

  return (
    <MessagesWrapper>
      {/* 对话导航 — 加载更多旧消息 */}
      <ChatNavigation
        hasOlder={hasOlder}
        isLoading={false}
        onLoadOlder={loadOlder}
      />
      {/* 系统提示消息 */}
      {sysMsgs.map((msg) => (
        <Prompt key={msg.id} message={msg} />
      ))}
      {/* 消息列表 — 设置 flex+overflow 确保正常滚动 */}
      <Bubble.List
        ref={listRef}
        items={items}
        role={roleConfig}
        styles={{ bubble: { maxWidth: '100%' } }}
        style={{ flex: 1, overflow: 'auto', height: '100%' }}
      />
      {/* 回到底部按钮 */}
      {showScrollBtn && (
        <ScrollButton onClick={scrollToBottom} aria-label="回到底部">
          <ArrowDown>&darr;</ArrowDown>
        </ScrollButton>
      )}
      {/* 多选模式操作栏 */}
      {isMultiSelect && (
        <MultiSelectActionBar
          selectedCount={selectedCount}
          onDelete={onDeleteSelected}
          onCancel={onCancelMultiSelect}
        />
      )}
    </MessagesWrapper>
  );
};

export { Messages };
export default Messages;
