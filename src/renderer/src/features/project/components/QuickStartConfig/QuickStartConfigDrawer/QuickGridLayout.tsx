import React, { useCallback, useMemo, useRef } from 'react';
import RGL, { WidthProvider } from 'react-grid-layout';
import { WidgetListDataInfoType, WidgetType } from '../../GridLayout/consts';
import styled from 'styled-components';
import {
  ProjectModel,
  QuickStart,
} from '../../../../../../../main/utils/nodeServer/types/project/basicsTypes';
import { OpenOrderComp } from '../../../pages/OperatingFloorPage/components/OperateFloorCard/components/projectListCard/components/BasicsCard/components/OpenOrders';
import { ProjectOrderSvgDict } from '../../../consts/svg';
import { ProjectControl } from '../../../../../../../main/utils/nodeServer/types/project/controlType';
import { IconPack } from '../../../../../components/Icon';
import { DeleteThree } from '@icon-park/react';
import { Color } from '../../../../../styles/Color';

const ReactGridLayout = WidthProvider(RGL);

type WidgetOptionInfo = WidgetListDataInfoType & {
  type: WidgetType;
};

export type GridWidget = RGL.Layout & WidgetOptionInfo;

type QuickGridLayoutProps = {
  value?: QuickStart[];
  onChange?: (data: QuickStart[]) => void;
  isDraggable?: boolean;
  controlData?: ProjectControl;
  projectModel?: ProjectModel;
  rowHeight?: number;
  isAutoHeight?: boolean;
};

export const handleGetRowsAndCols = (count: number) => {
  const rows = Math.floor(count / 4);
  let cols = count === 0 ? 0 : Math.ceil(count / 4) * 3;
  if (count % 4 === 0) {
    cols = 0;
  } else if (count % 4 === 1) {
    cols = 3;
  } else if (count % 4 === 2) {
    cols = 6;
  } else if (count % 4 === 3) {
    cols = 9;
  }
  return { rows, cols };
};

export const QuickGridLayout = ({
  value,
  onChange,
  isDraggable,
  controlData,
  projectModel,
  rowHeight,
  isAutoHeight,
}: QuickGridLayoutProps) => {
  const wrapperRef = useRef<HTMLDivElement>(null);

  const gridLayoutList = useMemo(() => {
    if (value) {
      return value.map((item) => ({
        ...item,
        mid: item.i,
      }));
    }
    return [];
  }, [value]);

  const handleLayoutChange = useCallback(
    (layout: RGL.Layout[]) => {
      const list = layout.map((item, index) => {
        const data = value?.find((res) => `${res.i}` === item.i);
        const { rows, cols } = handleGetRowsAndCols(index);

        return {
          ...data,
          ...item,
          y: rows,
          x: cols,
          w: data?.w || item.w,
        };
      });
      onChange?.(list as QuickStart[]);
    },
    [onChange, value]
  );

  const handleRemove = useCallback(
    (id: string) => {
      const list = gridLayoutList.filter((item) => item.i !== id);

      onChange?.(list);
    },
    [gridLayoutList, onChange]
  );

  return (
    <Wrapper ref={wrapperRef} isAutoHeight={!!isAutoHeight}>
      <ReactGridLayout
        autoSize
        margin={[8, 8]}
        useCSSTransforms
        rowHeight={rowHeight || 90}
        width={50}
        layout={gridLayoutList}
        onLayoutChange={handleLayoutChange}
        isResizable={false}
        cols={12}
        verticalCompact
        isDraggable={isDraggable}
        draggableCancel=".remove-icon"
      >
        {gridLayoutList.map((item) => {
          const Comp = OpenOrderComp[item.type];
          const svg = item.svg && ProjectOrderSvgDict[item.svg];

          return (
            <StyleLayoutWrapper key={item.i}>
              <ContentWrapper>
                {Comp && (
                  <Comp
                    key={item.id}
                    svg={svg}
                    order={item.order}
                    title={item.title}
                    controlData={controlData}
                    projectModel={projectModel}
                    isShowTooltip={false}
                  />
                )}
              </ContentWrapper>
              {isDraggable && (
                <CloseIconWrapper
                  className="remove-icon"
                  onClick={() => handleRemove(item.i)}
                >
                  <IconPack
                    Comp={DeleteThree}
                    theme="filled"
                    size="24"
                    color={Color.Error}
                  />
                </CloseIconWrapper>
              )}
            </StyleLayoutWrapper>
          );
        })}
      </ReactGridLayout>
    </Wrapper>
  );
};

const Wrapper = styled.div<{ isAutoHeight: boolean }>`
  width: 100%;
  ${({ isAutoHeight }) => (!isAutoHeight ? 'min-height: 300px;' : '')}
  overflow-y: auto;
  overflow-x: hidden;
`;

const CloseIconWrapper = styled.div`
  display: inline-block;
  width: 24px;
  height: 24px;
  right: 5px;
  top: 5px;
  position: absolute;
  cursor: pointer;
`;

const ContentWrapper = styled.div`
  width: 100%;
  height: 100%;
  border-radius: 15px;
  display: flex;
  align-items: center;
  justify-content: center;

  & > div {
    width: 100%;
    height: 100%;
  }
  svg {
    border-radius: 15px;
    width: 100%;
    height: 100%;
    padding: 10px;
    cursor: pointer;
    transition: background 0.3s ease, transform 0.2s ease;
    background-color: rgba(128, 128, 128, 0.211);
  }
`;

const StyleLayoutWrapper = styled.div`
  user-select: none;
  width: 100%;
  height: 100%;
  flex-direction: column;
  background-clip: content-box;
  font-size: 24px;
  position: relative;

  .remove-icon {
    opacity: 0;
    transition: all 0.5s;
  }

  &:hover {
    .boardDelete,
    .react-resizable-handle {
      visibility: visible;
    }

    .remove-icon {
      opacity: 1;
      transition: all 0.5s;
    }
  }
`;
