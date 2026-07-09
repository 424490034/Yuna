import React, { memo, useCallback, useMemo, useState } from 'react';
import { Col, Empty, Row, Spin } from 'antd';
import styled from 'styled-components';
import type { DesktopWallpaperModel } from '../../../../apis/wallpaper';
import { WallpaperCard } from './WallpaperCard';
import { InfiniteScroll } from '../../../../../../components/InfiniteScroll';

// info 壁纸网格属性
interface WallpaperGridProps {
  // info 壁纸列表
  wallpapers: DesktopWallpaperModel[];
  // info 是否加载中
  loading: boolean;
}

/** 壁纸网格组件，使用 memo 避免父组件状态变化时不必要的重渲染 */
export const WallpaperGrid = memo(function WallpaperGrid({
  wallpapers,
  loading,
}: WallpaperGridProps) {
  // info 当前展示数量（大屏初始展示更多）
  const [displayCount, setDisplayCount] = useState(() =>
    window.innerWidth >= 2560 ? 12 : 8,
  );

  // info 当前可见壁纸
  const visibleWallpapers = useMemo(() => {
    return wallpapers.slice(0, displayCount);
  }, [wallpapers, displayCount]);

  // info 加载更多壁纸
  const loadMore = useCallback(() => {
    setDisplayCount((prev) => Math.min(prev + 20, wallpapers.length));
  }, [wallpapers.length]);

  // info 是否还有更多壁纸
  const hasMore = displayCount < wallpapers.length;

  // info 加载中状态
  if (loading) {
    return (
      <StateWrap>
        <Spin size="large" tip="加载中..." />
      </StateWrap>
    );
  }

  // info 空列表状态
  if (!wallpapers || wallpapers.length === 0) {
    return (
      <StateWrap>
        <Empty
          description={<StateText>暂无壁纸</StateText>}
          image={Empty.PRESENTED_IMAGE_SIMPLE}
          imageStyle={{ opacity: 0.5 }}
        />
      </StateWrap>
    );
  }

  return (
    <GridScroll id="scrollableDiv">
      <Row gutter={[24, 24]}>
        {visibleWallpapers.map((wallpaper) => (
          <Col
            xs={24}
            sm={12}
            md={8}
            lg={6}
            xl={6}
            xxl={4}
            key={wallpaper.id}
          >
            <WallpaperCard wallpaper={wallpaper} />
          </Col>
        ))}
      </Row>
      <InfiniteScroll
        loadMore={loadMore}
        hasMore={hasMore}
        loader={
          <ScrollMessage>
            <Spin /> 加载更多...
          </ScrollMessage>
        }
        endMessage={<ScrollMessage>已经到底了</ScrollMessage>}
      />
    </GridScroll>
  );
});

// info 状态容器（居中展示加载/空状态）
const StateWrap = styled.div`
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
`;

// info 状态文本
const StateText = styled.span`
  color: var(--theme-window-text-secondary, #888);
`;

// info 网格滚动容器
const GridScroll = styled.div`
  width: 100%;
  height: 100%;
  overflow-y: auto;
  padding: 0 24px 24px;
`;

// info 滚动提示文本
const ScrollMessage = styled.div`
  padding: 20px;
  color: var(--theme-window-text-secondary, #888);
  text-align: center;
`;
