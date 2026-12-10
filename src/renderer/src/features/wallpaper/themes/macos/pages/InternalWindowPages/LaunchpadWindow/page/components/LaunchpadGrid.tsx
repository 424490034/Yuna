import { MouseEvent, memo, useCallback } from 'react';
import styled from 'styled-components';
import { DesktopAppViewMode } from '../../../../../providers';
import { LaunchpadAppItem } from '../types';
import { LaunchpadAppCard } from './LaunchpadAppCard';

type LaunchpadGridProps = {
  apps: LaunchpadAppItem[];
  viewMode: DesktopAppViewMode;
  onOpen: (params: { app: LaunchpadAppItem }) => void;
  onContextMenu: (params: {
    event: MouseEvent<HTMLButtonElement>;
    app: LaunchpadAppItem;
  }) => void;
  onDragStart: (params: {
    event: React.DragEvent<HTMLElement>;
    app: LaunchpadAppItem;
  }) => void;
  /** info WacOS 编辑模式（launchpad.rs:1616）：长按进入，图标 jiggle */
  editMode?: boolean;
  onEnterEditMode?: () => void;
};

/** 应用网格展示组件，使用 memo 避免父组件状态变化时的不必要重渲染 */
export const LaunchpadGrid = memo(({
  apps,
  viewMode,
  onOpen,
  onContextMenu,
  onDragStart,
  editMode = false,
  onEnterEditMode,
}: LaunchpadGridProps) => {
  const renderApp = useCallback(
    (app: LaunchpadAppItem, index: number) => {
      return (
        <LaunchpadAppCard
          key={app.id}
          app={app}
          index={index}
          viewMode={viewMode}
          onOpen={onOpen}
          onContextMenu={onContextMenu}
          onDragStart={onDragStart}
          editMode={editMode}
          onEnterEditMode={onEnterEditMode}
        />
      );
    },
    [onContextMenu, onDragStart, onOpen, viewMode, editMode, onEnterEditMode],
  );

  return <Grid role="list" $viewMode={viewMode}>{apps.map(renderApp)}</Grid>;
});

LaunchpadGrid.displayName = 'LaunchpadGrid';

const Grid = styled.div<{ $viewMode: DesktopAppViewMode }>`
  display: grid;
  grid-template-columns: repeat(
    auto-fill,
    minmax(
      ${({ $viewMode }) => {
        if ($viewMode === 'extraLarge') return '156px';
        if ($viewMode === 'large') return '132px';
        if ($viewMode === 'small') return '82px';

        return '106px';
      }},
      1fr
    )
  );
  align-items: start;
  justify-items: center;
  align-content: start;
  width: 100%;
  min-height: 100%;
  gap: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '38px 34px';
    if ($viewMode === 'large') return '36px 30px';
    if ($viewMode === 'small') return '22px 14px';

    return '34px 28px';
  }};
  margin: 0 auto;
  padding: 12px clamp(12px, 3vw, 42px) 24px;
`;
