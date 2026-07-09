import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Flex, Progress, Typography } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import { filePathToFileUrl } from '../../utils/fileUrl';
import type { AIMediaTaskStatus } from '../../types';

type MediaTaskAudioProps = {
  taskId: string;
  status: AIMediaTaskStatus;
  audioPaths: string[];
  lastTaskResponse?: unknown;
  isHttpUrl: (path: string) => boolean;
  isFileUrl: (path: string) => boolean;
  onOpenPath: (path: string) => void;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null;

const asString = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

const asNumber = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) ? value : undefined;

const asArray = (value: unknown): unknown[] | undefined =>
  Array.isArray(value) ? value : undefined;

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

type ExtractedTrack = {
  audioUrl: string;
  imageUrl?: string;
  title?: string;
  duration?: number;
  handle?: string;
};

const formatDuration = (seconds: number): string => {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.round(seconds);
  const m = Math.floor(total / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return `${mm}:${ss}`;
};

const extractTracks = (data: unknown): ExtractedTrack[] => {
  if (!isRecord(data)) return [];
  const dataRecord = isRecord(data.data) ? data.data : undefined;
  const list =
    asArray(data.data) ||
    asArray((dataRecord as Record<string, unknown> | undefined)?.data) ||
    asArray((dataRecord as Record<string, unknown> | undefined)?.clips) ||
    asArray((data as Record<string, unknown>).clips);
  if (!list) return [];

  const tracks = list
    .map((item) => {
      if (!isRecord(item)) return undefined;
      const audioUrl =
        asString(item.audio_url) ||
        asString(item.audioUrl) ||
        asString(item.mp3_url) ||
        asString(item.mp3Url);
      if (!audioUrl) return undefined;
      const imageUrl = asString(item.image_url) || asString(item.imageUrl);
      const title = asString(item.title);
      const handle = asString(item.handle) || asString(item.display_name);
      const duration = asNumber(item.duration);
      const track: ExtractedTrack = { audioUrl };
      if (imageUrl) track.imageUrl = imageUrl;
      if (title) track.title = title;
      if (handle) track.handle = handle;
      if (duration !== undefined) track.duration = duration;
      return track;
    })
    .filter((v): v is ExtractedTrack => Boolean(v));

  const seen = new Set<string>();
  return tracks.filter((t) => {
    if (seen.has(t.audioUrl)) return false;
    seen.add(t.audioUrl);
    return true;
  });
};

export const MediaTaskAudio: React.FC<MediaTaskAudioProps> = ({
  taskId,
  status,
  audioPaths,
  lastTaskResponse,
  isHttpUrl,
  isFileUrl,
  onOpenPath,
}) => {
  const emptyText = useMemo(() => {
    return status === 'running' ? '等待音频资源返回…' : '未返回音频资源';
  }, [status]);

  const progressPercent = useMemo(() => {
    return extractProgressPercent(lastTaskResponse);
  }, [lastTaskResponse]);

  const showProgress = useMemo(() => {
    return status === 'running' && progressPercent !== undefined;
  }, [progressPercent, status]);

  const tracks = useMemo(() => {
    return extractTracks(lastTaskResponse);
  }, [lastTaskResponse]);

  const trackByAudioUrl = useMemo(() => {
    const m = new Map<string, ExtractedTrack>();
    tracks.forEach((t) => m.set(t.audioUrl, t));
    return m;
  }, [tracks]);

  const resolvedAudioPaths = useMemo(() => {
    const list =
      audioPaths.length > 0 ? audioPaths : tracks.map((t) => t.audioUrl);
    const seen = new Set<string>();
    return list.filter((v) => {
      if (!v) return false;
      if (seen.has(v)) return false;
      seen.add(v);
      return true;
    });
  }, [audioPaths, tracks]);

  return (
    <AudioArea>
      <Flex vertical gap={12}>
        {showProgress ? (
          <Progress percent={progressPercent} size="small" status="active" />
        ) : null}

        {resolvedAudioPaths.length > 0 ? (
          <Flex vertical gap={12}>
            {resolvedAudioPaths.map((p, idx) => {
              const url = filePathToFileUrl(p);
              const track = trackByAudioUrl.get(p);
              const cover = track?.imageUrl
                ? filePathToFileUrl(track.imageUrl)
                : '';
              const durationText =
                typeof track?.duration === 'number'
                  ? formatDuration(track.duration)
                  : '';
              const titleText =
                track?.title || track?.handle
                  ? `${track?.title || ''}${track?.title && track?.handle ? ' · ' : ''}${track?.handle || ''}`
                  : '';
              return (
                <AudioItem key={`${taskId}-aud-${idx}`}>
                  {cover ? <Cover src={cover} alt={track?.title || p} /> : null}
                  <Flex vertical gap={8} style={{ flex: 1, minWidth: 0 }}>
                    {titleText || durationText ? (
                      <Flex gap={8} align="center" wrap="wrap">
                        {titleText ? (
                          <Typography.Text ellipsis style={{ maxWidth: 420 }}>
                            {titleText}
                          </Typography.Text>
                        ) : null}
                        {durationText ? (
                          <Typography.Text type="secondary">
                            {durationText}
                          </Typography.Text>
                        ) : null}
                      </Flex>
                    ) : null}

                    {url ? (
                      <audio controls src={url} style={{ width: '100%' }} />
                    ) : null}

                    <Flex gap={8} align="center" justify="space-between">
                      <Typography.Text ellipsis style={{ maxWidth: 420 }}>
                        {p}
                      </Typography.Text>
                      <Flex gap={8} align="center">
                        <Button
                          size="small"
                          href={url || undefined}
                          target="_blank"
                        >
                          下载
                        </Button>
                        {!isHttpUrl(p) && !isFileUrl(p) ? (
                          <Button
                            size="small"
                            icon={<FolderOpenOutlined />}
                            onClick={() => onOpenPath(p)}
                          />
                        ) : null}
                      </Flex>
                    </Flex>
                  </Flex>
                </AudioItem>
              );
            })}
          </Flex>
        ) : (
          <Typography.Text type="secondary">{emptyText}</Typography.Text>
        )}
      </Flex>
    </AudioArea>
  );
};

const AudioArea = styled.div`
  margin-top: 12px;
  padding: 8px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  background: #fff;
`;

const AudioItem = styled.div`
  display: flex;
  gap: 12px;
  padding: 8px;
  border: 1px solid rgba(0, 0, 0, 0.06);
  border-radius: 8px;
  background: #fff;
`;

const Cover = styled.img`
  width: 86px;
  height: 86px;
  border-radius: 8px;
  object-fit: cover;
  background: rgba(0, 0, 0, 0.03);
`;
