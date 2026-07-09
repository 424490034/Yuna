import { useMemo, useState } from 'react';
import { useWallpaperPlayListQuery } from '../../../../../../../../videoDesktop/apis/playList';
import { useDesktopWallpaperQueryAll } from '../../../../../../../../videoDesktop/apis/list';
import { PlayListItem, DesktopWallpaperModel } from '../consts/types';
import type { DesktopVideoPlayListTypeResponse } from '../../../../../../../../../../../main/utils/nodeServer/server/desktopWallpaper/playList/query';

/** 空壁纸列表常量，避免每次渲染创建新引用导致 useMemo 误判依赖变化 */
const EMPTY_WALLPAPERS: DesktopWallpaperModel[] = [];

export const useWallpaperData = () => {
  const [listId, setListId] = useState<string>('all');

  // 歌单列表
  const [{ data: playListData, loading: playListLoading }] =
    useWallpaperPlayListQuery();

  // 全部壁纸 (使用 QueryAll 获取更多数据)
  const [
    { data: allWallpapersData, loading: allWallpapersLoading },
    refreshAll,
  ] = useDesktopWallpaperQueryAll();

  const playList = useMemo<PlayListItem[]>(() => {
    const list: PlayListItem[] = [
      {
        id: 'all',
        name: '全部壁纸',
      },
    ];

    if (playListData?.list) {
      playListData.list.forEach((item: DesktopVideoPlayListTypeResponse) => {
        list.push({
          id: String(item.id),
          name: item.name,
          wallpapers: item.wallpapers as unknown as DesktopWallpaperModel[],
        });
      });
    }
    return list;
  }, [playListData]);

  const currentWallpapers = useMemo<DesktopWallpaperModel[]>(() => {
    if (listId === 'all') {
      return allWallpapersData?.list ?? EMPTY_WALLPAPERS;
    }
    const selectedList = playList.find((item) => String(item.id) === listId);
    return selectedList?.wallpapers ?? EMPTY_WALLPAPERS;
  }, [listId, playList, allWallpapersData?.list]);

  const loading = playListLoading || (listId === 'all' && allWallpapersLoading);

  return {
    listId,
    setListId,
    playList,
    currentWallpapers,
    loading,
    refreshAll,
  };
};
