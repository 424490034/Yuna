import { useEffect, useMemo } from 'react';
import initBgcSrc from '../../../../../assets/audio-visualization/main_bgc.png';
import { useDesktopWallpaperDetail } from '../../../../videoDesktop/apis/list';
import { useWallpaperMediaConfigContext } from '../../../providers/useWallpaperMediaConfig';

// info 解析当前壁纸封面：优先外部传入，其次当前播放壁纸图片，最后使用兜底底图
export const useWallpaperCover = (propCoverSrc?: string) => {
  const { wallpaperId, control, refreshControl, wallpaperDataRef } =
    useWallpaperMediaConfigContext();

  const [{ data: wallpaperInfo }, getWallpaperInfo] =
    useDesktopWallpaperDetail();

  // info 未传入封面时刷新播放控制数据
  useEffect(() => {
    if (!propCoverSrc) {
      refreshControl();
    }
  }, [propCoverSrc, refreshControl]);

  // info 根据播放控制中的壁纸标识拉取壁纸详情
  useEffect(() => {
    if (propCoverSrc || !control) return;
    const assignWallpaperId =
      wallpaperDataRef.current?.id ??
      control?.wallpaperAssignPlay?.[wallpaperId]?.playId ??
      control.playId;
    if (assignWallpaperId !== undefined) {
      getWallpaperInfo({ data: { id: assignWallpaperId } });
    }
  }, [control, wallpaperId, propCoverSrc, wallpaperDataRef, getWallpaperInfo]);

  // info 计算最终封面地址
  return useMemo(() => {
    if (propCoverSrc) return propCoverSrc;
    if (wallpaperInfo?.imagePath) return wallpaperInfo.imagePath;
    return initBgcSrc;
  }, [propCoverSrc, wallpaperInfo]);
};
