import React, { useCallback, useEffect, useState } from 'react';
import styled from 'styled-components';
import {
  useNowPlayingGet,
  useNowPlayingNext,
  useNowPlayingPrevious,
  useNowPlayingToggle,
} from '../../../apis/nowPlaying';
import { FontWeight } from '../../../styles/FontWeight';
import { FontSize } from '../../../styles/FontSize';
import { IconPack } from '../../Icon';
import { GoEnd, GoStart, Pause, PlayOne } from '@icon-park/react';
import { useDebouncedCallback } from 'use-debounce';
import { NowPlayingGetResponse } from '../../../../../main/utils/nodeServer/server/nowPlaying/get';

type MediaManageProps = {
  hide: boolean;
};

export const MediaManage = ({ hide }: MediaManageProps) => {
  const [, refreshNowPlayingFetch] = useNowPlayingGet(true);

  const [data, setData] = useState<NowPlayingGetResponse>();

  const [{ loading: toggleLoading }, nowPlayinggToggleFetch] =
    useNowPlayingToggle();

  const [{ loading: nextLoading }, nowPlayingNextFetch] = useNowPlayingNext();

  const [{ loading: previousLoading }, nowPlayingPreviousFetch] =
    useNowPlayingPrevious();

  const handleRefreshData = useCallback(async () => {
    const { data } = await refreshNowPlayingFetch();
    setData(data);
  }, [refreshNowPlayingFetch]);

  const handleTogglePlay = useDebouncedCallback(
    async () => {
      if (toggleLoading) {
        return;
      }
      await nowPlayinggToggleFetch();
      setTimeout(() => {
        handleRefreshData();
      }, 500);
    },
    500,
    {
      leading: false,
      trailing: true,
    },
  );

  const handleNext = useDebouncedCallback(
    async () => {
      if (nextLoading) {
        return;
      }
      await nowPlayingNextFetch();
      setTimeout(() => {
        handleRefreshData();
      }, 1000);
    },
    500,
    {
      leading: false,
      trailing: true,
    },
  );

  const handlePrevious = useDebouncedCallback(
    async () => {
      if (previousLoading) {
        return;
      }
      await nowPlayingPreviousFetch();
      setTimeout(() => {
        handleRefreshData();
      }, 1000);
    },
    500,
    {
      leading: false,
      trailing: true,
    },
  );

  useEffect(() => {
    if (!hide) {
      handleRefreshData();
      return;
    } else {
      setData(undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hide]);

  return (
    <Wrapper
      className="sidePane dpShad custome"
      data-hide={hide}
      style={{
        display: data?.appName ? 'flex' : 'none',
      }}
    >
      <Content className="p-5 pb-8">
        <AppWrapper>
          <span>{data?.displayName || data?.appName || '未知应用'}</span>
        </AppWrapper>
        <TitleWrapper>{data?.title ?? '未知音频'}</TitleWrapper>
        <ActionWrapper onClick={(e) => e.stopPropagation()}>
          <div>
            {data?.canPrevious && (
              <StyledIcon onClick={handlePrevious} Comp={GoStart} size={32} />
            )}
          </div>
          <div>
            {data?.isPlaying ? (
              <StyledIcon
                onClick={handleTogglePlay}
                Comp={Pause}
                size={32}
                theme="filled"
              />
            ) : (
              <StyledIcon
                onClick={handleTogglePlay}
                Comp={PlayOne}
                size={32}
                theme="filled"
              />
            )}
          </div>
          <div>
            {data?.canNext && (
              <StyledIcon onClick={handleNext} Comp={GoEnd} size={32} />
            )}
          </div>
        </ActionWrapper>
      </Content>
    </Wrapper>
  );
};

const StyledIcon = styled(IconPack)`
  cursor: pointer;
`;

const ActionWrapper = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  padding: 0 60px;
`;

const TitleWrapper = styled.div`
  font-size: ${FontSize.Large};
  font-weight: ${FontWeight.Bold};
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin-bottom: 24px;
`;

const AppWrapper = styled.div`
  font-size: ${FontSize.Medium};
  margin-bottom: 6px;
`;

const Content = styled.div`
  background: var(--bg2);
  gap: 2rem;
  width: 100%;
  min-height: 130px;
`;

const Wrapper = styled.div`
  --prefix: 'PANE';
  bottom: 440px;
  opacity: 0;
  pointer-events: none;

  &.custome[data-hide='false'] {
    pointer-events: auto;
    opacity: 1;
  }

  &[data-hide='true'] {
    transform: translateY(180%);
    animation: overflow-hider 0s ease-in-out 150ms forwards;
    transition: all cubic-bezier(0.62, 0, 0.32, 1) 150ms;
    opacity: 0;
  }
`;
