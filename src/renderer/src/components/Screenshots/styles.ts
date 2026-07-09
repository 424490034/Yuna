import styled from 'styled-components';
import { FontFamily } from '../../styles/FontFamily';

// 边框配置
export const borders = {
  top: {
    left: 0,
    top: 0,
    width: '100%',
    height: '2px',
    transform: 'translateY(-50%)',
  },
  right: {
    left: '100%',
    top: 0,
    width: '2px',
    height: '100%',
    transform: 'translateX(-50%)',
  },
  bottom: {
    left: 0,
    top: '100%',
    width: '100%',
    height: '2px',
    transform: 'translateY(-50%)',
  },
  left: {
    left: 0,
    top: 0,
    width: '2px',
    height: '100%',
    transform: 'translateX(-50%)',
  },
} as const;

// 控制点配置
export const points = {
  top: {
    left: '50%',
    top: 0,
    cursor: 'ns-resize',
  },
  'top-right': {
    left: '100%',
    top: 0,
    cursor: 'nesw-resize',
  },
  right: {
    left: '100%',
    top: '50%',
    cursor: 'ew-resize',
  },
  'right-bottom': {
    left: '100%',
    top: '100%',
    cursor: 'nwse-resize',
  },
  bottom: {
    left: '50%',
    top: '100%',
    cursor: 'ns-resize',
  },
  'bottom-left': {
    left: 0,
    top: '100%',
    cursor: 'nesw-resize',
  },
  left: {
    left: 0,
    top: '50%',
    cursor: 'ew-resize',
  },
  'left-top': {
    left: 0,
    top: 0,
    cursor: 'nwse-resize',
  },
} as const;

// 尺寸常量
export const BUTTON_SIZE = '35px';
export const SIZECOLOR_SIZE = '35px';

// 主容器样式
export const ScreenshotsContainer = styled.div`
  position: relative;
  transform: translateZ(0);
  cursor: crosshair;
  font-family: ${FontFamily.system};
  
  &,
  * {
    box-sizing: border-box;
    user-select: none;
  }
`;