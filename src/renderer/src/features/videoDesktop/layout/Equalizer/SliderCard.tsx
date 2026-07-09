import React, { useCallback, useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { DesktopVideoPlayControlType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayControl';
import { Slider, Tooltip } from 'antd';
import {
  Airplay,
  VolumeDown,
  VolumeMute,
  VolumeNotice,
  VolumeSmall,
} from '@icon-park/react';
import { IconPack } from '../../../../components/Icon';
import { useWallpaperAssignedVolume } from '../../apis/control';
import { useDebouncedCallback } from 'use-debounce';
import { base64Decode } from '../../../../../../main/utils/base64';

type SliderCardProps = {
  control: DesktopVideoPlayControlType;
  defaultVolume: number;
  selectItem: string;
  onRefreshControl: () => void;
};

export const SliderCard = ({
  control,
  defaultVolume,
  selectItem,
  onRefreshControl,
}: SliderCardProps) => {
  const [, assignedVolumeFetch] = useWallpaperAssignedVolume();

  const airName = base64Decode(selectItem);

  const wallpaperVolumes = control.wallpaperVolumes || {};

  const volume = wallpaperVolumes[selectItem] ?? defaultVolume;

  const [playVolume, setPlayVolume] = useState(volume);

  const VolumeIcon = useMemo(() => {
    if (+volume >= 65) {
      return VolumeNotice;
    } else if (+volume >= 33) {
      return VolumeSmall;
    } else if (+volume > 0) {
      return VolumeDown;
    } else {
      return VolumeMute;
    }
  }, [volume]);

  const debouncedUpdateVolume = useDebouncedCallback(
    async (data: number) => {
      await assignedVolumeFetch({
        data: {
          wallpaperWindowId: selectItem,
          volume: data,
        },
      });

      setPlayVolume(data);
      onRefreshControl();
    },
    200,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleSliderChange = useCallback(
    async (data: number) => {
      setPlayVolume(data);
      debouncedUpdateVolume(data);
    },
    [debouncedUpdateVolume],
  );

  useEffect(() => {
    const wallpaperVolumes = control.wallpaperVolumes || {};
    const volume = wallpaperVolumes[selectItem] ?? defaultVolume;
    if (volume !== playVolume) {
      setPlayVolume(volume);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control]);
  return (
    <Wrapper>
      <Tooltip title={`显示器标识: ${airName}`}>
        <div className="flex">
          <IconPack
            style={{
              marginRight: 8,
            }}
            Comp={Airplay}
            color={VideoDesktopColor.IconColor}
          />
        </div>
      </Tooltip>
      <IconPack
        style={{
          marginRight: 8,
        }}
        Comp={VolumeIcon}
        color={VideoDesktopColor.IconColor}
      />
      <Slider
        value={playVolume}
        style={{ flex: 1 }}
        styles={{
          tracks: {
            background: 'linear-gradient(to right, #009CFF 0%, #00FAFF 100%)',
            height: '4px',
          },
          rail: {
            backgroundColor: '#d9d9d9',
            height: '4px',
          },
        }}
        tooltip={{
          destroyOnHidden: true,
        }}
        onChange={handleSliderChange}
      />
    </Wrapper>
  );
};

const Wrapper = styled.div`
  margin-bottom: 12px;
  display: flex;
  align-items: center;
`;
