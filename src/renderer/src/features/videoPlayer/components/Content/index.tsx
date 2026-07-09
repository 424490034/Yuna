import React, { useState } from 'react';
import styled from 'styled-components';
import { VideoListCard } from './VideoListCard';
import { WindowWrapperConfigProvider } from '../../../../providers/windowWrapperConfig';
import { VideoStatConfigProvider } from '../../providers/useVideoStatConfig';
import { VideoPlayerCard } from './VideoPlayerCard';

const WrapperID = 'video-player-wrapper';

export const Content = () => {
  const [isShowListCard, setIsShowListCard] = useState(false);

  return (
    <Wrapper id={WrapperID}>
      <VideoStatConfigProvider>
        <WindowWrapperConfigProvider id={WrapperID}>
          <VideoPlayerCard
            onOpenVideoListCard={() => setIsShowListCard(!isShowListCard)}
          />
          <VideoListCard show={isShowListCard} />
        </WindowWrapperConfigProvider>
      </VideoStatConfigProvider>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  flex: 1;
  display: flex;
`;
