import styled from 'styled-components';
import { WhiteColor } from '../../../../../styles/Color';

/** 工具栏容器 - 球体上方居中 */
export const ToolbarContainer = styled.div<{ $visible: boolean }>`
  position: absolute;
  bottom: calc(50% + 46px);
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  gap: 8px;
  opacity: ${({ $visible }) => ($visible ? 1 : 0)};
  pointer-events: ${({ $visible }) => ($visible ? 'auto' : 'none')};
  transition: opacity 0.25s ease;
  z-index: 20;
`;

/** 工具图标按钮 */
export const ToolButton = styled.div<{ $active?: boolean }>`
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background: ${({ $active }) =>
    $active ? WhiteColor.White : 'rgba(255,255,255,0.85)'};
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: all 0.2s cubic-bezier(0.34, 1.56, 0.64, 1);
  box-shadow: ${({ $active }) =>
    $active
      ? '0 0 8px rgba(255,255,255,0.5), 0 2px 8px rgba(0,0,0,0.15)'
      : '0 2px 8px rgba(0,0,0,0.15)'};

  &:hover {
    transform: scale(1.2);
    box-shadow: 0 3px 12px rgba(0,0,0,0.2);
  }

  &:active {
    transform: scale(0.9);
  }
`;

