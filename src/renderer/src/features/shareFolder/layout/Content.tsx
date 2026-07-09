import React, { useMemo } from 'react';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useResizeDetector } from 'react-resize-detector';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import styled from 'styled-components';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { ShareFolderTabPages } from '../pages';
import { useShareFolderTabConfigContext } from '../providers/useShareFolderTabConfig';
import { ContentBackground } from './ContentBackground';
import { ShareFolderOperateModal } from '../components/ShareFolderOperateModal';

const WrapperID = 'share-folder-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { shareFolderTabKey } = useShareFolderTabConfigContext();

  const Comp = useMemo(() => {
    return ShareFolderTabPages[shareFolderTabKey];
  }, [shareFolderTabKey]);

  return (
    <Container id={WrapperID}>
      <ContentBackground />
      <ContentArea>
        <Wrapper
          action={action}
          customRef={ref}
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
                key={shareFolderTabKey}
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
                  <ShareFolderOperateModal />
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
  z-index: 10;
  overflow: hidden;
`;

const BodyWrapper = styled.div`
  width: 100%;
  height: 100%;
`;

const Container = styled.div`
  display: flex;
  width: 100%;
  height: 100%;
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen,
    Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
`;

const ContentArea = styled.div`
  flex-grow: 1;
  background-color: white;
  display: flex;
  flex-direction: column;
`;
