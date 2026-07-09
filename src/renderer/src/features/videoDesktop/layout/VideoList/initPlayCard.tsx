import React from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { FontSize } from '../../../../styles/FontSize';
import { IconPack } from '../../../../components/Icon';
import { PlaybackProgress } from '@icon-park/react';
import { useDesktopMediaConfigContext } from '../../providers/useMediaConfig';
import { ResourcesType } from '../../pages/MediaConfig/consts/resourcesType';
import { DesktopPlayControlEditPlayerListRequest } from '../../../../../../main/utils/nodeServer/server/desktopWallpaper/control/editPlayerList';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { useDebouncedCallback } from 'use-debounce';

type InitVideoPlayCardProps = {
  isPlayer: boolean;
  onCheckPlayerList: (
    data: DesktopPlayControlEditPlayerListRequest
  ) => Promise<void>;
};

export const InitVideoPlayCard = ({
  isPlayer,
  onCheckPlayerList,
}: InitVideoPlayCardProps) => {
  const { handleRefreshControl } = useDesktopMenuConfigContext();
  const { handleUpdateResources } = useDesktopMediaConfigContext();

  const onUpdateResources = useDebouncedCallback(
    async () => {
      await onCheckPlayerList({
        wallpaperPlayerListPattern: 'initPlayer',
      });
      await handleRefreshControl();
      handleUpdateResources(ResourcesType.All);
    },
    300,
    {
      leading: false,
      trailing: true,
    }
  );

  return (
    <Wrapper>
      <Name isPlayer={isPlayer}>
        {isPlayer && (
          <IconWrapper>
            <IconPack
              Comp={PlaybackProgress}
              color={VideoDesktopColor.IconPrimary}
              title="当前播放合辑"
            />
          </IconWrapper>
        )}
        <div onDoubleClick={onUpdateResources}>默认合辑(所有壁纸)</div>
      </Name>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  display: flex;
  align-items: center;
  height: 50px;
  width: 100%;
  padding-right: 8px;
`;

const Name = styled.div<{ isPlayer: boolean }>`
  width: 62%;
  color: ${({ isPlayer }) =>
    isPlayer ? VideoDesktopColor.IconPrimary : VideoDesktopColor.TitleColor};
  font-size: ${FontSize.Small};
  cursor: pointer;
  display: flex;
  flex-wrap: wrap;
`;

const IconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 5px;
  &:nth-last-child(1) {
    margin-right: 5px;
  }
`;
