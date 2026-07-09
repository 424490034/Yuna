import React from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../../components/Icon';
import { MusicList } from '@icon-park/react';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { VideoListCard } from './videoListCard';
import { DesktopVideoPlayControlType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { Popover } from '../../../../components/Popover';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';

type VideoListProps = {
  control: DesktopVideoPlayControlType;
};

export const VideoList = ({ control }: VideoListProps) => {
  const { desktopApp } = useDesktopMenuConfigContext();

  return (
    <PlayListWrapper>
      <li>
        <Popover
          trigger="click"
          placement="topRight"
          color={VideoDesktopColor.background}
          zIndex={10}
          content={<VideoListCard control={control} />}
          destroyOnHidden
          getPopupContainer={() =>
            document.querySelector(`#${desktopApp.icon + 'App'}`) as HTMLElement
          }
        >
          <IconWrapper>
            <IconPack
              Comp={MusicList}
              color={VideoDesktopColor.IconColor}
              title="视频合辑"
            />
          </IconWrapper>
        </Popover>
      </li>
    </PlayListWrapper>
  );
};

const PlayListWrapper = styled.div`
  margin-left: 27px;
  margin-right: 27px;
  height: 50px;
  display: flex;
  align-items: center;
  li {
    cursor: pointer;
  }
  li::marker {
    content: '';
  }
  img {
    opacity: 0.8;

    &:hover {
      opacity: 1;
    }
  }
`;

const IconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;
