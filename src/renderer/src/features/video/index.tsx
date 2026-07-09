import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { VideoGlobalConfigProvider } from './pages/VideoContent/providers/videoGlobalConfig';
import { VideoTabConfigProvider } from './providers/useVideoTabConfig';
import { WindowWrapperConfigProvider } from '../../providers/windowWrapperConfig';
import MoveSize from '../../components/MoveSize';
import { Sidebar } from './components/Sidebar';
import { Content } from './layout/Content';
import { Color } from '../../styles/Color';

export const VideosPage = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.videos ?? {});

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
        <VideoTabConfigProvider>
          <WindowWrapperConfigProvider id={containerId}>
            <VideoGlobalConfigProvider>
              <Sidebar app={wnapp.action} size={wnapp.size} invert />
              <MoveSize app={wnapp.action} />
              <Content action={wnapp.action as string} />
            </VideoGlobalConfigProvider>
          </WindowWrapperConfigProvider>
        </VideoTabConfigProvider>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div`
  background: ${Color.White};
  display: flex;
  flex-direction: row;
`;
