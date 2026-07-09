import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { CSSTransition, SwitchTransition } from 'react-transition-group';
import { useProjectTabConfigContext } from '../../providers/useTabConfig';
import { ProjectTabPages } from '../../pages';
import { WindowWrapperConfigProvider } from '../../../../providers/windowWrapperConfig';
import { UseBasicsStatConfigProvider } from '../../providers/useBasicsStatConfig';
import { WinContentWrapper } from '../../../../components/winContentWrapper';

const WrapperID = 'project-wrapper';

type ContentProps = {
  action: string;
};

export const Content = ({ action }: ContentProps) => {
  const { width, height, ref } = useResizeDetector();

  const { projectTabKey } = useProjectTabConfigContext();

  const Comp = useMemo(() => {
    return ProjectTabPages[projectTabKey];
  }, [projectTabKey]);

  return (
    <Wrapper
      action={action}
      customRef={ref}
      id={WrapperID}
      className="windowScreen wnstore"
    >
      <UseBasicsStatConfigProvider>
        <WindowWrapperConfigProvider
          id={WrapperID}
          width={width}
          height={height}
        >
          <SwitchTransition>
            <CSSTransition
              key={projectTabKey}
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
              <Comp />
            </CSSTransition>
          </SwitchTransition>
        </WindowWrapperConfigProvider>
      </UseBasicsStatConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  background-color: #cfd4de;
  position: relative;
`;
