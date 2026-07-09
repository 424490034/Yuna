import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Flex, Progress, Typography } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import { filePathToFileUrl } from '../../utils/fileUrl';
import type { AIMediaTaskStatus } from '../../types';

type MediaTaskVideoProps = {
  status: AIMediaTaskStatus;
  videoUrl?: string;
  lastTaskResponse?: unknown;
  isHttpUrl: (path: string) => boolean;
  isFileUrl: (path: string) => boolean;
  onOpenPath: (path: string) => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const toPercent = (value: unknown): number | undefined => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    const percent = value > 1 ? value : value * 100;
    return Math.max(0, Math.min(100, Math.round(percent)));
  }
  if (typeof value !== 'string') return undefined;
  const raw = value.trim();
  if (!raw) return undefined;

  const isPercentText = raw.endsWith('%');
  const numText = isPercentText ? raw.slice(0, -1).trim() : raw;
  const num = Number.parseFloat(numText);
  if (!Number.isFinite(num)) return undefined;

  const percent = isPercentText ? num : num > 1 ? num : num * 100;
  return Math.max(0, Math.min(100, Math.round(percent)));
};

const extractProgressPercent = (data: unknown): number | undefined => {
  if (!isRecord(data)) return undefined;
  const dataRecord = isRecord(data.data) ? data.data : undefined;
  const dataDataRecord =
    dataRecord && isRecord(dataRecord.data) ? dataRecord.data : undefined;
  const resultRecord = isRecord(data.result) ? data.result : undefined;
  const taskRecord = isRecord(data.task) ? data.task : undefined;
  const innerTaskRecord =
    dataRecord && isRecord(dataRecord.task) ? dataRecord.task : undefined;

  const raw =
    data.progress ??
    dataRecord?.progress ??
    dataDataRecord?.progress ??
    resultRecord?.progress ??
    taskRecord?.progress ??
    innerTaskRecord?.progress;

  return toPercent(raw);
};

export const MediaTaskVideo: React.FC<MediaTaskVideoProps> = ({
  status,
  videoUrl,
  lastTaskResponse,
  isHttpUrl,
  isFileUrl,
  onOpenPath,
}) => {
  const emptyText = useMemo(() => {
    return status === 'running' ? '等待视频资源返回…' : '未返回视频资源';
  }, [status]);

  const progressPercent = useMemo(() => {
    return extractProgressPercent(lastTaskResponse);
  }, [lastTaskResponse]);

  const showProgress = useMemo(() => {
    return status === 'running' && progressPercent !== undefined;
  }, [progressPercent, status]);

  return (
    <VideoArea>
      {showProgress ? (
        <Progress percent={progressPercent} size="small" status="active" />
      ) : null}
      {videoUrl ? (
        <Flex vertical gap={8}>
          <video
            controls
            src={filePathToFileUrl(videoUrl)}
            style={{ width: '100%' }}
          />
          {!isHttpUrl(videoUrl) && !isFileUrl(videoUrl) ? (
            <Flex align="center" justify="space-between" gap={8}>
              <Typography.Text ellipsis style={{ maxWidth: 360 }}>
                {videoUrl}
              </Typography.Text>
              <Button
                size="small"
                icon={<FolderOpenOutlined />}
                onClick={() => onOpenPath(videoUrl)}
              />
            </Flex>
          ) : null}
        </Flex>
      ) : (
        <Typography.Text type="secondary">{emptyText}</Typography.Text>
      )}
    </VideoArea>
  );
};

const VideoArea = styled.div`
  margin-top: 12px;
  padding: 8px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  background: #fff;
`;
