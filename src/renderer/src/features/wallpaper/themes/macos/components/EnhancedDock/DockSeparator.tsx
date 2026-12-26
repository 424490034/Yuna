import { motion } from 'framer-motion';
import React from 'react';
import styled from 'styled-components';
import { DockPosition, isHorizontalDockPosition } from '../../consts/dock';

type DockSeparatorProps = {
  visible?: boolean;
  dockPosition?: DockPosition;
  /** info WacOS：分隔线随放大 ×40/31（dock.rs:921-927），1 = 不放大 */
  magnifyScale?: number;
  /** info 自适应缩放比例，1 = 基准尺寸 */
  fitScale?: number;
};

// info 快捷栏分隔符组件
export const DockSeparator: React.FC<DockSeparatorProps> = ({
  visible = true,
  dockPosition = DockPosition.Bottom,
  magnifyScale = 1,
  fitScale = 1,
}) => {
  if (!visible) return null;

  return (
    <SeparatorWrapper
      key="dock-separator"
      layout
      initial={{ width: 0, opacity: 0, scale: 0 }}
      animate={{ width: 'auto', opacity: 1, scale: 1 }}
      exit={{ width: 0, opacity: 0, scale: 0 }}
      $fitScale={fitScale}
    >
      <SeparatorLine
        $dockPosition={dockPosition}
        $scale={magnifyScale}
        $fitScale={fitScale}
      />
    </SeparatorWrapper>
  );
};

// info 分隔线外层布局
const SeparatorWrapper = styled(motion.div)<{ $fitScale: number }>`
  display: flex;
  align-items: center;
  justify-content: center;
  align-self: center;
  padding: 0 ${({ $fitScale }) => 8 * $fitScale}px;
`;

// info 分隔线本体
const SeparatorLine = styled.div<{
  $dockPosition: DockPosition;
  $scale: number;
  $fitScale: number;
}>`
  /* info WacOS：分隔线随鼠标放大，缩放作用于主轴长度（dock.rs:921-927） */
  transform: scale${(p) => (isHorizontalDockPosition(p.$dockPosition) ? 'Y' : 'X')}(${(p) => p.$scale});
  width: ${(p) =>
    isHorizontalDockPosition(p.$dockPosition)
      ? '1px'
      : `${40 * p.$fitScale}px`};
  height: ${(p) =>
    isHorizontalDockPosition(p.$dockPosition)
      ? `${40 * p.$fitScale}px`
      : '1px'};
  background: rgba(255, 255, 255, 0.2);
  border-radius: 9999px;
`;
