import React, { useCallback, useMemo, useState } from 'react';
import { DesktopWallpaperModel } from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper';
import styled from 'styled-components';
import { Col, Image, Tooltip } from 'antd';
import { useDebouncedCallback } from 'use-debounce';
import { VideoDesktopColor } from '../../../styles/videoDesktopColor';
import { IconPack } from '../../../../../components/Icon';
import { MoreThree, Play } from '@icon-park/react';
import { FontSize } from '../../../../../styles/FontSize';
import { useDesktopMenuConfigContext } from '../../../providers/useMenuConfig';
import { MediaActionsKeys, MediaActionsOptions } from '../consts/mediaActions';
import { useDesktopWallpaperDel } from '../../../apis/list';
import { useMessage } from '../../../../../hooks/useMessage';
import { Popover } from '../../../../../components/Popover';
import { useDesktopVideoAssignedPlay } from '../../../apis/control';
import { AddPlayListAction } from './AddPlayListAction';
import { AssignMonitorAction } from './AssignMonitorAction';
import { DesktopMenuKey } from '../../../consts/desktopMenu';
import { useProjectOpenExplorer } from '../../../../../apis/basicsOrder';

type VideoDesktopCardProps = {
  data: DesktopWallpaperModel;
  // info 当前页码（删除后用于保持当前页）
  page: number;
  // info 当前每页数量（删除后用于保持当前页）
  pageSize: number;
  // info 当前页是否仅此一条（删除后需回退上一页）
  isSoleOnPage: boolean;
  handleRefresh: (page?: number, pageSize?: number) => void;
};

export const VideoDesktopCard = ({
  data,
  page,
  pageSize,
  isSoleOnPage,
  handleRefresh,
}: VideoDesktopCardProps) => {
  const [, openExplorer] = useProjectOpenExplorer();

  const [, assignedPlayFetch] = useDesktopVideoAssignedPlay();

  const [popoverOpen, setPopoverOpen] = useState(false);

  const {
    control: { wallpaperIds = [] } = {},
    desktopApp,
    playListData,
    handleRefreshControl,
    handleEditDesktopMenu,
  } = useDesktopMenuConfigContext();

  const [, del] = useDesktopWallpaperDel();

  const { confirm, success } = useMessage();

  const handleEdit = useCallback(() => {
    handleEditDesktopMenu(DesktopMenuKey.MediaAdd, {
      params: {
        editId: data.id,
      },
    });
  }, [data.id, handleEditDesktopMenu]);

  const handleRemove = useCallback(() => {
    confirm({
      title: '确定删除?',
      content: '删除后,无法恢复!',
      okText: '确定删除',
      okType: 'danger',
      zIndex: 15,
      onOk: async () => {
        await del({
          data: {
            id: data.id,
          },
        });

        success('操作成功!');

        // info 删除后保持当前页；若删空本页则回退上一页
        const targetPage = isSoleOnPage && page > 1 ? page - 1 : page;
        handleRefresh(targetPage, pageSize);
      },
    });
  }, [
    confirm,
    data.id,
    del,
    handleRefresh,
    isSoleOnPage,
    page,
    pageSize,
    success,
  ]);

  const handlePlayer = useDebouncedCallback(
    async () => {
      await assignedPlayFetch({
        data: {
          videoId: data.id,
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

  const handleHandout = useDebouncedCallback(
    (type: MediaActionsKeys) => {
      const func = {
        [MediaActionsKeys.Del]: handleRemove,
        [MediaActionsKeys.Edit]: handleEdit,
        [MediaActionsKeys.Player]: handlePlayer,
        [MediaActionsKeys.OpenFilePath]: handleOpenFile,
      }[
        type as
          | MediaActionsKeys.Del
          | MediaActionsKeys.Edit
          | MediaActionsKeys.Player
          | MediaActionsKeys.OpenFilePath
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
    return MediaActionsOptions.filter((item) => {
      if (item.value === MediaActionsKeys.AddPlayerMap) {
        if (playListData) {
          return playListData.list.length > 0;
        }
        return false;
      }
      if (item.value === MediaActionsKeys.AssignMonitorPlay) {
        return wallpaperIds.length > 1;
      }
      return true;
    });
  }, [playListData, wallpaperIds]);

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
              open: false,
              getContainer: false,
              cover: (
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
                      if (item.value === MediaActionsKeys.AddPlayerMap) {
                        return (
                          <AddPlayListAction<MediaActionsKeys>
                            wallpaperId={data.id}
                            item={item}
                            key={item.value}
                            onPopoverOpenChange={handlePopoverOpenChange}
                          />
                        );
                      }
                      if (item.value === MediaActionsKeys.AssignMonitorPlay) {
                        return (
                          <AssignMonitorAction<MediaActionsKeys>
                            wallpaperIds={wallpaperIds}
                            item={item}
                            key={item.value}
                            onPopoverOpenChange={handlePopoverOpenChange}
                            data={data}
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
  color: ${VideoDesktopColor.TitleColor};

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
