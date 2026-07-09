import React, { useCallback, useMemo } from 'react';
import styled, { CSSProperties } from 'styled-components';
import { VideoDesktopColor } from '../../styles/videoDesktopColor';
import { FontSize } from '../../../../styles/FontSize';
import { DesktopVideoPlayListType } from '../../../../../../main/utils/nodeServer/types/desktopWallpaper/desktopVideoPlayList';
import { IconPack } from '../../../../components/Icon';
import {
  DoubleDown,
  DoubleUp,
  PlaybackProgress,
  System,
  PlayOne,
} from '@icon-park/react';
import {
  PlayListActionsKeys,
  PlayListActionsOptions,
} from '../../pages/MediaConfig/consts/playListActions';
import { Popover } from 'antd';
import { useDesktopMediaConfigContext } from '../../providers/useMediaConfig';
import { ResourcesType } from '../../pages/MediaConfig/consts/resourcesType';
import { DesktopPlayControlEditPlayerListRequest } from '../../../../../../main/utils/nodeServer/server/desktopWallpaper/control/editPlayerList';
import { useDesktopMenuConfigContext } from '../../providers/useMenuConfig';
import { useDebouncedCallback } from 'use-debounce';

type VideoPlayCardProps = {
  mid: string;
  style: CSSProperties;
  item: DesktopVideoPlayListType;
  isTop: boolean;
  isBottom: boolean;
  index: number;
  maxLength: number;
  onMoveTop: (data: DesktopVideoPlayListType, index: number) => void;
  onUpdatePlay: (data: DesktopVideoPlayListType) => void;
  onDelPlay: (data: DesktopVideoPlayListType) => void;
  onCheckPlayerList: (
    data: DesktopPlayControlEditPlayerListRequest
  ) => Promise<void>;
  isPlayer: boolean;
  playerTotal: number;
};

export const VideoPlayCard = ({
  item,
  mid,
  style,
  isTop,
  isBottom,
  index,
  maxLength,
  isPlayer,
  onMoveTop,
  onUpdatePlay,
  onDelPlay,
  onCheckPlayerList,
  playerTotal,
}: VideoPlayCardProps) => {
  const { handleRefreshControl } = useDesktopMenuConfigContext();
  const { handleUpdateResources } = useDesktopMediaConfigContext();

  const handleDetail = useCallback(() => {
    handleUpdateResources(ResourcesType.PlayList, {
      params: {
        playId: item.id,
      },
    });
  }, [handleUpdateResources, item.id]);

  const handleCheckoutPlayerList = useDebouncedCallback(
    async () => {
      if (maxLength === 0) {
        return;
      }

      await onCheckPlayerList({
        wallpaperPlayerListPattern: item.id,
      });
      await handleRefreshControl();
      handleUpdateResources(ResourcesType.PlayList, {
        params: {
          playId: item.id,
        },
      });
    },
    300,
    {
      leading: false,
      trailing: true,
    }
  );

  const handleHandout = useDebouncedCallback(
    (type: PlayListActionsKeys) => {
      const func = {
        [PlayListActionsKeys.Player]: handleCheckoutPlayerList,
        [PlayListActionsKeys.Del]: () => onDelPlay(item),
        [PlayListActionsKeys.Edit]: () => onUpdatePlay(item),
        [PlayListActionsKeys.ToTop]: () => onMoveTop(item, 0),
        [PlayListActionsKeys.ToDown]: () => onMoveTop(item, maxLength - 1),
        [PlayListActionsKeys.Detail]: handleDetail,
      }[type];

      if (func) {
        func();
      }
    },
    300,
    {
      leading: false,
      trailing: true,
    }
  );

  const actions = useMemo(() => {
    return PlayListActionsOptions.filter((item) => {
      if (
        !(!isTop && maxLength !== 1) &&
        item.value === PlayListActionsKeys.ToTop
      ) {
        return false;
      }
      if (
        !(!isBottom && maxLength !== 1) &&
        item.value === PlayListActionsKeys.ToDown
      ) {
        return false;
      }
      return true;
    });
  }, [isBottom, isTop, maxLength]);

  return (
    <Wrapper id={mid} style={style}>
      <Name isPlayer={isPlayer} onDoubleClick={handleCheckoutPlayerList}>
        {isPlayer && (
          <IconWrapper>
            <IconPack
              Comp={PlaybackProgress}
              color={VideoDesktopColor.IconPrimary}
              title="当前播放合辑"
            />
          </IconWrapper>
        )}
        {item.name}({playerTotal})
      </Name>
      <Action>
        <IconWrapper onClick={handleCheckoutPlayerList}>
          <IconPack
            Comp={PlayOne}
            color={VideoDesktopColor.IconColor}
            title="播放合辑"
          />
        </IconWrapper>
        <Popover
          color={VideoDesktopColor.background}
          zIndex={15}
          content={
            <PopoverWrapper>
              {actions.map((item) => {
                return (
                  <PopoverCardWrapper
                    key={item.value}
                    onClick={() => handleHandout(item.value)}
                    style={{
                      color: item.color,
                    }}
                  >
                    {item.icon && (
                      <IconPack Comp={item.icon} color={item.color} />
                    )}
                    <span style={{ marginLeft: 12 }}>{item.label}</span>
                  </PopoverCardWrapper>
                );
              })}
            </PopoverWrapper>
          }
        >
          <IconWrapper>
            <IconPack
              Comp={System}
              color={VideoDesktopColor.IconColor}
              title="合辑操作"
            />
          </IconWrapper>
        </Popover>

        {!isTop && maxLength !== 1 && (
          <>
            <IconWrapper
              onClick={() => {
                onMoveTop(item, index - 1);
              }}
            >
              <IconPack
                Comp={DoubleUp}
                color={VideoDesktopColor.IconColor}
                title="向上移动"
              />
            </IconWrapper>
          </>
        )}
        {!isBottom && maxLength !== 1 && (
          <>
            <IconWrapper>
              <IconPack
                Comp={DoubleDown}
                color={VideoDesktopColor.IconColor}
                title="向下移动"
                onClick={() => {
                  onMoveTop(item, index + 1);
                }}
              />
            </IconWrapper>
          </>
        )}
      </Action>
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

const Action = styled.div`
  width: 37%;
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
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

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  width: 150px;
`;

const PopoverCardWrapper = styled.div`
  width: 100%;
  height: 30px;
  color: ${VideoDesktopColor.TitleColor};
  display: flex;
  align-items: center;
  padding: 12px 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
  &:hover {
    background-color: ${VideoDesktopColor.PopoverHoverBackground};
  }
`;
