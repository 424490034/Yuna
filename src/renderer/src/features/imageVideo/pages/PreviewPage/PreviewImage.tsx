import React, { useCallback, useEffect, useRef } from 'react';
import styled from 'styled-components';
import {
  TransformWrapper,
  TransformComponent,
  ReactZoomPanPinchContentRef,
} from 'react-zoom-pan-pinch';
import { useImageZoomConfigContext } from '../../providers/useImageZoomConfig';
import { useImageVideoTabConfigContext } from '../../providers/useImageVideoTabConfig';

const minScale = 0; // 最小缩放比例
const maxScale = 8; // 最大缩放比例

export const PreviewImage = () => {
  const { nowFile } = useImageVideoTabConfigContext();

  const { zoomRatio, onUpdateZoomRatio } = useImageZoomConfigContext();

  const transformRef = useRef<ReactZoomPanPinchContentRef | null>(null);

  // 映射百分比到 scale
  const scaleCompute = useCallback((zoomRatio: number) => {
    const scale = minScale + (maxScale - minScale) * (zoomRatio / 800);

    transformRef.current?.setTransform(0, 0, scale);
  }, []);

  useEffect(() => {
    scaleCompute(zoomRatio);
  }, [scaleCompute, zoomRatio]);

  // 映射 scale 到百分比
  const calculatePercent = useCallback(
    (scale: number) => {
      onUpdateZoomRatio(
        Math.ceil(((scale - minScale) / (maxScale - minScale)) * 800)
      );
    },
    [onUpdateZoomRatio]
  );

  return (
    <Wrapper>
      <TransformWrapper
        ref={transformRef}
        minScale={minScale}
        maxScale={maxScale}
        centerOnInit
        centerZoomedOut
        initialScale={1}
        onZoom={({ state: { scale } }) => {
          calculatePercent(scale);
        }}

        // customTransform={(x, y, scale) => {
        //   // 根据高度调整缩放
        //   return `scale(${scale}) translate(${x}px, ${y}px)`;
        // }}
      >
        <TransformComponent>
          <img
            src={nowFile?.path}
            alt="test"
            style={{
              height: '100%', // 按容器高度展示
              width: 'auto', // 自动调整宽度
              display: 'block',
              margin: '0 auto',
            }}
          />
        </TransformComponent>
      </TransformWrapper>
    </Wrapper>
  );
};

const Wrapper = styled.div`
  width: 100%;
  height: 100%;

  .react-transform-wrapper {
    width: 100%;
    height: 100%;
  }
`;
