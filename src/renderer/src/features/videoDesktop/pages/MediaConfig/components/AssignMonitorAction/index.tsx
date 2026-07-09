import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import { IconPack } from '../../../../../../components/Icon';
import { IIconProps } from '@icon-park/react/lib/runtime';
import { Popover } from '../../../../../../components/Popover';
import { useDesktopMenuConfigContext } from '../../../../providers/useMenuConfig';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';
import { useWallpaperAssignPlayVideo } from '../../../../apis/control';
import { DesktopWallpaperModel } from '../../../../../../../../main/utils/nodeServer/types/desktopWallpaper';
import { useMessage } from '../../../../../../hooks/useMessage';

type AssignMonitorActionProps<T> = {
  data: DesktopWallpaperModel;
  item: {
    label: string;
    value: T;
    icon: React.FunctionComponent<IIconProps>;
    color: string;
  };
  wallpaperIds: string[];
  onPopoverOpenChange: (open: boolean) => void;
  wallpaperPlayerListId?: string;
};

const CHINESE_NUMBERS: ReadonlyArray<string> = [
  '一',
  '二',
  '三',
  '四',
  '五',
  '六',
  '七',
  '八',
  '九',
  '十',
  '十一',
  '十二',
  '十三',
  '十四',
  '十五',
  '十六',
  '十七',
  '十八',
  '十九',
  '二十',
];

const getMonitorText = (index: number): string => {
  const i = index + 1;
  if (i <= CHINESE_NUMBERS.length) {
    return `显示器${CHINESE_NUMBERS[i - 1]}`;
  }
  return `显示器${i}`;
};

export const AssignMonitorAction = function <T>({
  item,
  wallpaperIds,
  onPopoverOpenChange,
  data,
  wallpaperPlayerListId,
}: AssignMonitorActionProps<T>) {
  const [, assignPlayVideoFetch] = useWallpaperAssignPlayVideo();

  const { success } = useMessage();

  const [open, setOpen] = useState<boolean>(false);

  const { desktopApp } = useDesktopMenuConfigContext();

  const list = useMemo(() => wallpaperIds || [], [wallpaperIds]);

  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next);
  }, []);

  const handleClick = useCallback(
    async (monitorIndex: string) => {
      // 点击指定显示器播放 - 待实现
      // console.log('assign monitor click', monitorIndex);
      await assignPlayVideoFetch({
        data: {
          wallpaperWindowId: monitorIndex,
          videoId: data.id,
          wallpaperPlayerListPattern: wallpaperPlayerListId
            ? +wallpaperPlayerListId
            : undefined,
        },
      });
      success('操作成功');
      setOpen(false);
      onPopoverOpenChange(false);
      return monitorIndex;
    },
    [
      assignPlayVideoFetch,
      data.id,
      onPopoverOpenChange,
      success,
      wallpaperPlayerListId,
    ],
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
          {list.map((item, idx) => (
            <PopoverCardWrapper key={`monitor-${idx}`}>
              <div
                className="name"
                style={{ marginLeft: 0 }}
                onClick={() => {
                  handleClick(item);
                }}
              >
                {getMonitorText(idx)}
              </div>
            </PopoverCardWrapper>
          ))}
        </PopoverWrapper>
      }
    >
      <PopoverCardWrapper
        key={item.value as unknown as string}
        style={{ color: item.color }}
      >
        {item.icon && <IconPack Comp={item.icon} color={item.color} />}
        <span style={{ marginLeft: 12 }}>{item.label}</span>
      </PopoverCardWrapper>
    </Popover>
  );
};

const PopoverCardWrapper = styled.div`
  width: 100%;
  height: 30px;
  color: ${VideoDesktopColor.TitleColor};
  display: flex;
  align-items: center;
  justify-content: flex-start;
  padding: 12px 24px;
  border-radius: 8px;
  transition: all 0.5s;
  cursor: pointer;
  &:hover {
    background-color: ${VideoDesktopColor.PopoverHoverBackground};
  }

  .name {
    flex: 1;
  }
`;

const PopoverWrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
`;
