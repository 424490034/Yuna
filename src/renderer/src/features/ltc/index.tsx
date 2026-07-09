import React, { useMemo } from 'react';
import styled from 'styled-components';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import { UseLTCTabConfigProvider } from './providers/useTabConfig';
import { ToolBar, Content } from './layout';

export const LTCPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.lyrics);

  const memoizedContent = useMemo(() => {
    if (wnapp.hide) {
      return <></>;
    }
    return <Content action={wnapp.action as string} />;
  }, [wnapp.action, wnapp.hide]);

  const containerId = wnapp.icon + 'App';

  return (
    <UseLTCTabConfigProvider>
      <Wrapper
        className="msfiles floatTab dpShad relative"
        data-size={wnapp.size}
        data-max={wnapp.max}
        style={{
          ...(wnapp.size == 'cstm' ? wnapp.dim : null),
          borderRadius: wnapp.size === 'full' ? 0 : 12,
          zIndex: wnapp.z,
        }}
        data-hide={wnapp.hide}
        id={containerId}
      >
        <ToolBar
          app={wnapp.action}
          icon={wnapp.icon}
          size={wnapp.size}
          name="歌词工厂"
          invert
        />
        {memoizedContent}
      </Wrapper>
    </UseLTCTabConfigProvider>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  overflow: hidden;
`;
