import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import styled from 'styled-components';
import { Typography } from 'antd';
import { MediaHeader } from './components/MediaHeader/MediaHeader';
import { MediaChatList } from './components/MediaChatList/MediaChatList';
import { MediaInputArea } from './components/MediaInputArea/MediaInputArea';
import { MediaTaskBubble } from './components/MediaTaskBubble/MediaTaskBubble';
import { IMAGE_PROMPTS, MUSIC_PROMPTS, VIDEO_PROMPTS } from './consts/prompts';
import { useAIMediaRouter } from './hooks/useAIMediaRouter';
import { useAIMediaSessions } from './hooks/useAIMediaSessions';
import { useImageChat } from './hooks/useImageChat';
import { useMusicChat } from './hooks/useMusicChat';
import { useVideoChat } from './hooks/useVideoChat';
import type { AIMediaMessage, AIMediaTask } from './types';
import { Sidebar } from './components/MediaSidebar';
import { Color } from '../../../styles/Color';
import { AIMediaModelProvider } from './providers/aiModel';
import { AIMediaImageAttachmentsProvider } from './providers/imageAttachments';

const AIMediaInner = () => {
  const [{ route }, { setRoute }] = useAIMediaRouter();
  const { sidebar, sessions } = useAIMediaSessions(route);

  const [imageState, imageActions] = useImageChat({
    session: sessions.image,
  });
  const [musicState, musicActions] = useMusicChat({
    session: sessions.music,
  });
  const [videoState, videoActions] = useVideoChat({
    session: sessions.video,
  });

  const loadImageConversation = imageActions.loadConversation;
  const loadVideoConversation = videoActions.loadConversation;
  const loadMusicConversation = musicActions.loadConversation;

  const current = useMemo(() => {
    return route === 'image'
      ? {
          kind: 'image' as const,
          state: imageState,
          actions: imageActions,
          session: sessions.image,
          prompts: IMAGE_PROMPTS,
        }
      : route === 'video'
        ? {
            kind: 'video' as const,
            state: videoState,
            actions: videoActions,
            session: sessions.video,
            prompts: VIDEO_PROMPTS,
          }
        : {
            kind: 'music' as const,
            state: musicState,
            actions: musicActions,
            session: sessions.music,
            prompts: MUSIC_PROMPTS,
          };
  }, [
    imageActions,
    imageState,
    musicActions,
    musicState,
    route,
    sessions.image,
    sessions.music,
    sessions.video,
    videoActions,
    videoState,
  ]);

  const loadByRoute = useCallback(
    async (nextRoute: typeof route) => {
      if (nextRoute === 'image') {
        const active = await sessions.image.init();
        await loadImageConversation(active);
        return;
      }
      if (nextRoute === 'video') {
        const active = await sessions.video.init();
        await loadVideoConversation(active);
        return;
      }
      const active = await sessions.music.init();
      await loadMusicConversation(active);
    },
    [
      loadImageConversation,
      loadMusicConversation,
      sessions.image,
      sessions.music,
      sessions.video,
      loadVideoConversation,
    ],
  );

  const didInitRef = useRef(false);
  useEffect(() => {
    if (didInitRef.current) return;
    didInitRef.current = true;
    void loadByRoute(route);
  }, [loadByRoute, route]);

  const handleRouteChange = useCallback(
    (next: typeof route) => {
      setRoute(next);
      void loadByRoute(next);
    },
    [loadByRoute, setRoute],
  );

  const handleSidebarActiveChange = useCallback(
    async (key: string) => {
      await sidebar.onActiveChange(key);
      const active = current.session.getConversationByKey(key);
      await current.actions.loadConversation(active);
    },
    [current.actions, current.session, sidebar],
  );

  const handleSidebarAddConversation = useCallback(async () => {
    const active = await current.session.createConversation({
      name: '新对话',
      provider: null,
      inputValue: null,
    });
    await current.actions.loadConversation(active);
  }, [current.actions, current.session]);

  const handleSidebarDeleteConversation = useCallback(
    async (key: string) => {
      const shouldClear = key === sidebar.activeKey;
      await sidebar.onDeleteConversation(key);
      if (shouldClear) {
        await current.actions.loadConversation(undefined);
      }
    },
    [current.actions, sidebar],
  );

  const renderAssistantContent = useCallback(
    (msg: Extract<AIMediaMessage, { role: 'assistant' }>) => {
      const rawContent = (msg as unknown as { content?: unknown }).content;
      if (!rawContent || typeof rawContent !== 'object') {
        return <Typography.Text type="secondary">消息内容异常</Typography.Text>;
      }

      const type = (rawContent as { type?: unknown }).type;
      if (type === 'text') {
        const text = (rawContent as { text?: unknown }).text;
        return typeof text === 'string' ? text : '';
      }

      if (type !== 'task') {
        return <Typography.Text type="secondary">消息内容异常</Typography.Text>;
      }

      const taskId = (rawContent as { taskId?: unknown }).taskId;
      if (typeof taskId !== 'string' || !taskId) {
        return <Typography.Text type="secondary">任务信息异常</Typography.Text>;
      }

      const task = current.state.tasks[taskId] as AIMediaTask | undefined;
      if (!task) {
        return (
          <Typography.Text type="secondary">
            任务不存在或已被清理
          </Typography.Text>
        );
      }
      return (
        <MediaTaskBubble
          task={task}
          onRetryPolling={current.actions.retryPolling}
        />
      );
    },
    [current.actions.retryPolling, current.state.tasks],
  );

  return (
    <Root id="media-chat">
      <Sidebar
        conversations={sidebar.conversations}
        activeKey={sidebar.activeKey}
        onActiveChange={handleSidebarActiveChange}
        onAddConversation={handleSidebarAddConversation}
        onDeleteConversation={handleSidebarDeleteConversation}
        onRenameConversation={sidebar.onRenameConversation}
      />
      <Main>
        <MediaHeader route={route} onRouteChange={handleRouteChange} />
        <MediaChatList
          kind={current.kind}
          messages={current.state.messages}
          tasks={current.state.tasks}
          prompts={current.prompts}
          onPromptClick={current.actions.setInputValue}
          onRegenerate={current.actions.regenerate}
          onRetryPolling={current.actions.retryPolling}
          onDeleteMessage={current.actions.deleteMessage}
          renderAssistantContent={renderAssistantContent}
        />
        {current.kind === 'image' ? (
          <MediaInputArea
            kind="image"
            inputValue={current.state.inputValue}
            setInputValue={current.actions.setInputValue}
            loading={current.state.loading}
            onAbort={current.actions.abort}
            onSubmit={current.actions.send}
            provider={current.state.provider}
            onProviderChange={current.actions.setProvider}
          />
        ) : current.kind === 'video' ? (
          <MediaInputArea
            kind="video"
            inputValue={current.state.inputValue}
            setInputValue={current.actions.setInputValue}
            loading={current.state.loading}
            onAbort={current.actions.abort}
            onSubmit={current.actions.send}
            provider={current.state.provider}
            onProviderChange={current.actions.setProvider}
          />
        ) : (
          <MediaInputArea
            kind="music"
            inputValue={current.state.inputValue}
            setInputValue={current.actions.setInputValue}
            loading={current.state.loading}
            onAbort={current.actions.abort}
            onSubmit={current.actions.send}
            provider={current.state.provider}
            onProviderChange={current.actions.setProvider}
          />
        )}
      </Main>
    </Root>
  );
};

export const AIMedia = () => {
  return (
    <AIMediaModelProvider>
      <AIMediaImageAttachmentsProvider>
        <AIMediaInner />
      </AIMediaImageAttachmentsProvider>
    </AIMediaModelProvider>
  );
};

const Root = styled.div`
  height: 100%;
  width: 100%;
  display: flex;
  overflow-x: hidden;

  & *::selection,
  &::selection {
    background: ${Color.Primary} !important;
    color: ${Color.White} !important;
  }

  & * {
    user-select: text !important;
  }
`;

const Main = styled.div`
  height: 100%;
  width: 100%;
  display: flex;
  flex-direction: column;
`;
