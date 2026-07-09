import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { Col, Image, Tooltip } from 'antd';
import { useDebouncedCallback } from 'use-debounce';
import { MoreThree, Play } from '@icon-park/react';
import { useDesktopMenuConfigContext } from '../../../../providers/useMenuConfig';
import { Popover } from '../../../../../../components/Popover';
import { useDesktopVideoAssignedPlay } from '../../../../apis/control';
import { DesktopMenuKey } from '../../../../consts/desktopMenu';
import { DesktopWallpaperModel } from '../../../../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';
import { IconPack } from '../../../../../../components/Icon';
import { FontSize } from '../../../../../../styles/FontSize';
import {
  PlayListWallpaperActionsKeys,
  PlayListWallpaperActionsOptions,
} from '../../consts/playListWallpaperActions';
import { useProjectOpenExplorer } from '../../../../../../apis/basicsOrder';
import { useWallpaperDelVideoBindToPlayList } from '../../../../apis/playList';
import { useMessage } from '../../../../../../hooks/useMessage';
import { AssignMonitorAction } from '../AssignMonitorAction';

type PlayListVideoCardProps = {
  data: DesktopWallpaperModel;
  handleRefresh: () => void;
  wallpaperPlayerListId: string;
};

export const PlayListVideoCard = ({
  data,
  handleRefresh,
  wallpaperPlayerListId,
}: PlayListVideoCardProps) => {
  const { success } = useMessage();

  const [, assignedPlayFetch] = useDesktopVideoAssignedPlay();

  const [, removeBind] = useWallpaperDelVideoBindToPlayList();

  const [popoverOpen, setPopoverOpen] = useState(false);

  const [, openExplorer] = useProjectOpenExplorer();

  const {
    control: { wallpaperIds = [] } = {},
    desktopApp,
    playListData,
    handleRefreshControl,
    handleEditDesktopMenu,
  } = useDesktopMenuConfigContext();

  const handleEdit = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaAdd, {
      params: {
        editId: data.id,
      },
    });
  }, [data.id, handleEditDesktopMenu]);

  const handlePlayer = useDebouncedCallback(
    async () => {
      await assignedPlayFetch({
        data: {
          videoId: data.id,
          wallpaperPlayerListPattern: +wallpaperPlayerListId,
        },
      });

      handleRefreshControl();
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleOpenFile = useCallback(async () => {
    const filePath = data.videoPath || data.imagePath;
    if (filePath) {
      await openExplorer({
        data: {
          projectLocalPath: filePath,
          isSelect: true,
        },
      });
    }
  }, [data.imagePath, data.videoPath, openExplorer]);

  const handleRemoveToPlayList = useCallback(async () => {
    await removeBind({
      data: {
        listId: +wallpaperPlayerListId,
        wallpaperId: data.id,
      },
    });

    success('操作成功');

    handleRefresh();
  }, [data.id, handleRefresh, removeBind, success, wallpaperPlayerListId]);

  const handleHandout = useDebouncedCallback(
    (type: PlayListWallpaperActionsKeys) => {
      const func = {
        [PlayListWallpaperActionsKeys.Edit]: handleEdit,
        [PlayListWallpaperActionsKeys.Player]: handlePlayer,
        [PlayListWallpaperActionsKeys.OpenFilePath]: handleOpenFile,
        [PlayListWallpaperActionsKeys.RemovePlayerMap]: handleRemoveToPlayList,
      }[
        type as
          | PlayListWallpaperActionsKeys.Edit
          | PlayListWallpaperActionsKeys.Player
          | PlayListWallpaperActionsKeys.OpenFilePath
          | PlayListWallpaperActionsKeys.RemovePlayerMap
      ];

      if (func) {
        func();
      }
    },
    300,
    {
      leading: false,
      trailing: true,
    },
  );

  const actions = useMemo(() => {
    return PlayListWallpaperActionsOptions.filter((item) => {
      if (item.value === PlayListWallpaperActionsKeys.RemovePlayerMap) {
        if (playListData) {
          return playListData.list.length > 0;
        }
        return false;
      }
      return true;
    });
  }, [playListData]);

  const handlePopoverOpenChange = useCallback((open: boolean) => {
    setPopoverOpen(open);
  }, []);
  return (
    <Wrapper
      style={{
        flex: desktopApp.size === 'full' ? '10%' : '20%',
        minWidth: '20%',
        marginBottom: 12,
      }}
      span={4}
    >
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
        }}
      >
        <Body>
          <StyledImage
            preview={{
              visible: false,
              getContainer: false,
              mask: (
                <ActionWrapper>
                  <IconPack
                    Comp={Play}
                    color={VideoDesktopColor.IconColor}
                    size={FontSize.XXXXXLarge}
                    onClick={handlePlayer}
                  />
                </ActionWrapper>
              ),
            }}
            width="100%"
            height={80}
            src={data.imagePath || data.videoPreviewPath}
            fallback="data:image/png;base64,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"
          />
          <Tooltip title={data.remark} placement="topLeft">
            <Title title={data.name}>
              {data.name}
              <Popover
                open={popoverOpen}
                onOpenChange={handlePopoverOpenChange}
                placement="bottom"
                color={VideoDesktopColor.background}
                destroyOnHidden
                zIndex={8}
                arrow={false}
                getPopupContainer={() =>
                  document.querySelector(
                    `#${desktopApp.icon + 'App'}`,
                  ) as HTMLElement
                }
                content={
                  <PopoverWrapper>
                    {actions.map((item) => {
                      if (
                        item.value ===
                        PlayListWallpaperActionsKeys.AssignMonitorPlay
                      ) {
                        return (
                          <AssignMonitorAction<PlayListWallpaperActionsKeys>
                            wallpaperIds={wallpaperIds}
                            item={item}
                            key={item.value}
                            onPopoverOpenChange={handlePopoverOpenChange}
                            data={data}
                            wallpaperPlayerListId={wallpaperPlayerListId}
                          />
                        );
                      }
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
                <div className="float-icon cursor-pointer">
                  <IconPack
                    Comp={MoreThree}
                    color={VideoDesktopColor.LocalBorder}
                    size={FontSize.XXLarge}
                  />
                </div>
              </Popover>
            </Title>
          </Tooltip>
        </Body>
      </div>
    </Wrapper>
  );
};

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

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
`;

const Body = styled.div`
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  width: 100%;
  height: 100%;
`;

const Wrapper = styled(Col)`
  min-height: 107px;
  width: 100%;
`;

const Title = styled.div`
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  position: relative;
  left: 0;
  right: 0;
  padding-right: 20px;

  .float-icon {
    position: absolute;
    right: 0px;
    width: 20px;
    height: 20px;
    top: 0px;
  }
`;

const StyledImage = styled(Image)``;

const ActionWrapper = styled.div`
  width: 100%;
  height: 100%;
  transition: all 0.5s;
  cursor: pointer;
  z-index: 3;
  display: flex;
  align-items: center;
  justify-content: center;
`;
