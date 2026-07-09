import React, { memo, useMemo } from 'react';
import { Avatar } from 'antd';
import { PlayCircleOutlined, PictureOutlined } from '@ant-design/icons';
import styled from 'styled-components';
import { DesktopWallpaperModel } from '../consts/types';
import { useWallpaperAssignPlayVideo } from '../../../../../../../../videoDesktop/apis/control';
import { useWallpaperMediaConfigContext } from '../../../../../../../providers/useWallpaperMediaConfig';
import { useDebouncedCallback } from 'use-debounce';
import { IconPack } from '../../../../../../../../../components/Icon';
import { Pic, Power, VideoTwo } from '@icon-park/react';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';

interface WallpaperCardProps {
  wallpaper: DesktopWallpaperModel;
  selectedTabId: string;
}

/** Avatar 组件样式常量，避免每次渲染创建新对象 */
const AVATAR_STYLE: React.CSSProperties = { backgroundColor: 'var(--theme-accent-green)' };

/** 壁纸卡片 */
export const WallpaperCard = memo(function WallpaperCard({
  wallpaper,
  selectedTabId,
}: WallpaperCardProps) {
  const { wallpaperId } = useWallpaperMediaConfigContext();
  const [, assignPlayVideoFetch] = useWallpaperAssignPlayVideo();

  // info 是否为视频壁纸
  const isVideo = useMemo(() => {
    return wallpaper.wallpaperType === 'video' || !!wallpaper.videoPath;
  }, [wallpaper.videoPath, wallpaper.wallpaperType]);

  // info 壁纸预览地址
  const previewUrl = useMemo(() => {
    return wallpaper.videoPreviewPath || wallpaper.imagePath || '';
  }, [wallpaper.videoPreviewPath, wallpaper.imagePath]);

  // info 切换当前壁纸
  const handleClick = useDebouncedCallback(
    async () => {
      await assignPlayVideoFetch({
        data: {
          wallpaperWindowId: wallpaperId,
          videoId: wallpaper.id,
          wallpaperPlayerListPattern:
            selectedTabId !== 'all' ? +selectedTabId : undefined,
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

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
          <IconPack Comp={isVideo ? VideoTwo : Pic} size={10} />
        </TypeBadge>

        <PlayOverlay>
          {isVideo ? <PlayCircleOutlined /> : <PictureOutlined />}
        </PlayOverlay>
      </PreviewWrap>

      <ContentWrap>
        <WallpaperName title={wallpaper.name}>{wallpaper.name}</WallpaperName>

        <AuthorWrap>
          <Avatar size={20} icon={<IconPack Comp={Pic} size={20} />} style={AVATAR_STYLE} />
          <AuthorText>本地壁纸</AuthorText>
        </AuthorWrap>

        <FooterWrap>
          <SwitchText>
            <IconPack Comp={Power} size={12} />
            切换
          </SwitchText>
          <TagText>{wallpaper.tags ? wallpaper.tags.split(',')[0] : 'Wallpaper'}</TagText>
        </FooterWrap>
      </ContentWrap>
    </CardWrap>
  );
});

const CardWrap = styled.div`
  position: relative;
  width: 100%;
  overflow: hidden;
  border: 1px solid var(--theme-window-border);
  border-radius: 20px;
  background: var(--theme-window-surface-soft);
  box-shadow: inset 0 1px 0 var(--theme-window-highlight);
  cursor: pointer;
  transition:
    background 0.2s ease,
    box-shadow 0.2s ease,
    transform 0.2s ease;

  &:hover {
    background: var(--theme-window-surface-strong);
    box-shadow:
      inset 0 1px 0 var(--theme-window-highlight),
      0 14px 34px var(--theme-window-shadow);
    transform: translateY(-5px);
  }

  &:active {
    transform: scale(0.98);
  }
`;

const PreviewWrap = styled.div`
  position: relative;
  height: 180px;
  overflow: hidden;
  background: rgba(0, 0, 0, 0.18);
`;

const PreviewImage = styled.img`
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 0.24s ease;

  ${CardWrap}:hover & {
    transform: scale(1.04);
  }
`;

const EmptyPreview = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  color: var(--theme-window-text-secondary);
`;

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
  color: var(--theme-window-text-primary);
  background: rgba(0, 0, 0, 0.52);
  font-size: 10px;
`;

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
  color: var(--theme-window-text-primary);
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

const ContentWrap = styled.div`
  padding: 16px;
`;

const WallpaperName = styled.div`
  margin-bottom: 8px;
  overflow: hidden;
  color: var(--theme-window-text-primary);
  font-size: ${FontSize.Medium};
  font-weight: ${FontWeight.Bold};
  text-overflow: ellipsis;
  white-space: nowrap;
`;

const AuthorWrap = styled.div`
  display: flex;
  align-items: center;
  margin-bottom: 16px;
`;

const AuthorText = styled.span`
  margin-left: 8px;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
`;

const FooterWrap = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-top: 1px solid var(--theme-window-border);
  padding-top: 12px;
`;

const SwitchText = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  color: var(--theme-window-text-secondary);
  font-size: ${FontSize.Small};
`;

const TagText = styled.span`
  min-width: 0;
  overflow: hidden;
  color: var(--theme-text-tertiary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
`;
