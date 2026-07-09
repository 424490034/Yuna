import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useLTCTabConfigContext } from '../../providers/useTabConfig';
import { LTCTabPages } from '../../pages';
import { WindowWrapperConfigProvider } from '../../../../providers/windowWrapperConfig';
import { WinContentWrapper } from '../../../../components/winContentWrapper';

const WrapperID = 'ltc-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { ltcTabKey } = useLTCTabConfigContext();

  const Comp = useMemo(() => {
    return LTCTabPages[ltcTabKey];
  }, [ltcTabKey]);

  return (
    <Wrapper
      action={action}
      customRef={ref}
      id={WrapperID}
      className="windowScreen wnstore"
    >
      <WindowWrapperConfigProvider id={WrapperID} width={width} height={height}>
        <SwitchTransition>
          <CSSTransition
            key={ltcTabKey}
            timeout={200}
            classNames={{
              enter: 'global-fade-enter',
              enterActive: 'global-fade-enter-active',
              enterDone: 'global-fade-enter-done',
              exit: 'global-fade-exit',
              exitActive: 'global-fade-exit-active',
              exitDone: 'global-fade-exit-done',
            }}
          >
            <Comp />
          </CSSTransition>
        </SwitchTransition>
      </WindowWrapperConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  background-color: #cfd4de;
  position: relative;
`;
