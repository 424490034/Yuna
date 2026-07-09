import { useMemo, useState } from 'react';
import {
  useWallpaperPlayListQuery,
  useDesktopWallpaperQueryAll,
  type DesktopWallpaperModel,
  type DesktopWallpaperPlayListItem,
} from '../../../../apis/wallpaper';

// info 播放列表项（前端展示用）
export type PlayListItem = {
  // info 列表id
  id: string;
  // info 列表名称
  name: string;
  // info 列表包含的壁纸
  wallpapers?: DesktopWallpaperModel[];
};

// info 空壁纸数组常量（避免引用变化）
const EMPTY_WALLPAPERS: DesktopWallpaperModel[] = [];

// info 全部壁纸列表id
export const ALL_LIST_ID = 'all';
// info 全部壁纸列表名称
const ALL_LIST_NAME = '全部壁纸';

// info 壁纸画廊数据管理hook
export const useWallpaperData = () => {
  // info 当前选中的列表id
  const [listId, setListId] = useState<string>(ALL_LIST_ID);

  // info 播放列表查询
  const [{ data: playListData, loading: playListLoading }] =
    useWallpaperPlayListQuery();

  // info 全量壁纸查询
  const [{ data: allWallpapersData, loading: allWallpapersLoading }] =
    useDesktopWallpaperQueryAll();

  // info 组装播放列表（包含"全部壁纸"选项）
  const playList = useMemo<PlayListItem[]>(() => {
    // info 初始包含"全部壁纸"选项
    const list: PlayListItem[] = [{ id: ALL_LIST_ID, name: ALL_LIST_NAME }];
    if (playListData?.list) {
      playListData.list.forEach((item: DesktopWallpaperPlayListItem) => {
        list.push({
          id: String(item.id),
          name: item.name,
          wallpapers: item.wallpapers,
        });
      });
    }
    return list;
  }, [playListData]);

  // info 根据选中列表过滤壁纸
  const currentWallpapers = useMemo<DesktopWallpaperModel[]>(() => {
    if (listId === ALL_LIST_ID) {
      return allWallpapersData?.list ?? EMPTY_WALLPAPERS;
    }
    const selectedList = playList.find((item) => String(item.id) === listId);
    return selectedList?.wallpapers ?? EMPTY_WALLPAPERS;
  }, [listId, playList, allWallpapersData?.list]);

  // info 加载状态（全部壁纸模式下需要等待全量查询）
  const loading =
    playListLoading || (listId === ALL_LIST_ID && allWallpapersLoading);

  return { listId, setListId, playList, currentWallpapers, loading };
};
