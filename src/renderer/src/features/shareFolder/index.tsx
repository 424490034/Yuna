import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { ShareFolderTabConfigProvider } from './providers/useShareFolderTabConfig';
import { Content } from './layout/Content';
import MoveSize from '../../components/MoveSize';
import { Sidebar } from './components/Sidebar';

export const ShareFolderPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.shareFolder2);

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
      }}
      data-hide={wnapp.hide}
      id={containerId}
    >
      {!wnapp.hide && (
        <ShareFolderTabConfigProvider>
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
        </ShareFolderTabConfigProvider>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background: #fff;
  display: flex;
  flex-direction: row;
`;
