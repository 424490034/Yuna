import React, { useMemo } from 'react';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useResizeDetector } from 'react-resize-detector';
import styled from 'styled-components';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { useVideoTabConfigContext } from '../providers/useVideoTabConfig';
import { VideoTabPages } from '../pages';

const WrapperID = 'video-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();
  const { videoTabKey } = useVideoTabConfigContext();

  const Comp = useMemo(() => {
    return VideoTabPages[videoTabKey];
  }, [videoTabKey]);

  return (
    <Container>
      <ContentArea>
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
                key={videoTabKey}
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
                <BodyWrapper id="video-content-wrapper">
                  <Comp action={action} />
                </BodyWrapper>
              </CSSTransition>
            </SwitchTransition>
          </WindowWrapperConfigProvider>
        </Wrapper>
      </ContentArea>
    </Container>
  );
};

const Wrapper = styled(WinContentWrapper)`
  position: relative;
`;

const BodyWrapper = styled.div`
  width: 100%;
  height: 100%;
  background: linear-gradient(160deg, #ffffff 70%, #e3f2fd 100%);
  background-attachment: fixed;
  display: flex;
  overflow-y: auto;
`;

const Container = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  overflow: hidden;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu,
    Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  border-radius: 8px;
`;

const ContentArea = styled.div`
  flex-grow: 1;
  background-color: white;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 50;
`;
