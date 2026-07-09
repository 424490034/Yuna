import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { Button, Flex, Tag, Typography } from 'antd';
import { CopyOutlined } from '@ant-design/icons';
import type { AIMediaTask } from '../../types';
import { useDesktopOpenFile } from '../../../../../apis/desktop';
import {
  IMAGE_PROVIDER_LABEL,
  MUSIC_PROVIDER_LABEL,
  VIDEO_PROVIDER_LABEL,
} from '../../consts/prompts';
import { MediaTaskImages } from './MediaTaskImages';
import { MediaTaskVideo } from './MediaTaskVideo';
import { MediaTaskAudio } from './MediaTaskAudio';

type MediaTaskBubbleProps = {
  task: AIMediaTask;
  onRetryPolling?: (taskId: string) => void;
};

const statusText: Record<AIMediaTask['status'], string> = {
  running: '生成中',
  success: '已完成',
  error: '失败',
};

export const MediaTaskBubble: React.FC<MediaTaskBubbleProps> = ({
  task,
  onRetryPolling,
}) => {
  const [, openFile] = useDesktopOpenFile();

  const isHttpUrl = useCallback(
    (path: string) => /^https?:\/\//i.test(path),
    [],
  );

  const isFileUrl = useCallback((path: string) => /^file:\/\//i.test(path), []);

  const providerLabel = useMemo(() => {
    if (task.kind === 'image') return IMAGE_PROVIDER_LABEL[task.provider];
    if (task.kind === 'video') return VIDEO_PROVIDER_LABEL[task.provider];
    return MUSIC_PROVIDER_LABEL[task.provider];
  }, [task.kind, task.provider]);

  const kindLabel = useMemo(() => {
    if (task.kind === 'image') return '图片';
    if (task.kind === 'video') return '视频';
    return '音乐';
  }, [task.kind]);

  const canRetryPolling = useMemo(() => {
    if (task.status !== 'error') return false;
    if (!task.errorMessage) return false;
    if (!task.errorMessage.includes('轮询超时')) return false;
    return Boolean(onRetryPolling);
  }, [onRetryPolling, task.errorMessage, task.status]);

  const handleRetryPolling = useCallback(() => {
    onRetryPolling?.(task.id);
  }, [onRetryPolling, task.id]);

  const handleOpenPath = useCallback(
    async (path: string) => {
      await openFile({
        data: {
          path,
        },
      });
    },
    [openFile],
  );

  const handleCopyJson = useCallback(async () => {
    const text = JSON.stringify(
      {
        id: task.id,
        kind: task.kind,
        provider: task.provider,
        prompt: task.prompt,
        status: task.status,
        request: task.request,
        createResponse: task.createResponse,
        lastTaskResponse: task.lastTaskResponse,
        errorMessage: task.errorMessage,
      },
      null,
      2,
    );

    await navigator.clipboard.writeText(text);
  }, [
    task.createResponse,
    task.errorMessage,
    task.id,
    task.kind,
    task.lastTaskResponse,
    task.prompt,
    task.provider,
    task.request,
    task.status,
  ]);

  return (
    <Wrapper>
      <Flex gap={8} align="center" wrap="wrap">
        <Tag>{kindLabel}</Tag>
        <Tag color="blue">{providerLabel}</Tag>
        <Tag
          color={
            task.status === 'success'
              ? 'green'
              : task.status === 'error'
                ? 'red'
                : 'default'
          }
        >
          {statusText[task.status]}
        </Tag>
        <Button size="small" icon={<CopyOutlined />} onClick={handleCopyJson}>
          复制JSON
        </Button>
        {canRetryPolling ? (
          <Button size="small" onClick={handleRetryPolling}>
            再次轮询
          </Button>
        ) : null}
      </Flex>

      <Typography.Paragraph style={{ margin: '8px 0 0 0' }}>
        {task.prompt}
      </Typography.Paragraph>

      {task.status === 'error' && task.errorMessage ? (
        <Typography.Text type="danger">{task.errorMessage}</Typography.Text>
      ) : null}

      {task.kind === 'image' ? (
        <MediaTaskImages
          taskId={task.id}
          status={task.status}
          imagePaths={task.images.filter((v) => Boolean(v.trim()))}
          isHttpUrl={isHttpUrl}
          isFileUrl={isFileUrl}
          onOpenPath={(p) => void handleOpenPath(p)}
        />
      ) : task.kind === 'video' ? (
        <MediaTaskVideo
          status={task.status}
          videoUrl={task.videoUrl}
          lastTaskResponse={task.lastTaskResponse ?? task.createResponse}
          isHttpUrl={isHttpUrl}
          isFileUrl={isFileUrl}
          onOpenPath={(p) => void handleOpenPath(p)}
        />
      ) : (
        <MediaTaskAudio
          taskId={task.id}
          status={task.status}
          audioPaths={task.audios.filter((v) => Boolean(v.trim()))}
          lastTaskResponse={task.lastTaskResponse ?? task.createResponse}
          isHttpUrl={isHttpUrl}
          isFileUrl={isFileUrl}
          onOpenPath={(p) => void handleOpenPath(p)}
        />
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
`;
