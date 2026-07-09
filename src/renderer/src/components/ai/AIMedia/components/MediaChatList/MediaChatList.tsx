import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import type { BubbleListProps } from '@ant-design/x';
import {
  VideoCameraOutlined,
  PictureOutlined,
  CustomerServiceOutlined,
} from '@ant-design/icons';
import type { AIMediaMessage, AIMediaTask } from '../../types';
import type { AIMediaPromptItem } from '../../consts/prompts';
import { Wrapper as ChatWrapper } from '../../styles';
import { MediaChatPlaceholder } from './MediaChatPlaceholder';
import { MediaBubbleList } from './MediaBubbleList';

type MediaChatListProps = {
  kind: 'image' | 'video' | 'music';
  messages: AIMediaMessage[];
  tasks: Record<string, AIMediaTask>;
  prompts: AIMediaPromptItem[];
  onPromptClick: (text: string) => void;
  onRegenerate: (messageKey: string) => void;
  onRetryPolling?: (taskId: string) => void;
  onDeleteMessage: (messageKey: string) => void;
  renderAssistantContent: (
    message: Extract<AIMediaMessage, { role: 'assistant' }>,
  ) => React.ReactNode;
};

export const MediaChatList: React.FC<MediaChatListProps> = ({
  kind,
  messages,
  tasks,
  prompts,
  onPromptClick,
  onRegenerate,
  onRetryPolling,
  onDeleteMessage,
  renderAssistantContent,
}) => {
  const wrapperRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = wrapperRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length]);

  const promptItems = useMemo(
    () =>
      prompts.map((p) => ({
        key: p.key,
        label: p.title,
        description: p.description,
      })),
    [prompts],
  );

  const promptGroups = useMemo(() => {
    if (promptItems.length <= 3) {
      return [{ key: 'media-left', items: promptItems }];
    }
    const mid = Math.ceil(promptItems.length / 2);
    return [
      { key: 'media-left', items: promptItems.slice(0, mid) },
      { key: 'media-right', items: promptItems.slice(mid) },
    ];
  }, [promptItems]);

  const kindMeta = useMemo(() => {
    if (kind === 'image') {
      return {
        icon: <PictureOutlined style={{ fontSize: 28 }} />,
        title: '对话式生图',
      };
    }
    if (kind === 'video') {
      return {
        icon: <VideoCameraOutlined style={{ fontSize: 28 }} />,
        title: '对话式生视频',
      };
    }
    return {
      icon: <CustomerServiceOutlined style={{ fontSize: 28 }} />,
      title: '对话式生音乐',
    };
  }, [kind]);

  const lastAssistantKey = useMemo(() => {
    const list = messages.filter((m) => m.role === 'assistant');
    return list.length > 0 ? list[list.length - 1].key : null;
  }, [messages]);

  const lastUserKey = useMemo(() => {
    const list = messages.filter((m) => m.role === 'user');
    return list.length > 0 ? list[list.length - 1].key : null;
  }, [messages]);

  const pickCopyText = useCallback(
    (messageKey: string) => {
      const msg = messages.find((m) => m.key === messageKey);
      if (!msg) return '';
      if (msg.role === 'user') return msg.content;
      if (msg.content.type === 'text') return msg.content.text;
      const task = tasks[msg.content.taskId];
      if (!task) return '';

      if (task.kind === 'image') {
        const images = task.images.length > 0 ? task.images.join('\n') : '';
        return [task.prompt, images].filter(Boolean).join('\n');
      }

      if (task.kind === 'video') {
        return [task.prompt, task.videoUrl].filter(Boolean).join('\n');
      }

      const audios = task.audios.length > 0 ? task.audios.join('\n') : '';
      return [task.prompt, audios].filter(Boolean).join('\n');
    },
    [messages, tasks],
  );

  const handleCopy = useCallback(
    async (messageKey: string) => {
      await navigator.clipboard.writeText(pickCopyText(messageKey));
    },
    [pickCopyText],
  );

  const getTaskByMessageKey = useCallback(
    (messageKey: string) => {
      const msg = messages.find((m) => m.key === messageKey);
      if (!msg) return undefined;
      if (msg.role !== 'assistant') return undefined;
      if (msg.content.type !== 'task') return undefined;
      return tasks[msg.content.taskId];
    },
    [messages, tasks],
  );

  const handleRetryTaskProgress = useCallback(
    (messageKey: string) => {
      const task = getTaskByMessageKey(messageKey);
      if (!task) return;
      onRetryPolling?.(task.id);
    },
    [getTaskByMessageKey, onRetryPolling],
  );

  const items: BubbleListProps['items'] = useMemo(() => {
    return messages.map((m) => ({
      ...m,
      typing: false,
      content: m.role === 'assistant' ? renderAssistantContent(m) : m.content,
    }));
  }, [messages, renderAssistantContent]);

  const handleCopyClick = useCallback(
    (messageKey: string) => {
      void handleCopy(messageKey);
    },
    [handleCopy],
  );

  return (
    <ChatWrapper ref={wrapperRef}>
      {messages.length === 0 ? (
        <MediaChatPlaceholder
          kindTitle={kindMeta.title}
          promptGroups={promptGroups}
          onPromptClick={onPromptClick}
        />
      ) : (
        <MediaBubbleList
          kind={kind}
          items={items}
          lastAssistantKey={lastAssistantKey}
          lastUserKey={lastUserKey}
          onRetryTaskProgress={handleRetryTaskProgress}
          onRegenerate={onRegenerate}
          onCopy={handleCopyClick}
          onDelete={onDeleteMessage}
        />
      )}
    </ChatWrapper>
  );
};
