import React from 'react';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import styled from 'styled-components';
import { IconPack } from '../../../../components/Icon';
import { DesktopVideoPlayControlType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { Equalizer as EqualizerIcon } from '@icon-park/react';
import { Popover } from 'antd';
import { FontSize } from '../../../../styles/FontSize';
import { FontWeight } from '../../../../styles/FontWeight';
import { SliderCard } from './SliderCard';

type EqualizerProps = {
  control: DesktopVideoPlayControlType;
  defaultVolume: number;
  onRefreshControl: () => void;
};

export const Equalizer = ({
  onRefreshControl,
  control,
  defaultVolume,
}: EqualizerProps) => {
  const wallpaperIds = control.wallpaperIds || [];

  return (
    <li
      style={{
        marginRight: 8,
      }}
    >
      <Popover
        placement="top"
        color={VideoDesktopColor.background}
        zIndex={10}
        destroyOnHidden
        content={
          <PopoverWrapper>
            <PopoverCardWrapper winNumbers={wallpaperIds.length}>
              <Title>音量合成器</Title>
              {wallpaperIds.map((item) => {
                return (
                  <SliderCard
                    selectItem={item}
                    key={item + defaultVolume}
                    onRefreshControl={onRefreshControl}
                    control={control}
                    defaultVolume={defaultVolume}
                  />
                );
              })}
            </PopoverCardWrapper>
          </PopoverWrapper>
        }
      >
        <IconWrapper>
          <IconPack
            Comp={EqualizerIcon}
            color={VideoDesktopColor.IconColor}
            title="音量合成器"
          />
        </IconWrapper>
      </Popover>
    </li>
  );
};

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  width: 250px;
`;

const PopoverCardWrapper = styled.div<{ winNumbers: number }>`
  width: 100%;
  height: ${({ winNumbers }) => winNumbers * 60}px;
  color: ${VideoDesktopColor.TitleColor};
  padding: 0 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
`;

const IconWrapper = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
`;

const Title = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  font-size: ${FontSize.Medium};
  margin-bottom: 12px;
  font-weight: ${FontWeight.Bold};
`;
