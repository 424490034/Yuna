import React, { useCallback, useMemo } from 'react';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { useResizeDetector } from 'react-resize-detector';
import { useDesktopMenuConfigContext } from '../providers/useMenuConfig';
import { VideoDesktopMenuTabPages } from '../pages';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { MenuSwitchTransition } from '../../../components/MenuSwitchTransition';
import { DesktopHiddenToolBar, DesktopMenuKey } from '../consts/desktopMenu';
import { VideoDesktopColor } from '../styles/videoDesktopColor';
import { VideoControl } from './VideoControl';
import { WallpaperAttachConfigProvider } from '../providers/useWallpaperAttachConfig';

const WrapperID = 'video-desktop-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { desktopMenuKey, control, handleUpdateControl } =
    useDesktopMenuConfigContext();

  const Comp = useMemo(() => {
    return VideoDesktopMenuTabPages[desktopMenuKey];
  }, [desktopMenuKey]);

  const handleQuickLock = useCallback(
    (data: boolean) => {
      handleUpdateControl({
        quickLock: data,
      });
    },
    [handleUpdateControl],
  );

  const isShow = useMemo(() => {
    return DesktopHiddenToolBar.indexOf(desktopMenuKey) === -1;
  }, [desktopMenuKey]);

  return (
    <Wrapper
      action={action}
      customRef={ref}
      id={WrapperID}
      className="windowScreen wnstore"
      style={{
        height: '100%',
      }}
    >
      <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
        {desktopMenuKey === DesktopMenuKey.WallpaperSettings ? (
          <WallpaperAttachConfigProvider>
            <MenuSwitchTransition<DesktopMenuKey>
              menuKey={desktopMenuKey}
              Comp={Comp}
            />
          </WallpaperAttachConfigProvider>
        ) : (
          <MenuSwitchTransition<DesktopMenuKey>
            menuKey={desktopMenuKey}
            Comp={Comp}
          />
        )}
      </WindowWrapperConfigProvider>
      {isShow && (
        <VideoControl isLock={control.quickLock} setLock={handleQuickLock} />
      )}
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  background: ${VideoDesktopColor.background};
  position: relative;
  height: 100%;
  overflow: hidden;
`;
