import React, { useCallback, useMemo, useRef, useState } from 'react';
import RGL, { WidthProvider } from 'react-grid-layout';
import styled from 'styled-components';
import { GridBackground } from './GridBackground';
import {
  WidgetContentType,
  WidgetListDataInfoType,
  WidgetType,
} from './consts';
import { DistributeWidget } from './DistributeWidget';
import { useBoardGridWidgetsContext } from '../../providers/boardGridWidgets';
import { transformToGridWidgets } from '../../transformers/transformToGridWidgets';

const ReactGridLayout = WidthProvider(RGL);

type WidgetOptionInfo = WidgetListDataInfoType & {
  type: WidgetType;
};

export type GridWidget = RGL.Layout & WidgetOptionInfo;

type BoardInfoType = Record<string, WidgetOptionInfo>;

export const GridLayout = () => {
  const wrapperRef = useRef<HTMLDivElement>(null);

  const [backgroundHeight, setBackgroundHeight] = useState(12);

  const { boardGridWidgets, setBoardGridWidgets, isOperate } =
    useBoardGridWidgetsContext();

  const boardInfo: BoardInfoType = useMemo(
    () =>
      boardGridWidgets.reduce(
        (acc, { i, widgetContentType, type }) => ({
          ...acc,
          [i]: { widgetContentType, type },
        }),
        {}
      ),
    [boardGridWidgets]
  );

  const handleGetNewHeight = useCallback(() => {
    if (wrapperRef?.current?.scrollHeight) {
      const maxHeight = Math.ceil(wrapperRef.current.scrollHeight / 120);
      setBackgroundHeight(maxHeight > 12 ? maxHeight : 12);
      return;
    }
    setBackgroundHeight(12);
  }, []);

  const handleLayoutChange = useCallback(
    (newLayouts: RGL.Layout[]) => {
      const transformedGridWidgets = transformToGridWidgets(
        newLayouts,
        boardGridWidgets
      );

      setBoardGridWidgets(transformedGridWidgets);

      handleGetNewHeight();
    },
    [boardGridWidgets, handleGetNewHeight, setBoardGridWidgets]
  );

  return (
    <>
      {isOperate && <GridBackground height={backgroundHeight} />}
      <Wrapper ref={wrapperRef}>
        <ReactGridLayout
          preventCollision
          autoSize
          margin={[0, 0]}
          useCSSTransforms
          rowHeight={120}
          layout={boardGridWidgets}
          onLayoutChange={handleLayoutChange}
          compactType={null}
          isDraggable={isOperate}
          isResizable={isOperate}
        >
          {boardGridWidgets.map((item) => {
            return (
              <StyleLayoutWrapper xCoord={item.x} yCoord={item.y} key={item.i}>
                <ContentWrapper>
                  <DistributeWidget
                    type={boardInfo[item.i]?.type}
                    contentType={
                      boardInfo[item.i]?.widgetContentType as WidgetContentType
                    }
                  />
                </ContentWrapper>
              </StyleLayoutWrapper>
            );
          })}
        </ReactGridLayout>
      </Wrapper>
    </>
  );
};

const Wrapper = styled.div`
  left: 0;
  top: 0;
  position: absolute;
  z-index: 3;
  width: 100%;
  overflow-y: auto;
  overflow-x: hidden;
`;

const ContentWrapper = styled.div`
  width: 100%;
  height: 100%;
  background: #fff;
  border-radius: 4px;
`;

const StyleLayoutWrapper = styled.div<{
  xCoord: number;
  yCoord: number;
}>`
  padding-left: ${(v) => (v.xCoord === 0 ? '0px' : '8px')};
  padding-top: ${(v) => (v.yCoord === 0 ? '0px' : '8px')};
  user-select: none;
  width: 100%;
  height: 100%;
  flex-direction: column;
  background-clip: content-box;
  font-size: 24px;

  &:hover {
    .boardDelete,
    .react-resizable-handle {
      visibility: visible;
    }
  }
`;
