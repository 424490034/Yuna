import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { AiTabConfigProvider } from './providers/useAiTabConfig';
import { Content } from './layout/Content';
import MoveSize from '../../components/MoveSize';
import { Sidebar } from './components/Sidebar';

export const AiPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.aiAgent);

  if (!wnapp) {
    return null;
  }

  const containerId = wnapp.icon + 'App';

  return (
    <Wrapper
      className="msfiles floatTab dpShad relative"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? wnapp.dim : null),
        borderRadius: wnapp.size === 'full' ? 0 : 12,
        zIndex: wnapp.z,
        overflow: 'hidden',
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      {!wnapp.hide && (
        <AiTabConfigProvider>
          <>
            <Sidebar
              invert
              app={wnapp.action}
              icon={wnapp.icon}
              size={wnapp.size}
            />

            <MoveSize app={wnapp.action} />

            <Content action={wnapp.action as string} />
          </>
        </AiTabConfigProvider>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background: #fff;
  display: flex;
  flex-direction: row;
  border-radius: 12px;
  user-select: text;

  & *::selection {
    background: #0074ff;
    color: #fff;
  }
`;
