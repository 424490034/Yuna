// info FileCard — 文件附件卡片，所有 Agent 底层共享组件
// info variant='thumbnail'（默认）：图片走缩略图预览，非图片走图标卡片
// info variant='info'：所有文件统一以图标+文件名+路径卡片展示（用户消息场景，不渲染图片内容）

import { useState, type JSX } from 'react';
import { FileOutlined } from '@ant-design/icons';
import { Image, Spin } from 'antd';
import styled from 'styled-components';
import type { FilePart } from '../../types/parts';

// ─── Props ───

export interface FileCardProps {
  /** 文件 part（含 data URL / mediaType / filename / path） */
  part: FilePart;
  /** 展示模式：thumbnail=缩略图预览（assistant 默认），info=文件信息卡片（user 默认） */
  variant?: 'thumbnail' | 'info';
  /** 骨架屏模式：为 true 时显示占位 skeleton，用于 ImageBlock pending 态 */
  isPending?: boolean;
}

// ─── 样式 ───

/** 文件卡片外层容器 */
const CardWrapper = styled.div`
  display: inline-flex;
  align-items: center;
  border-radius: 10px;
  border: 0.5px solid var(--border-color);
  background: var(--card);
  overflow: hidden;
  max-width: 100%;
`;

/** 图片缩略图容器（内嵌浏览器原生 img + 加载中 Spin 蒙层） */
const ImageContainer = styled.div`
  position: relative;
  width: 200px;
  height: 200px;
  display: flex;
  align-items: center;
  justify-content: center;
`;

/** 加载中蒙层 */
const LoadingMask = styled.div`
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--background-secondary);
  z-index: 1;
`;

/** 文件信息容器（图标 + 文件名 + 路径） */
const FileInfo = styled.div`
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px 12px;
  font-size: 12px;
  color: var(--text-secondary);
  line-height: 1.4;
  min-width: 0;
`;

/** 文件名行（图标 + 名称 + MIME 标签） */
const FileNameRow = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/** 文件名称（省略号截断） */
const FileName = styled.span`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 160px;
`;

/** MIME 类型小标签 */
const MediaTypeTag = styled.span`
  flex-shrink: 0;
  font-size: 11px;
  opacity: 0.6;
`;

/** 文件路径（灰色小字，省略号截断） */
const FilePath = styled.span`
  font-size: 11px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
  opacity: 0.7;
`;

// ─── 骨架屏占位 ───

/** 骨架屏占位块 — 使用 CSS 变量 + pulse 动画，用于 ImageBlock pending 态 */
const SkeletonPlaceholder = styled.div`
  width: 200px;
  height: 200px;
  border-radius: 8px;
  background: var(--background-secondary);
  animation: skeleton-pulse 1.5s ease-in-out infinite;

  @keyframes skeleton-pulse {
    0%,
    100% {
      opacity: 0.4;
    }
    50% {
      opacity: 0.8;
    }
  }
`;

// ─── 图片文件卡片 ───

/** 图片文件缩略图 — 使用 antd Image（内部渲染浏览器原生 img）+ Spin loading */
function ImageFileCard({ part }: FileCardProps) {
  // info loading 状态：初始 true，Image 加载完成后通过 onLoad/onError 置 false
  const [loading, setLoading] = useState(true);

  return (
    <CardWrapper>
      <ImageContainer>
        {/* info loading 中展示 Spin 旋转进度 */}
        {loading && (
          <LoadingMask>
            <Spin size="small" />
          </LoadingMask>
        )}
        {/* info antd Image 内部使用浏览器原生 <img> 标签，自带点击预览/缩放 */}
        {/* info onLoad/onError 通过透传 ImgHTMLAttributes 到达原生 img，驱动 loading 态 */}
        <Image
          src={part.url}
          alt={part.filename || '图片'}
          width={200}
          height={200}
          style={{
            objectFit: 'cover',
            borderRadius: 8,
            display: loading ? 'none' : 'block',
          }}
          onLoad={() => setLoading(false)}
          onError={() => setLoading(false)}
        />
      </ImageContainer>
    </CardWrapper>
  );
}

// ─── 文件信息卡片（info 模式） ───

/** 文件信息卡片：图标 + 文件名 + 路径（不渲染图片内容，用于用户消息场景） */
function FileInfoCard({ part }: FileCardProps) {
  return (
    <CardWrapper>
      <FileInfo>
        <FileNameRow>
          <FileOutlined style={{ fontSize: 16, flexShrink: 0 }} />
          <FileName title={part.filename}>{part.filename || '未知文件'}</FileName>
          <MediaTypeTag>{part.mediaType}</MediaTypeTag>
        </FileNameRow>
        {/* info 有路径时展示本地路径 */}
        {part.path && <FilePath title={part.path}>{part.path}</FilePath>}
      </FileInfo>
    </CardWrapper>
  );
}

// ─── 主组件 ───

/** FileCard — 文件附件卡片，按 variant 和 mediaType 分流渲染 */
export function FileCard({ part, variant = 'thumbnail', isPending }: FileCardProps): JSX.Element {
  // info pending 态：渲染骨架屏占位
  if (isPending) {
    return <SkeletonPlaceholder />;
  }

  // info info 模式：所有文件统一以文件信息卡片展示（不渲染图片内容）
  if (variant === 'info') {
    return <FileInfoCard part={part} />;
  }

  // info thumbnail 模式：图片走缩略图预览，非图片走文件信息卡片
  const isImage = part.mediaType.startsWith('image/');
  if (isImage) {
    return <ImageFileCard part={part} />;
  }
  return <FileInfoCard part={part} />;
}
