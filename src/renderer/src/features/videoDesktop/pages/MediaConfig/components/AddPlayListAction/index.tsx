import React, { useCallback, useState } from 'react';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';
import styled from 'styled-components';
import { IconPack } from '../../../../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import { useDesktopMenuConfigContext } from '../../../../providers/useMenuConfig';
import { AddMusic, FolderMusic, DeleteThemes } from '@icon-park/react';
import {
  useWallpaperDelVideoBindToPlayList,
  useWallpaperVideoBindToPlayList,
} from '../../../../apis/playList';
import { useMessage } from '../../../../../../hooks/useMessage';
import { Popover } from '../../../../../../components/Popover';

type AddPlayListActionProps<T> = {
  item: {
    label: string;
    value: T;
    icon: React.FunctionComponent<IIconProps>;
    color: string;
  };
  wallpaperId: number;
  onPopoverOpenChange: (open: boolean) => void;
};

export const AddPlayListAction = function <T>({
  item,
  wallpaperId,
  onPopoverOpenChange,
}: AddPlayListActionProps<T>) {
  const [open, setOpen] = useState(false);

  const { success } = useMessage();

  const {
    desktopApp,
    playListData: data,
    handleRefreshPlayList: refresh,
  } = useDesktopMenuConfigContext();

  const [, bindFetch] = useWallpaperVideoBindToPlayList();

  const [, removeBind] = useWallpaperDelVideoBindToPlayList();

  const handleBindList = useCallback(
    async (listId: number) => {
      await bindFetch({
        data: {
          listId,
          wallpaperId,
        },
      });
      setOpen(false);
      onPopoverOpenChange(false);

      success('操作成功');
      await refresh();
    },
    [bindFetch, onPopoverOpenChange, refresh, success, wallpaperId],
  );

  const handleOpenChange = useCallback((open: boolean) => {
    setOpen(open);
  }, []);

  const handleRemoveBind = useCallback(
    async (listId: number) => {
      await removeBind({
        data: {
          listId,
          wallpaperId,
        },
      });

      setOpen(false);
      onPopoverOpenChange(false);

      success('操作成功');
      await refresh();
    },
    [onPopoverOpenChange, refresh, removeBind, success, wallpaperId],
  );
  return (
    <Popover
      placement="right"
      color={VideoDesktopColor.background}
      zIndex={15}
      arrow={false}
      destroyOnHidden
      onOpenChange={handleOpenChange}
      open={open}
      getPopupContainer={() =>
        document.querySelector(`#${desktopApp.icon + 'App'}`) as HTMLElement
      }
      content={
        <PopoverWrapper>
          {(data?.list || []).map((res) => {
            const isHave = res.wallpaperIds.indexOf(wallpaperId) !== -1;
            return (
              <PopoverCardWrapper
                key={res.id}
                style={{
                  color: VideoDesktopColor.TitleColor,
                }}
                isHave={isHave}
              >
                <IconPack
                  Comp={FolderMusic}
                  color={VideoDesktopColor.TitleColor}
                  onClick={() => {
                    if (!isHave) handleBindList(res.id);
                  }}
                />
                <div
                  className="name"
                  onClick={() => {
                    if (!isHave) handleBindList(res.id);
                  }}
                  style={{ marginLeft: 12 }}
                >
                  {res.name}
                </div>
                {isHave ? (
                  <div
                    style={{ marginLeft: 12 }}
                    onClick={() => {
                      handleRemoveBind(res.id);
                    }}
                  >
                    <IconPack
                      title="从合辑移除"
                      Comp={DeleteThemes}
                      color={VideoDesktopColor.ErrorColor}
                      theme="filled"
                    />
                  </div>
                ) : (
                  <div
                    style={{ marginLeft: 12 }}
                    onClick={() => {
                      handleBindList(res.id);
                    }}
                  >
                    <IconPack
                      title="添加到合辑"
                      Comp={AddMusic}
                      color={VideoDesktopColor.IconPrimary}
                    />
                  </div>
                )}
              </PopoverCardWrapper>
            );
          })}
        </PopoverWrapper>
      }
    >
      <PopoverCardWrapper
        key={item.value as string}
        style={{
          color: item.color,
        }}
      >
        {item.icon && <IconPack Comp={item.icon} color={item.color} />}
        <span style={{ marginLeft: 12 }}>{item.label}</span>
      </PopoverCardWrapper>
    </Popover>
  );
};

const PopoverCardWrapper = styled.div<{ isHave?: boolean }>`
  width: 100%;
  height: 30px;
  color: ${({ isHave }) =>
    isHave ? VideoDesktopColor.DisabledColor : VideoDesktopColor.TitleColor};
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
  &:hover {
    background-color: ${({ isHave }) =>
      isHave
        ? VideoDesktopColor.Transparent
        : VideoDesktopColor.PopoverHoverBackground};
  }

  .name {
    flex: 1;
  }
`;

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
`;
