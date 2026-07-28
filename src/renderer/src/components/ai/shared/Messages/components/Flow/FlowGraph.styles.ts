// info Flow 消息流可视化 — 样式定义
import styled from 'styled-components';
import { FontSize } from '../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../styles/FontWeight';

/** 流图容器 — SVG 画布外层 */
export const FlowContainer = styled.div`
  position: relative;
  overflow: auto;
  border: 0.5px solid var(--border-color);
  border-radius: 10px;
  background: var(--background-primary);
  min-height: 120px;
`;

/** SVG 画布 */
export const FlowSvg = styled.svg`
  display: block;
`;

/** 节点矩形 */
export const NodeRect = styled.rect<{ $type: string; $active?: boolean; $status?: string }>`
  fill: ${({ $type, $status }) => {
    if ($status === 'error') return 'var(--error-bg, rgba(239, 68, 68, 0.08))';
    if ($status === 'running') return 'var(--warning-bg, rgba(234, 179, 8, 0.08))';
    if ($type === 'tool-call') return 'var(--info-bg, rgba(59, 130, 246, 0.06))';
    if ($type === 'tool-result') return 'var(--success-bg, rgba(34, 197, 94, 0.06))';
    if ($type === 'agent-task') return 'var(--purple-bg, rgba(168, 85, 247, 0.06))';
    return 'var(--background-secondary)';
  }};
  stroke: ${({ $active, $status }) => {
    if ($active) return 'var(--primary)';
    if ($status === 'error') return 'var(--error)';
    if ($status === 'running') return 'var(--warning)';
    return 'var(--border-color)';
  }};
  stroke-width: ${({ $active }) => ($active ? 2 : 1)};
  rx: 8;
  ry: 8;
  cursor: pointer;
  transition: stroke 0.2s ease;

  &:hover {
    stroke: var(--primary);
    stroke-width: 2;
  }
`;

/** 节点标签文本 */
export const NodeLabel = styled.text`
  font-size: ${FontSize.Small};
  font-weight: ${FontWeight.Medium};
  fill: var(--text-primary);
  dominant-baseline: central;
  text-anchor: middle;
  pointer-events: none;
`;

/** 节点子标题文本 */
export const NodeSubtitle = styled.text`
  font-size: ${FontSize.XSmall};
  fill: var(--text-secondary);
  dominant-baseline: central;
  text-anchor: middle;
  pointer-events: none;
`;

/** 边路径 */
export const EdgePath = styled.path<{ $type: string }>`
  fill: none;
  stroke: var(--border-color);
  stroke-width: 1.5;
  stroke-dasharray: ${({ $type }) => ($type === 'branch' ? '4,3' : 'none')};
`;

/** 边箭头标记 */
export const EdgeArrow = styled.marker`
  fill: var(--border-color);
`;

/** 边标签 */
export const EdgeLabel = styled.text`
  font-size: ${FontSize.XSmall};
  fill: var(--text-desc);
  dominant-baseline: central;
  text-anchor: middle;
`;

/** 空状态提示 */
export const EmptyHint = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 120px;
  color: var(--text-desc);
  font-size: ${FontSize.Small};
`;