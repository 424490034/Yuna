import React, { useMemo } from 'react';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useResizeDetector } from 'react-resize-detector';
import { WinContentWrapper } from '../../../components/winContentWrapper';
import styled from 'styled-components';
import { WindowWrapperConfigProvider } from '../../../providers/windowWrapperConfig';
import { AiTabPages } from '../pages';
import { useAiTabConfigContext } from '../providers/useAiTabConfig';
import { ContentBackground } from './ContentBackground';

const WrapperID = 'ai-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { activeTabKey } = useAiTabConfigContext();

  const Comp = useMemo(() => {
    return AiTabPages[activeTabKey as keyof typeof AiTabPages];
  }, [activeTabKey]);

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
                key={activeTabKey}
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
                <BodyWrapper id="ai-content-wrapper">
                  <Comp />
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
  height: 100%;
`;

const BodyWrapper = styled.div`
  width: 100%;
  height: 100%;
  user-select: text;
`;

const Container = styled.div`
  width: 100%;
  height: 100%;
  overflow: auto;

  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.1);
  font-family:
    -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu,
    Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;

  user-select: text;

  & *::selection {
    background: #0074ff;
    color: #fff;
  }
`;

const ContentArea = styled.div`
  width: 100%;
  height: 100%;
  flex-grow: 1;
  background-color: white;
  display: flex;
  flex-direction: column;
`;
