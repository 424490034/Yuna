import React, { useMemo } from 'react';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { useImageVideoTabConfigContext } from '../providers/useImageVideoTabConfig';
import { ImageAndVideoTabPages } from '../pages';
import { ImageAndVideoAction } from './Action';
import { ImageZoomConfigProvider } from '../providers/useImageZoomConfig';

const WrapperID = 'image-and-video-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { imageVideoTabKey } = useImageVideoTabConfigContext();

  const Comp = useMemo(() => {
    return ImageAndVideoTabPages[imageVideoTabKey];
  }, [imageVideoTabKey]);

  return (
    <ImageZoomConfigProvider>
      <Wrapper
        action={action}
        customRef={ref}
        id={WrapperID}
        className="windowScreen wnstore"
        style={{
          background: 'rgba(0,0,0,0)',
        }}
      >
        <WindowWrapperConfigProvider
          id={WrapperID}
          width={width}
          height={height}
        >
          <SwitchTransition>
            <CSSTransition
              key={imageVideoTabKey}
              timeout={200}
              classNames={{
                enter: 'global-fade-enter',
                enterActive: 'global-fade-enter-active',
                enterDone: 'global-fade-enter-done',
                exit: 'global-fade-exit',
                exitActive: 'global-fade-exit-active',
                exitDone: 'global-fade-exit-done',
              }}
              unmountOnExit
              appear={false}
            >
              <BodyWrapper id="image-and-content-wrapper">
                <Comp />
              </BodyWrapper>
            </CSSTransition>
          </SwitchTransition>
        </WindowWrapperConfigProvider>
        <ImageAndVideoAction />
      </Wrapper>
    </ImageZoomConfigProvider>
  );
};

const Wrapper = styled(WinContentWrapper)`
  position: relative;
`;

const BodyWrapper = styled.div`
  width: 100%;
  height: calc(100% - 40px);
`;
