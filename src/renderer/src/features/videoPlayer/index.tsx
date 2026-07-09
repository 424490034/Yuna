import React from 'react';
import { useSelector } from 'react-redux';
import { AllReducers } from '../../reducers';
import styled from 'styled-components';
import { VideoPlayerToolBar } from './layout/ToolBar';
import { Content } from './components/Content';
import { WinContentWrapper } from '../../components/winContentWrapper';

export const VideoPlayer = () => {
  const wnapp = useSelector((state: AllReducers) => state.apps.players ?? {});

  return (
    <Wrapper
      className="msfiles floatTab dpShad"
      data-size={wnapp.size}
      data-max={wnapp.max}
      style={{
        ...(wnapp.size == 'cstm' ? (wnapp.dim as unknown as object) : null),
        zIndex: wnapp.z,
        borderRadius: wnapp.size === 'full' ? 0 : 12,
      }}
      data-hide={wnapp.hide}
      id={wnapp.icon + 'App'}
    >
      <VideoPlayerToolBar
        app={wnapp.action}
        icon={wnapp.icon}
        size={wnapp.size}
        name="音视频播放器"
        invert
      />
      {!wnapp.hide && (
        <WinContentWrapper
          action={wnapp.action as string}
          className="windowScreen flex flex-col"
        >
          <Content />
        </WinContentWrapper>
      )}
    </Wrapper>
  );
};

const Wrapper = styled.div``;
