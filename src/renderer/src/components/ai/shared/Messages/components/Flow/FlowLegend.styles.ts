// info FlowLegend 样式定义 — 图例组件

import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';

/** 图例容器 — 右上角浮动 */
export const LegendContainer = styled.div`
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 8px 10px;
  background: color-mix(in srgb, var(--background-primary) 90%, transparent);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  z-index: 10;
  pointer-events: none;
  backdrop-filter: blur(4px);
`;

/** 图例项 */
export const LegendItem = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
`;

/** 图例圆点（节点颜色标识） */
export const LegendDot = styled.span<{ $color: string }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: ${({ $color }) => $color};
`;

/** 图例线段（边类型标识） */
export const LegendLine = styled.span<{ $active?: boolean }>`
  width: 16px;
  height: 0;
  border-top: ${({ $active }) => ($active ? '2.25px' : '1.5px')} dashed
    ${({ $active }) => ($active ? 'var(--success)' : 'var(--text-desc)')};
  flex-shrink: 0;
`;

/** 图例文本 */
export const LegendText = styled.span`
  font-size: ${FontSize.XSmall};
  color: var(--text-secondary);
  white-space: nowrap;
`;
