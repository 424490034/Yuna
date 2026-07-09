import React, { useMemo } from 'react';
import styled from 'styled-components';
import { Button, Flex, Image, Typography } from 'antd';
import { FolderOpenOutlined } from '@ant-design/icons';
import { filePathToFileUrl } from '../../utils/fileUrl';
import type { AIMediaTaskStatus } from '../../types';

type MediaTaskImagesProps = {
  taskId: string;
  status: AIMediaTaskStatus;
  imagePaths: string[];
  isHttpUrl: (path: string) => boolean;
  isFileUrl: (path: string) => boolean;
  onOpenPath: (path: string) => void;
};

export const MediaTaskImages: React.FC<MediaTaskImagesProps> = ({
  taskId,
  status,
  imagePaths,
  isHttpUrl,
  isFileUrl,
  onOpenPath,
}) => {
  const emptyText = useMemo(() => {
    return status === 'running' ? '等待图片资源返回…' : '未返回图片资源';
  }, [status]);

  return (
    <Images>
      {imagePaths.length > 0 ? (
        imagePaths.map((p, idx) => {
          const url = filePathToFileUrl(p);
          const canOpen = !isHttpUrl(p) && !isFileUrl(p);
          return (
            <ImageItem key={`${taskId}-img-${idx}`}>
              {url ? (
                <Image width={160} height={160} src={url} alt={p} />
              ) : null}
              <Flex gap={8} align="center" justify="space-between">
                <Typography.Text ellipsis style={{ maxWidth: 220 }}>
                  {p}
                </Typography.Text>
                <Flex gap={8} align="center">
                  <Button size="small" href={url || undefined} target="_blank">
                    下载
                  </Button>
                  {canOpen ? (
                    <Button
                      size="small"
                      icon={<FolderOpenOutlined />}
                      onClick={() => onOpenPath(p)}
                    />
                  ) : null}
                </Flex>
              </Flex>
            </ImageItem>
          );
        })
      ) : (
        <Typography.Text type="secondary">{emptyText}</Typography.Text>
      )}
    </Images>
  );
};

const Images = styled.div`
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 12px;
  margin-top: 12px;
`;

const ImageItem = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid rgba(0, 0, 0, 0.08);
  border-radius: 8px;
  background: #fff;

  img {
    width: 100%;
    height: 160px;
    object-fit: cover;
    border-radius: 6px;
    background: rgba(0, 0, 0, 0.03);
  }
`;
