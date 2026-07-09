import React, { memo, useCallback, useMemo } from 'react';
import { Avatar } from 'antd';
import {
  PictureOutlined,
  PlayCircleOutlined,
  PoweroffOutlined,
  VideoCameraOutlined,
} from '@ant-design/icons';
import styled from 'styled-components';
import type { DesktopWallpaperModel } from '../../../../apis/wallpaper';
import { useWallpaperMediaConfigContext } from '../../../../providers/WallpaperMediaConfigContext';
import { convertFilePath } from '../../../../utils/fileUrl';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

// info 壁纸卡片属性
interface WallpaperCardProps {
  // info 壁纸数据
  wallpaper: DesktopWallpaperModel;
}

// info Avatar 组件样式常量，避免每次渲染创建新对象
const AVATAR_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--theme-accent-green)',
};

// info 视频类型标识图标尺寸
const TYPE_BADGE_ICON_SIZE: React.CSSProperties = { fontSize: 10 };

/** 壁纸卡片，使用 memo 避免父组件状态变化时不必要的重渲染 */
export const WallpaperCard = memo(function WallpaperCard({
  wallpaper,
}: WallpaperCardProps) {
  // info 本地壁纸媒体配置上下文（用于切换当前窗口的壁纸）
  const { updateControl } = useWallpaperMediaConfigContext();

  // info 是否为视频壁纸
  const isVideo = useMemo(() => {
    return wallpaper.wallpaperType === 'video' || !!wallpaper.videoPath;
  }, [wallpaper.videoPath, wallpaper.wallpaperType]);

  // info 壁纸预览地址（通过 HTTP 代理转换本地路径）
  const previewUrl = useMemo(() => {
    return convertFilePath(wallpaper.videoPreviewPath || wallpaper.imagePath);
  }, [wallpaper.videoPreviewPath, wallpaper.imagePath]);

  // info 点击切换当前窗口的壁纸（本地切换，由 ManageWallpaperMedia 监听 playId 变化自动渲染）
  const handleClick = useCallback(() => {
    updateControl({
      playId: wallpaper.id,
      playVideoPath: wallpaper.videoPath,
    });
  }, [updateControl, wallpaper.id, wallpaper.videoPath]);

  return (
    <CardWrap onClick={handleClick}>
      <PreviewWrap>
        {previewUrl ? (
          <PreviewImage
            src={previewUrl}
            alt={wallpaper.name}
            loading="lazy"
            decoding="async"
          />
        ) : (
          <EmptyPreview>暂无预览</EmptyPreview>
        )}

        <TypeBadge>
          {isVideo ? (
            <VideoCameraOutlined style={TYPE_BADGE_ICON_SIZE} />
          ) : (
            <PictureOutlined style={TYPE_BADGE_ICON_SIZE} />
          )}
        </TypeBadge>

        <PlayOverlay>
          {isVideo ? <PlayCircleOutlined /> : <PictureOutlined />}
        </PlayOverlay>
      </PreviewWrap>

      <ContentWrap>
        <WallpaperName title={wallpaper.name}>{wallpaper.name}</WallpaperName>

        <AuthorWrap>
          <Avatar
            size={20}
            icon={<PictureOutlined />}
            style={AVATAR_STYLE}
          />
          <AuthorText>本地壁纸</AuthorText>
        </AuthorWrap>

        <FooterWrap>
          <SwitchText>
            <PoweroffOutlined style={{ fontSize: 12 }} />
            切换
          </SwitchText>
          <TagText>
            {wallpaper.tags ? wallpaper.tags.split(',')[0] : 'Wallpaper'}
          </TagText>
        </FooterWrap>
      </ContentWrap>
    </CardWrap>
  );
});

// info 卡片外层容器
const CardWrap = styled.div`
  position: relative;
  width: 100%;
  overflow: hidden;
  border: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.08));
  border-radius: 20px;
  background: var(--theme-window-surface-soft, #fafafa);
  box-shadow: inset 0 1px 0 var(--theme-window-highlight, rgba(255, 255, 255, 0.6));
  cursor: pointer;
  transition:
    background 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;

  &:hover {
    background: var(--theme-window-surface-strong, #f0f0f0);
    box-shadow:
      inset 0 1px 0 var(--theme-window-highlight, rgba(255, 255, 255, 0.6)),
      0 14px 34px var(--theme-window-shadow, rgba(0, 0, 0, 0.12));
    transform: translateY(-5px);
  }

  &:active {
    transform: scale(0.98);
  }
`;

// info 预览图容器
const PreviewWrap = styled.div`
  position: relative;
  height: 180px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.18);
`;

// info 预览图
const PreviewImage = styled.img`
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.24s ease;

  ${CardWrap}:hover & {
    transform: scale(1.04);
  }
`;

// info 空预览占位
const EmptyPreview = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-window-text-secondary, #888);
`;

// info 类型标识徽章
const TypeBadge = styled.div`
  position: absolute;
  top: 12px;
  left: 12px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 4px 8px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 7px;
  color: var(--theme-window-text-primary, #fff);
  background: rgba(0, 0, 0, 0.52);
  font-size: 10px;
`;

// info 悬浮播放遮罩
const PlayOverlay = styled.div`
  position: absolute;
  top: 50%;
  left: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 52px;
  height: 52px;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: 50%;
  color: var(--theme-window-text-primary, #fff);
  background: rgba(255, 255, 255, 0.22);
  opacity: 0;
  transform: translate(-50%, -50%) scale(0.92);
  transition:
    opacity 0.2s ease,
    transform 0.2s ease;

  svg {
    font-size: 24px;
  }

  ${CardWrap}:hover & {
    opacity: 1;
    transform: translate(-50%, -50%) scale(1);
  }
`;

// info 内容区域
const ContentWrap = styled.div`
  padding: 16px;
`;

// info 壁纸名称
const WallpaperName = styled.div`
  margin-bottom: 8px;
  overflow: hidden;
  color: var(--theme-window-text-primary, #1a1a1a);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

// info 作者信息容器
const AuthorWrap = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 16px;
`;

// info 作者文本
const AuthorText = styled.span`
  margin-left: 8px;
  color: var(--theme-window-text-secondary, #888);
  font-size: ${FontSize.Small};
`;

// info 底部信息容器
const FooterWrap = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--theme-window-border, rgba(0, 0, 0, 0.08));
  padding-top: 12px;
`;

// info 切换文本
const SwitchText = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--theme-window-text-secondary, #888);
  font-size: ${FontSize.Small};
`;

// info 标签文本
const TagText = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-text-tertiary, #aaa);
  font-size: ${FontSize.XSmall};
  text-overflow: ellipsis;
  white-space: nowrap;
`;
