import { memo, useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Popover } from '../../../../../../../../../components/Popover';
import { Icon } from '../../../../../../../../../components/General';
import { CommonFileItem } from '../../../../../../../../../apis/commonFiles';
import { commonFilePathToUrl } from '../utils/fileUrl';

// info 常用文件预览浮层容器ID
export const COMMON_FILES_PREVIEW_PORTAL_ID = 'common-files-preview-portal';

// info 预览浮层样式常量，避免每次渲染创建新引用
const PREVIEW_POPOVER_STYLES = {
  root: { padding: 0 },
  container: {
    padding: 12,
    background: 'var(--theme-glass-bg)',
  },
} as const;

// info 常用文件预览图标参数
export type CommonFilesPreviewIconProps = {
  item: CommonFileItem;
  iconSize: number;
  fill?: boolean;
};

// info 常用文件预览图标
export const CommonFilesPreviewIcon = memo(function CommonFilesPreviewIcon({
  item,
  iconSize,
  fill = false,
}: CommonFilesPreviewIconProps) {
  // info 预览加载是否失败
  const [previewFailed, setPreviewFailed] = useState(false);

  // info 是否允许展示悬浮预览
  const canPreview = item.mediaKind === 'image' || item.mediaKind === 'video';

  // info 文件后缀角标文本
  const fileExtLabel = useMemo(() => {
    if (!item.ext) return '';

    return item.ext.replace(/^\./, '').toLowerCase();
  }, [item.ext]);

  // info 预览源文件路径
  const previewSourcePath = useMemo(() => {
    if (!canPreview) return '';

    if (item.mediaKind === 'video') {
      return item.path;
    }

    return item.previewPath ?? item.path;
  }, [canPreview, item.mediaKind, item.path, item.previewPath]);

  // info 预览加载地址
  const previewUrl = useMemo(() => {
    if (!canPreview || previewFailed || !previewSourcePath) return '';

    return commonFilePathToUrl(previewSourcePath);
  }, [canPreview, previewFailed, previewSourcePath]);

  // info 标记预览加载失败
  const handlePreviewError = useCallback(() => {
    setPreviewFailed(true);
  }, []);

  // info 悬浮层挂载容器
  const getPopupContainer = useCallback(() => {
    return (
      document.getElementById(COMMON_FILES_PREVIEW_PORTAL_ID) ?? document.body
    );
  }, []);

  // info 文件切换时重置预览失败状态
  useEffect(() => {
    setPreviewFailed(false);
  }, [item.id, previewSourcePath]);

  // info 悬浮预览内容
  const previewContent = useMemo(() => {
    if (!previewUrl) return null;

    if (item.mediaKind === 'video') {
      return (
        <PreviewFrame>
          <PreviewVideo
            src={previewUrl}
            muted
            autoPlay
            loop
            playsInline
            preload="metadata"
            onError={handlePreviewError}
          />
        </PreviewFrame>
      );
    }

    return (
      <PreviewFrame>
        <PreviewImage
          src={previewUrl}
          alt={item.name}
          draggable={false}
          onError={handlePreviewError}
        />
      </PreviewFrame>
    );
  }, [handlePreviewError, item.mediaKind, item.name, previewUrl]);

  // info 图标内容
  const iconContent = useMemo(() => {
    return (
      <PreviewIconBox $fill={fill} $iconSize={iconSize}>
        <Icon
          className="dskIcon prtclk"
          src={item.iconPath}
          pr
          width={iconSize}
          menu="app"
        />
        {fileExtLabel ? <ExtBadge $fill={fill}>{fileExtLabel}</ExtBadge> : null}
      </PreviewIconBox>
    );
  }, [fileExtLabel, fill, iconSize, item.iconPath]);

  if (!previewContent) {
    return iconContent;
  }

  return (
    <Popover
      placement="right"
      content={previewContent}
      mouseEnterDelay={0.15}
      color="var(--theme-glass-bg)"
      getPopupContainer={getPopupContainer}
      styles={PREVIEW_POPOVER_STYLES}
      arrow={false}
      zIndex={15003}
    >
      {iconContent}
    </Popover>
  );
});

// info 图标触发容器
const PreviewIconBox = styled.span<{ $fill: boolean; $iconSize: number }>`
  position: relative;
  width: ${({ $fill, $iconSize }) => ($fill ? '100%' : `${$iconSize}px`)};
  height: ${({ $fill, $iconSize }) => ($fill ? '100%' : `${$iconSize}px`)};
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  overflow: hidden;
  border-radius: ${({ $fill, $iconSize }) =>
    $fill ? 'inherit' : `${Math.max(6, Math.round($iconSize * 0.22))}px`};
`;

// info 文件后缀角标
const ExtBadge = styled.span<{ $fill: boolean }>`
  position: absolute;
  top: ${({ $fill }) => ($fill ? '4px' : '3px')};
  left: ${({ $fill }) => ($fill ? '4px' : '3px')};
  z-index: 1;
  max-width: calc(100% - 8px);
  overflow: hidden;
  padding: 2px 5px;
  border-radius: 999px;
  color: var(--theme-window-text-primary);
  background: rgba(0, 0, 0, 0.46);
  font-size: 10px;
  font-weight: 600;
  line-height: 1;
  text-overflow: ellipsis;
  white-space: nowrap;
  pointer-events: none;
  backdrop-filter: blur(6px);
`;

// info 悬浮预览外层容器
const PreviewFrame = styled.div`
  width: 320px;
  height: 220px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  border-radius: 12px;
  background: var(--theme-window-surface-soft);
`;

// info 图片预览内容
const PreviewImage = styled.img`
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
`;

// info 视频预览内容
const PreviewVideo = styled.video`
  width: 100%;
  height: 100%;
  display: block;
  object-fit: contain;
  background: #000;
`;
