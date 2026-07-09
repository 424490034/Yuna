// info FileCard — 文件附件卡片，所有 Agent 底层共享组件
// info 图片文件：使用浏览器原生标签 + antd Image/Spin + loading 状态实现图片加载与预览
// info 非图片文件：图标 + 文件名卡片展示

import { useState } from 'react';
import { FileOutlined } from '@ant-design/icons';
import { Image, Spin } from 'antd';
import styled from 'styled-components';
import { Color } from '../../../../../styles/Color';
import type { FilePart } from '../../types/parts';

// ─── Props ───

export interface FileCardProps {
  /** 文件 part（含 data URL / mediaType / filename） */
  part: FilePart;
}

// ─── 样式 ───

/** 文件卡片外层容器 */
const CardWrapper = styled.div`
  display: inline-flex;
  align-items: center;
  border-radius: 8px;
  border: 1px solid ${Color.BorderPrimary};
  background: ${Color.BackgroundSecondary};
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
  background: ${Color.BackgroundSecondary};
  z-index: 1;
`;

/** 非图片文件信息容器 */
const FileInfo = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  font-size: 12px;
  color: ${Color.TextSecondary};
  line-height: 1.4;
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

// ─── 非图片文件卡片 ───

/** 非图片文件展示：图标 + 文件名 + MIME 类型 */
function NonImageFileCard({ part }: FileCardProps) {
  return (
    <CardWrapper>
      <FileInfo>
        <FileOutlined style={{ fontSize: 16, flexShrink: 0 }} />
        <FileName title={part.filename}>{part.filename || '未知文件'}</FileName>
        <MediaTypeTag>{part.mediaType}</MediaTypeTag>
      </FileInfo>
    </CardWrapper>
  );
}

// ─── 主组件 ───

/** FileCard — 文件附件卡片，按 mediaType 自动分流图片/非图片渲染 */
export function FileCard({ part }: FileCardProps): JSX.Element {
  const isImage = part.mediaType.startsWith('image/');

  if (isImage) {
    return <ImageFileCard part={part} />;
  }
  return <NonImageFileCard part={part} />;
}