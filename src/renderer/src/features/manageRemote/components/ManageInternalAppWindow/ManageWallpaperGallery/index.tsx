import React from 'react';
import { useWallpaperData } from './hooks/useWallpaperData';
import { WallpaperLayout } from './components/WallpaperLayout';
import { PlayListTabs } from './components/PlayListTabs';
import { WallpaperGrid } from './components/WallpaperGrid';

// info 壁纸画廊页面入口组件
export const ManageWallpaperGallery: React.FC = () => {
  // info 壁纸数据hook
  const { listId, setListId, playList, currentWallpapers, loading } =
    useWallpaperData();

  return (
    <WallpaperLayout
      header={
        <PlayListTabs
          playList={playList}
          selectedId={listId}
          onSelect={setListId}
        />
      }
      content={
        <WallpaperGrid
          wallpapers={currentWallpapers}
          loading={loading}
        />
      }
    />
  );
};
