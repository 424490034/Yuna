/**
 * 图片查看器
 * 读取二进制图片数据并展示，支持点击切换缩放
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { LoadingOutlined, FileOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { Color } from '../../../../styles/Color';
import { FontSize } from '../../../../styles/FontSize';
import { readBinaryFile } from '../../lib/api-client';

/* 图片加载状态 */
type ImageLoadState =
  | { status: 'loading' }
  | { status: 'ready'; url: string }
  | { status: 'error'; message: string };

/* 图片容器 */
const ImageContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 240px;
  background: ${Color.BackgroundSecondary};
  border-radius: 8px;
  overflow: hidden;
  position: relative;
`;

/* 可缩放图片 */
const StyledImage = styled.img<{ $zoomed: boolean }>`
  display: block;
  max-width: 100%;
  max-height: calc(var(--ocw-h) * 0.7);
  object-fit: ${({ $zoomed }) => ($zoomed ? 'none' : 'contain')};
  cursor: ${({ $zoomed }) => ($zoomed ? 'zoom-out' : 'zoom-in')};
  transition: transform 0.2s ease;
`;

/* 状态提示 */
const StateHint = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 240px;
  color: ${Color.TextSecondary};
  font-size: ${FontSize.Medium};
  text-align: center;
`;

/* ImageViewer 属性 */
interface ImageViewerProps {
  /* 图片文件路径 */
  filePath: string;
  /* 文件 MIME 类型 */
  mimeType?: string;
  /* 文件名称 */
  fileName?: string;
}

/* 图片查看器组件 */
export function ImageViewer({ filePath, mimeType, fileName }: ImageViewerProps) {
  /* 图片加载状态 */
  const [imageState, setImageState] = useState<ImageLoadState>({ status: 'loading' });
  /* 缩放状态 */
  const [zoomed, setZoomed] = useState(false);

  /* 加载图片二进制数据 */
  useEffect(() => {
    let cancelled = false;
    let objectUrl: string | null = null;

    setImageState({ status: 'loading' });

    void readBinaryFile(filePath)
      .then((result) => {
        if (cancelled) return;
        if (!result.ok || !result.data) {
          setImageState({ status: 'error', message: '图片读取失败' });
          return;
        }
        const blobType = result.mimeType || mimeType || 'image/png';
        const nextObjectUrl = URL.createObjectURL(
          new Blob([new Uint8Array(result.data)], { type: blobType }),
        );
        if (cancelled) {
          URL.revokeObjectURL(nextObjectUrl);
          return;
        }
        objectUrl = nextObjectUrl;
        setImageState({ status: 'ready', url: nextObjectUrl });
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        const message = error instanceof Error ? error.message : String(error);
        setImageState({ status: 'error', message });
      });

    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [filePath, mimeType]);

  /* 点击切换缩放 */
  const handleImageClick = useCallback(() => {
    setZoomed((prev) => !prev);
  }, []);

  /* 错误消息 */
  const errorMessage = useMemo(() => {
    if (imageState.status !== 'error') return '';
    return imageState.message;
  }, [imageState]);

  /* 加载中状态 */
  if (imageState.status === 'loading') {
    return (
      <StateHint>
        <LoadingOutlined style={{ fontSize: 24 }} />
        <span>正在读取图片...</span>
      </StateHint>
    );
  }

  /* 错误状态 */
  if (imageState.status === 'error') {
    return (
      <StateHint>
        <FileOutlined style={{ fontSize: 24 }} />
        <span>{errorMessage}</span>
      </StateHint>
    );
  }

  return (
    <ImageContainer>
      <StyledImage
        src={imageState.url}
        alt={fileName || '图片预览'}
        $zoomed={zoomed}
        onClick={handleImageClick}
      />
    </ImageContainer>
  );
}
