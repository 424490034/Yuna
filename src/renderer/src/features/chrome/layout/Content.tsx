import React, { useMemo } from 'react';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { useResizeDetector } from 'react-resize-detector';
import { useChromeMenuConfigContext } from '../providers/useMenuConfig';
import { ChromeMenuTabPages } from '../pages';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { MenuSwitchTransition } from '../../../components/MenuSwitchTransition';
import { ChromeMenuKey } from '../consts/chromeMenu';

const WrapperID = 'video-desktop-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { chromeMenuKey } = useChromeMenuConfigContext();

  const Comp = useMemo(() => {
    return ChromeMenuTabPages[chromeMenuKey];
  }, [chromeMenuKey]);

  return (
    <Wrapper
      action={action}
      customRef={ref}
      id={WrapperID}
      className="windowScreen wnstore"
    >
      <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
        <MenuSwitchTransition<ChromeMenuKey>
          menuKey={chromeMenuKey}
          Comp={Comp}
        />
      </WindowWrapperConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  background-color: #cfd4de;
  position: relative;
`;
