import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useResizeDetector } from 'react-resize-detector';
import { useLTCTabConfigContext } from '../../providers/useTabConfig';
import { LTCTabPages } from '../../pages';
import { WindowWrapperConfigProvider } from '../../../../providers/windowWrapperConfig';
import { WinContentWrapper } from '../../../../components/winContentWrapper';
import { SwitchTransition } from '../../../../components/SwitchTransition';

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
        <SwitchTransition statusKey={ltcTabKey} timeout={200}>
          <Comp />
        </SwitchTransition>
      </WindowWrapperConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled(WinContentWrapper)`
  background-color: #cfd4de;
  position: relative;
`;
