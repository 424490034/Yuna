import React, { useEffect, useMemo, useState } from 'react';
import styled from 'styled-components';
import { VideoDesktopColor } from '../../../../styles/videoDesktopColor';
import { useDesktopMenuConfigContext } from '../../../../providers/useMenuConfig';
import { PlayListRadio } from './PlayListRadio';
import { Empty, Row } from 'antd';
import { Spinner } from '../../../../../../components/Spinner';
import { PlayListVideoCard } from './PlayListVideoCard';

export const VideoPlayListCard = () => {
  const { playListData, handleRefreshPlayList, playListLoading } =
    useDesktopMenuConfigContext();

  const [listId, setListId] = useState('');

  const playList = useMemo(() => {
    if (playListData?.list) {
      return playListData.list.map((item) => ({
        label: item.name,
        value: String(item.id),
      }));
    }
    return [];
  }, [playListData]);

  useEffect(() => {
    if (playListData?.list && playListData?.list.length > 0) {
      setListId(String(playListData.list[0].id));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const playListWallpaper = useMemo(() => {
    if (listId) {
      return (
        playListData?.list.find((item) => item.id === Number(listId))
          ?.wallpapers || []
      );
    }
    return [];
  }, [listId, playListData?.list]);

  return (
    <Wrapper>
      <TitleWrapper>
        <PlayListRadio
          list={playList}
          value={listId}
          onChange={(value) => setListId(value)}
        />
      </TitleWrapper>
      <ContentWrapper>
        {playListWallpaper && playListWallpaper.length > 0 ? (
          <Spinner loading={playListLoading}>
            <StyledRow gutter={24}>
              {playListWallpaper?.map((item) => {
                return (
                  <PlayListVideoCard
                    handleRefresh={handleRefreshPlayList}
                    key={item.id}
                    data={item}
                    wallpaperPlayerListId={listId}
                  />
                );
              })}
            </StyledRow>
          </Spinner>
        ) : (
          <EmptyWrapper>
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} />
          </EmptyWrapper>
        )}
      </ContentWrapper>
    </Wrapper>
  );
};

const StyledRow = styled(Row)`
  padding: 24px;
`;

const Wrapper = styled.div`
  color: ${VideoDesktopColor.TitleColor};
  display: flex;
  overflow: auto;
`;

const TitleWrapper = styled.div`
  padding: 5px;
  min-width: 150px;
  max-width: 300px;
`;

const ContentWrapper = styled.div`
  padding: 5px;
  flex: 1;
  overflow-x: hidden;
`;

const EmptyWrapper = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;

  .ant-empty-description {
    color: ${VideoDesktopColor.TitleColor};
  }
`;
