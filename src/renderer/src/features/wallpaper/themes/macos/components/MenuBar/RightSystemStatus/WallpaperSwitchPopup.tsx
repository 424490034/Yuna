import { motion, AnimatePresence } from 'framer-motion';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { IconPack } from '../../../../../../../components/Icon';
import {
  DoubleLeft,
  DoubleRight,
  PlayOne,
  PauseOne,
  SwitchButton,
} from '@icon-park/react';
import { DesktopPlayKeys } from '../../../../../../videoDesktop/consts/desktopPlay';
import {
  useDesktopVideoLastCheckout,
  useDesktopVideoNextCheckout,
  useDesktopPlayControlQuery,
  useDesktopPlayControlEdit,
} from '../../../../../../videoDesktop/apis/control';
import { useDesktopWallpaperDetail } from '../../../../../../videoDesktop/apis/list';
import { useMenubarPopupMutex } from '../../../hooks/useMenubarPopupMutex';
import { useRouteData } from '../../../../../../../hooks/useRouteData';
import { useMacOSSettings } from '../../../hooks/useMacOSSettings';
import { useMenuBarPopupLayout } from '../useMenuBarPopupLayout';

export const WallpaperSwitchPopup: React.FC = () => {
  const { menuBarPosition } = useMacOSSettings();
  const anchorRef = useRef<HTMLButtonElement>(null);
  const popupLayout = useMenuBarPopupLayout(menuBarPosition, anchorRef);
  const { isOpen, toggle, close } = useMenubarPopupMutex('wallpaper-switch');
  const [, { getRouteData }] = useRouteData();
  const wallpaperId = getRouteData('wallpaperId') as string;

  const [{ data: control }, refreshControl] = useDesktopPlayControlQuery();
  const [, updateControl] = useDesktopPlayControlEdit();
  const [{ data: wallpaperInfo }, getWallpaperInfo] =
    useDesktopWallpaperDetail();

  const [, lastVideoFetch] = useDesktopVideoLastCheckout();
  const [, nextVideoFetch] = useDesktopVideoNextCheckout();

  const toggleOpen = useCallback(() => {
    popupLayout.updateAnchorRect();
    toggle();
  }, [popupLayout, toggle]);

  const playStatusIcon = useMemo(() => {
    return control?.playStatus === DesktopPlayKeys.Pause ? PlayOne : PauseOne;
  }, [control?.playStatus]);

  const playStatusTitle = useMemo(() => {
    return control?.playStatus === DesktopPlayKeys.Pause ? '播放' : '暂停';
  }, [control?.playStatus]);

  const handlePrev = useCallback(async () => {
    await lastVideoFetch({
      data: {
        wallpaperWindowId: wallpaperId,
      },
    });
    refreshControl();
  }, [lastVideoFetch, refreshControl, wallpaperId]);

  const handleNext = useCallback(async () => {
    await nextVideoFetch({
      data: {
        wallpaperWindowId: wallpaperId,
      },
    });
    refreshControl();
  }, [nextVideoFetch, refreshControl, wallpaperId]);

  const handlePlayOrPause = useCallback(async () => {
    const nextStatus =
      control?.playStatus === DesktopPlayKeys.Pause
        ? DesktopPlayKeys.Play
        : DesktopPlayKeys.Pause;
    await updateControl({
      data: {
        playStatus: nextStatus,
      },
    });
    refreshControl();
  }, [control?.playStatus, updateControl, refreshControl]);

  const titleText = useMemo(() => {
    return wallpaperInfo?.name
      ? `当前壁纸：${wallpaperInfo.name}`
      : '当前壁纸：-';
  }, [wallpaperInfo]);

  useEffect(() => {
    if (isOpen) {
      refreshControl();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (control) {
      const assignWallpaperId =
        control?.wallpaperAssignPlay?.[wallpaperId]?.playId ?? control.playId;

      if (assignWallpaperId !== undefined) {
        getWallpaperInfo({
          data: {
            id: assignWallpaperId,
          },
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [control, isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    refreshControl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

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
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className={popupLayout.overlayClassName}
              onClick={close}
            />

            <motion.div
              initial={popupLayout.initial}
              animate={popupLayout.animate}
              exit={popupLayout.exit}
              transition={popupLayout.transition}
              className={`${popupLayout.popupClassName} w-80 backdrop-blur-2xl shadow-2xl border p-4`}
              style={{
                ...popupLayout.popupStyle,
                backgroundColor: 'var(--theme-glass-bg)', borderRadius: 'var(--wacos-cc-panel-radius)',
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
