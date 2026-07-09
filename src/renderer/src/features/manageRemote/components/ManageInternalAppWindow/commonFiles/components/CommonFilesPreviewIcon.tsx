import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { FileOutlined, FolderOutlined } from '@ant-design/icons';
import type { CommonFileItem } from '../../../../apis/commonFiles';
import { convertFilePath } from '../../../../utils/fileUrl';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 常用文件预览图标参数
export type CommonFilesPreviewIconProps = {
  item: CommonFileItem;
  iconSize: number;
  fill?: boolean;
};

// info 常用文件预览图标（简化版，使用 antd 图标 + 后缀角标）
export const CommonFilesPreviewIcon = memo(function CommonFilesPreviewIcon({
  item,
  iconSize,
}: CommonFilesPreviewIconProps) {
  // info 预览加载是否失败
  const [previewFailed, setPreviewFailed] = useState(false);

  // info 是否允许展示图片预览
  const showPreview = !previewFailed && item.mediaKind === 'image' && Boolean(item.previewPath);

  // info 预览地址
  const previewUrl = useMemo(() => {
    if (!showPreview) return undefined;

    return convertFilePath(item.previewPath);
  }, [item.previewPath, showPreview]);

  // info 标记预览加载失败
  const handlePreviewError = useCallback(() => {
    setPreviewFailed(true);
  }, []);

  // info 文件切换时重置预览失败状态
  useEffect(() => {
    setPreviewFailed(false);
  }, [item.id, item.previewPath]);

  return (
    <IconWrap $size={iconSize}>
      {previewUrl ? (
        <PreviewImg
          src={previewUrl}
          alt={item.name}
          onError={handlePreviewError}
        />
      ) : item.kind === 'folder' ? (
        <FolderOutlined style={{ fontSize: iconSize * 0.7, color: '#5AC8FA' }} />
      ) : (
        <FileOutlined style={{ fontSize: iconSize * 0.6, color: '#8E8E93' }} />
      )}
      {item.ext && item.kind !== 'folder' && (
        <ExtBadge>{item.ext.replace('.', '').toUpperCase()}</ExtBadge>
      )}
    </IconWrap>
  );
});

// info 图标外层容器
const IconWrap = styled.div<{ $size: number }>`
  width: ${(p) => p.$size}px;
  height: ${(p) => p.$size}px;
  display: flex;
  align-items: center;
  justify-content: center;
  position: relative;
`;

// info 预览图片
const PreviewImg = styled.img`
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: inherit;
`;

// info 文件后缀角标
const ExtBadge = styled.span`
  position: absolute;
  bottom: 2px;
  right: 2px;
  padding: 1px 4px;
  border-radius: 4px;
  background: rgba(0, 0, 0, 0.5);
  color: white;
  font-size: ${FontSize.XXSmall};
  font-weight: ${FontWeight.SemiBold};
  pointer-events: none;
`;
