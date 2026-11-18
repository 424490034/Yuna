import styled, { css } from 'styled-components';
import { DownloaderTheme } from '../../styles/tokens';

/** 节点视觉样式 */
const nodeTone = (kind: 'hook' | 'plugin' | 'rule') => {
  if (kind === 'hook') {
    return css`
      background: var(--dl-secondary);
      color: var(--dl-secondary-foreground);
      border-color: var(--dl-border);
    `;
  }
  if (kind === 'plugin') {
    return css`
      background: color-mix(
        in srgb,
        var(--dl-primary) 14%,
        var(--dl-background)
      );
      color: var(--dl-foreground);
      border-color: color-mix(in srgb, var(--dl-primary) 45%, var(--dl-border));
    `;
  }
  return css`
    background: var(--dl-muted);
    color: var(--dl-foreground);
    border-color: var(--dl-border);
  `;
};

/** 图区块 */
export const CallGraphSection = styled.section`
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 12px;
  padding-bottom: 16px;
`;

/** 图头部 */
export const GraphHeader = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
`;

/** 图标题区 */
export const GraphTitleBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
`;

/** 图标题 */
export const GraphTitle = styled.h2`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.form};
  font-weight: ${DownloaderTheme.fontWeight.semibold};
`;

/** 图说明 */
export const GraphHint = styled.p`
  margin: 0;
  font-size: ${DownloaderTheme.fontSize.tiny};
  line-height: 1.6;
  color: var(--dl-muted-foreground);
`;

/** 图工具栏 */
export const GraphToolbar = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
`;

/** 搜索框容器 */
export const GraphSearch = styled.div`
  flex: 1 1 220px;
  max-width: 340px;
  min-width: 0;
`;

/** 工具栏操作区 */
export const GraphActions = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-left: auto;
`;

/** 图例 */
export const GraphLegend = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 图例条目 */
export const LegendItem = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 6px;
`;

/** 图例色块 */
export const LegendSwatch = styled.span<{
  $kind: 'hook' | 'plugin' | 'rule';
}>`
  width: 10px;
  height: 10px;
  border-radius: 3px;
  border: 1px solid var(--dl-border);
  ${(props) => nodeTone(props.$kind)}
`;

/** 图视口 */
export const GraphViewport = styled.div`
  position: relative;
  flex: 1;
  min-height: 320px;
  border: 1px solid var(--dl-border);
  border-radius: 10px;
  background: var(--dl-card);
  overflow: auto;
`;

/** 图画布 */
export const GraphCanvas = styled.div<{ $width: number; $height: number }>`
  position: relative;
  width: ${(props) => props.$width}px;
  height: ${(props) => props.$height}px;
  min-width: 100%;
`;

/** 边图层 */
export const GraphEdgeLayer = styled.svg`
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
`;

/** 边路径 */
export const GraphEdgePath = styled.path<{ $active: boolean }>`
  fill: none;
  stroke: var(--dl-border);
  stroke-width: 1;
  opacity: 0.85;
  pointer-events: stroke;

  ${(props) =>
    props.$active &&
    css`
      stroke: var(--dl-focus-ring);
      stroke-width: 2;
      opacity: 1;
    `}
`;

/** 箭头填充 */
export const GraphArrowHead = styled.path`
  fill: var(--dl-muted-foreground);
`;

/** 图节点 */
export const GraphNode = styled.button<{
  $kind: 'hook' | 'plugin' | 'rule';
  $x: number;
  $y: number;
  $width: number;
  $height: number;
  $selected: boolean;
  $matched: boolean;
  $dimmed: boolean;
}>`
  position: absolute;
  left: ${(props) => props.$x}px;
  top: ${(props) => props.$y}px;
  display: flex;
  align-items: center;
  justify-content: center;
  width: ${(props) => props.$width}px;
  height: ${(props) => props.$height}px;
  padding: 0 8px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  font-size: ${DownloaderTheme.fontSize.tiny};
  font-weight: ${DownloaderTheme.fontWeight.medium};
  line-height: 1.2;
  text-align: center;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
  opacity: ${(props) => (props.$dimmed ? 0.55 : 1)};
  ${(props) => nodeTone(props.$kind)}
  ${(props) =>
    props.$selected &&
    css`
      box-shadow: 0 0 0 2px var(--dl-focus-ring);
      z-index: 2;
    `}
  ${(props) =>
    props.$matched &&
    !props.$selected &&
    css`
      border-color: var(--dl-focus-ring);
    `}

  &:focus-visible {
    outline: none;
    box-shadow: 0 0 0 2px var(--dl-focus-ring);
  }
`;

/** 选中条 */
export const GraphSelection = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 8px 10px;
  border: 1px solid var(--dl-border);
  border-radius: 8px;
  background: color-mix(in srgb, var(--dl-muted) 45%, transparent);
  font-size: ${DownloaderTheme.fontSize.tiny};
  color: var(--dl-muted-foreground);
`;

/** 空态文本 */
export const GraphEmpty = styled.p`
  margin: 0;
  padding: 24px;
  font-size: ${DownloaderTheme.fontSize.small};
  color: var(--dl-muted-foreground);
  text-align: center;
`;
