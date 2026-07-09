import styled from 'styled-components';
import { Color } from '../../../styles/Color';

export const CanvasContainer = styled.div`
  position: absolute;
  left: 0;
  top: 0;
  will-change: width, height, transform;
`;

export const CanvasBody = styled.div`
  width: 100%;
  height: 100%;
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
`;

export const CanvasMask = styled.div`
  width: 100%;
  height: 100%;
  position: absolute;
  top: 0;
  right: 0;
  bottom: 0;
  left: 0;
  overflow: hidden;
`;

export const CanvasImage = styled.img`
  display: block;
  border: none;
  outline: none;
  will-change: transform;
  max-width: unset;
  image-rendering: -webkit-optimize-contrast;
  image-rendering: crisp-edges;
  -webkit-font-smoothing: antialiased;
`;

export const CanvasPanel = styled.canvas`
  width: 100%;
  height: 100%;
  position: absolute;
  left: 0;
  top: 0;
  right: 0;
  bottom: 0;
  will-change: width, height;
`;

export const CanvasSize = styled.div`
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translateX(-50%);
  background-color: rgba(0, 0, 0, 0.8);
  color: #fff;
  font-size: 12px;
  padding: 3px 4px;
  border-radius: 2px;
  white-space: nowrap;
  pointer-events: none;
`;

// Border components
export const BorderTop = styled.div`
  left: 0;
  top: 0;
  width: 100%;
  height: 2px;
  transform: translateY(-50%);
  position: absolute;
  background-color: ${Color.ScreenshotsBorder};
  pointer-events: none;
`;

export const BorderRight = styled.div`
  left: 100%;
  top: 0;
  width: 2px;
  height: 100%;
  transform: translateX(-50%);
  position: absolute;
  background-color: ${Color.ScreenshotsBorder};
  pointer-events: none;
`;

export const BorderBottom = styled.div`
  left: 0;
  top: 100%;
  width: 100%;
  height: 2px;
  transform: translateY(-50%);
  position: absolute;
  background-color: ${Color.ScreenshotsBorder};
  pointer-events: none;
`;

export const BorderLeft = styled.div`
  left: 0;
  top: 0;
  width: 2px;
  height: 100%;
  transform: translateX(-50%);
  position: absolute;
  background-color: ${Color.ScreenshotsBorder};
  pointer-events: none;
`;

// Point components
const PointBase = styled.div`
  width: 8px;
  height: 8px;
  position: absolute;
  background-color: ${Color.ScreenshotsPoint};
  border-radius: 50%;
  transform: translate(-50%, -50%);
`;

export const PointTop = styled(PointBase)`
  left: 50%;
  top: 0;
  cursor: ns-resize;
`;

export const PointTopRight = styled(PointBase)`
  left: 100%;
  top: 0;
  cursor: nesw-resize;
`;

export const PointRight = styled(PointBase)`
  left: 100%;
  top: 50%;
  cursor: ew-resize;
`;

export const PointRightBottom = styled(PointBase)`
  left: 100%;
  top: 100%;
  cursor: nwse-resize;
`;

export const PointBottom = styled(PointBase)`
  left: 50%;
  top: 100%;
  cursor: ns-resize;
`;

export const PointBottomLeft = styled(PointBase)`
  left: 0;
  top: 100%;
  cursor: nesw-resize;
`;

export const PointLeft = styled(PointBase)`
  left: 0;
  top: 50%;
  cursor: ew-resize;
`;

export const PointLeftTop = styled(PointBase)`
  left: 0;
  top: 0;
  cursor: nwse-resize;
`;