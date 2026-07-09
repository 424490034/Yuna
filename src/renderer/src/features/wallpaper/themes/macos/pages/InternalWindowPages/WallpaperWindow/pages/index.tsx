import React from 'react';
import { useWallpaperData } from './hooks/useWallpaperData';
import { WallpaperLayout } from './components/WallpaperLayout';
import { PlayListTabs } from './components/PlayListTabs';
import { WallpaperGrid } from './components/WallpaperGrid';
import { InternalAppParams } from '../../../../providers/DesktopContext';

type WallpaperWindowPageProps = {
  params?: InternalAppParams;
};

const WallpaperWindowPage: React.FC<WallpaperWindowPageProps> = () => {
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
          selectedId={listId}
          wallpapers={currentWallpapers}
          loading={loading}
        />
      }
    />
  );
};

export default WallpaperWindowPage;
