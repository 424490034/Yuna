import { motion, AnimatePresence } from 'framer-motion';
import React, { useCallback, useMemo, useRef } from 'react';
import { IconPack } from '../../../../components/Icon';
import {
  DoubleLeft,
  DoubleRight,
  PlayOne,
  PauseOne,
  SwitchButton,
} from '@icon-park/react';
import { useManageSettings } from '../../providers';
import { useWallpaperMediaConfigContext } from '../../providers/WallpaperMediaConfigContext';
import { useMenubarPopupMutex } from './hooks/useMenubarPopupMutex';
import { useMenuBarPopupLayout } from './hooks/useMenuBarPopupLayout';
import { DesktopPlayKeys } from '../../../videoDesktop/consts/desktopPlay';

// info 播放状态常量
const PLAY_STATUS_PAUSE = DesktopPlayKeys.Pause;
const PLAY_STATUS_PLAY = DesktopPlayKeys.Play;

/**
 * 壁纸切换弹窗组件
 * 通过 manageRemote apis 控制壁纸播放，无 electron 依赖
 */
export const WallpaperSwitchPopup: React.FC = () => {
  // info 设置上下文：菜单栏位置
  const { menuBarPosition } = useManageSettings();
  // info 锚点引用
  const anchorRef = useRef<HTMLButtonElement>(null);
  // info 弹出层布局
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  // info 弹出层互斥锁
  const { isOpen, toggle, close } = useMenubarPopupMutex('wallpaper-switch');

  // info 壁纸媒体配置上下文（本地播放控制）
  const {
    control,
    updateControl,
    wallpaperList,
    currentWallpaper,
  } = useWallpaperMediaConfigContext();

  // info 切换弹出层
  const toggleOpen = useCallback(() => {
    popupLayout.updateAnchorRect();
    toggle();
  }, [popupLayout, toggle]);

  // info 播放状态图标
  const playStatusIcon = useMemo(() => {
    return control.playStatus === PLAY_STATUS_PAUSE ? PlayOne : PauseOne;
  }, [control.playStatus]);

  // info 播放状态标题
  const playStatusTitle = useMemo(() => {
    return control.playStatus === PLAY_STATUS_PAUSE ? '播放' : '暂停';
  }, [control.playStatus]);

  // info 切换到上一壁纸（本地切换）
  const handlePrev = useCallback(() => {
    const playId = control.playId;
    const videoIndex = wallpaperList.findIndex((item) => item.id === playId);
    let prevVideo;
    if (videoIndex <= 0) {
      prevVideo = wallpaperList[wallpaperList.length - 1];
    } else {
      prevVideo = wallpaperList[videoIndex - 1];
    }
    if (prevVideo) {
      updateControl({
        playId: prevVideo.id,
        playVideoPath: prevVideo.videoPath,
      });
    }
  }, [control.playId, wallpaperList, updateControl]);

  // info 切换到下一壁纸（本地切换）
  const handleNext = useCallback(() => {
    const playId = control.playId;
    const videoIndex = wallpaperList.findIndex((item) => item.id === playId);
    let nextVideo;
    if (videoIndex === -1 || videoIndex === wallpaperList.length - 1) {
      nextVideo = wallpaperList[0];
    } else {
      nextVideo = wallpaperList[videoIndex + 1];
    }
    if (nextVideo) {
      updateControl({
        playId: nextVideo.id,
        playVideoPath: nextVideo.videoPath,
      });
    }
  }, [control.playId, wallpaperList, updateControl]);

  // info 播放或暂停（本地控制）
  const handlePlayOrPause = useCallback(() => {
    const nextStatus =
      control.playStatus === PLAY_STATUS_PAUSE
        ? PLAY_STATUS_PLAY
        : PLAY_STATUS_PAUSE;
    updateControl({ playStatus: nextStatus });
  }, [control.playStatus, updateControl]);

  // info 壁纸标题文案
  const titleText = useMemo(() => {
    return currentWallpaper?.name
      ? `当前壁纸：${currentWallpaper.name}`
      : '当前壁纸：-';
  }, [currentWallpaper]);

  return (
    <div className="relative">
      <button
        ref={anchorRef}
        onClick={toggleOpen}
        className="h-full flex items-center px-2 rounded transition-colors hover:bg-white/10"
        style={{ color: 'var(--theme-text-secondary)' }}
        onMouseEnter={(e) =>
          (e.currentTarget.style.color = 'var(--theme-text-primary)')
        }
        onMouseLeave={(e) =>
          (e.currentTarget.style.color = 'var(--theme-text-secondary)')
        }
      >
        <IconPack Comp={SwitchButton} size={16} />
      </button>

      <AnimatePresence>
        {isOpen && (
          <>
            {/* info 背景遮罩 */}
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            {/* info 壁纸切换弹窗 */}
            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl rounded-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)',
                borderColor: 'var(--theme-glass-border)',
                color: 'var(--theme-text-primary)',
              }}
              onClick={(e) => e.stopPropagation()}
            >
              <div
                className="mb-4 px-2"
                style={{ color: 'var(--theme-text-primary)' }}
              >
                <span className="text-sm font-medium">{titleText}</span>
              </div>

              <div className="grid grid-cols-3 gap-3">
                {/* info 上一个 */}
                <motion.div
                  whileHover={{ scale: 1.05 }}
                  className="bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-white/20 transition-colors"
                  onClick={handlePrev}
                >
                  <IconPack
                    Comp={DoubleLeft}
                    size={24}
                    color={'var(--theme-text-primary)'}
                  />
                  <span
                    className="text-xs font-medium mt-2"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    上一个
                  </span>
                </motion.div>

                {/* info 播放/暂停 */}
                <motion.div
                  whileHover={{ scale: 1.05 }}
                  className="bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-white/20 transition-colors"
                  onClick={handlePlayOrPause}
                >
                  <IconPack
                    Comp={playStatusIcon}
                    size={24}
                    color={'var(--theme-text-primary)'}
                  />
                  <span
                    className="text-xs font-medium mt-2"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    {playStatusTitle}
                  </span>
                </motion.div>

                {/* info 下一个 */}
                <motion.div
                  whileHover={{ scale: 1.05 }}
                  className="bg-white/10 rounded-xl p-4 flex flex-col items-center justify-center cursor-pointer hover:bg-white/20 transition-colors"
                  onClick={handleNext}
                >
                  <IconPack
                    Comp={DoubleRight}
                    size={24}
                    color={'var(--theme-text-primary)'}
                  />
                  <span
                    className="text-xs font-medium mt-2"
                    style={{ color: 'var(--theme-text-primary)' }}
                  >
                    下一个
                  </span>
                </motion.div>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
};
