import { KeyboardEvent, MouseEvent, memo, useCallback, useMemo, useRef, useState } from 'react';
import styled from 'styled-components';
import { Icon } from '../../../../../../../../../components/General';
import { DesktopAppViewMode } from '../../../../../providers';
import { FontSize } from '../../../../../../../../../styles/FontSize';
import { FontWeight } from '../../../../../../../../../styles/FontWeight';
import { LaunchpadAppItem } from '../types';

type LaunchpadAppCardProps = {
  app: LaunchpadAppItem;
  index: number;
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

const isExternalIcon = (icon: string): boolean => {
  return (
    icon.startsWith('data:') || icon.includes(':\\') || icon.startsWith('http')
  );
};

// info 获取桌面应用图标尺寸
const getLaunchpadIconSize = (viewMode: DesktopAppViewMode): number => {
  if (viewMode === 'extraLarge') return 96;
  if (viewMode === 'large') return 78;
  if (viewMode === 'small') return 42;

  return 64;
};

export const LaunchpadAppCard = memo(function LaunchpadAppCard({
  app,
  index,
  viewMode,
  onOpen,
  onContextMenu,
  onDragStart,
  editMode = false,
  onEnterEditMode,
}: LaunchpadAppCardProps) {
  const [isDragging, setIsDragging] = useState(false);
  const iconSize = getLaunchpadIconSize(viewMode);

  const handleDoubleClick = useCallback(() => {
    onOpen({ app });
  }, [app, onOpen]);

  // info WacOS：长按 650ms 进入编辑模式（jiggle）
  const longPressRef = useRef<number | null>(null);
  const cancelLongPress = useCallback(() => {
    if (longPressRef.current !== null) {
      window.clearTimeout(longPressRef.current);
      longPressRef.current = null;
    }
  }, []);
  const handlePointerDown = useCallback(() => {
    if (!onEnterEditMode || editMode) return;
    cancelLongPress();
    longPressRef.current = window.setTimeout(() => {
      longPressRef.current = null;
      onEnterEditMode();
    }, 650);
  }, [cancelLongPress, editMode, onEnterEditMode]);

  // info 编辑模式：每卡固定一个 ±2° 内的抖角（parity 交替方向）
  const jiggleAngle = useMemo(() => {
    const a = 1.1 + (index % 5) * 0.18;
    return index % 2 === 0 ? a : -a;
  }, [index]);

  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLButtonElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;

      event.preventDefault();
      onOpen({ app });
    },
    [app, onOpen],
  );

  const handleContextMenu = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      onContextMenu({ event, app });
    },
    [app, onContextMenu],
  );

  const handleDragStart = useCallback(
    (event: React.DragEvent<HTMLElement>) => {
      setIsDragging(true);
      onDragStart({ event, app });
    },
    [app, onDragStart],
  );

  const handleDragEnd = useCallback(() => {
    setIsDragging(false);
  }, []);

  return (
    <AppButton
      role="listitem"
      type="button"
      draggable
      aria-label={`打开 ${app.name}`}
      style={
        editMode
          ? { animationDelay: '0ms', ['--jiggle-angle' as string]: `${jiggleAngle}deg` }
          : { animationDelay: `${Math.min(index * 10, 70)}ms` }
      }
      $dragging={isDragging}
      $viewMode={viewMode}
      $animate={index < 8}
      $jiggle={editMode}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
      onContextMenu={handleContextMenu}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onPointerDown={handlePointerDown}
      onPointerUp={cancelLongPress}
      onPointerLeave={cancelLongPress}
    >
      <IconFrame $pinned={app.isPinnedToDock} $viewMode={viewMode}>
        <Icon
          className="dskIcon prtclk"
          src={app.icon}
          pr
          width={iconSize}
          menu="app"
          ext={isExternalIcon(app.icon) ? true : undefined}
        />
      </IconFrame>
      <AppName title={app.name} $viewMode={viewMode}>{app.name}</AppName>
      {app.isPinnedToDock ? <PinnedDot /> : null}
    </AppButton>
  );
});

const AppButton = styled.button<{ $dragging: boolean; $viewMode: DesktopAppViewMode; $animate: boolean; $jiggle: boolean }>`
  position: relative;
  width: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '156px';
    if ($viewMode === 'large') return '132px';
    if ($viewMode === 'small') return '82px';

    return '106px';
  }};
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 9px;
  border: 0;
  color: var(--theme-window-text-primary);
  background: transparent;
  cursor: pointer;
  user-select: none;
  outline: 2px solid transparent;
  outline-offset: 4px;
  opacity: ${({ $dragging, $animate }) => ($dragging ? 0.42 : $animate ? 0 : 1)};
  transform-origin: center center;
  animation: ${({ $animate }) => ($animate ? 'launchpad-card-in 0.18s ease forwards' : 'none')};
  transition:
    transform 0.18s ease,
    opacity 0.18s ease;

  &:hover {
    transform: translateY(-2px) scale(1.05);
  }
  &:active {
    transform: scale(0.96);
  }
  &:focus-visible {
    border-radius: 18px;
    box-shadow: 0 0 0 3px rgba(255, 255, 255, 0.5);
  }

  /* info WacOS 编辑模式 jiggle：±2° 内抖动，帧间隔跳帧（launchpad.rs:1616） */
  ${({ $jiggle }) =>
    $jiggle
      ? `
    animation: launchpad-jiggle 0.26s ease-in-out infinite alternate;
    &:hover {
      transform: none;
    }
    &:active {
      transform: none;
    }
  `
      : ''}

  @keyframes launchpad-jiggle {
    from {
      transform: rotate(calc(var(--jiggle-angle, 1deg) * -0.6));
    }
    to {
      transform: rotate(var(--jiggle-angle, 1deg));
    }
  }

  @media (prefers-reduced-motion: reduce) {
    opacity: 1;
    animation: none;
    transition: none;

    &:hover,
    &:active {
      transform: none;
    }
  }

  @keyframes launchpad-card-in {
    from {
      opacity: 0;
      transform: scale(0.9);
    }

    to {
      opacity: 1;
      transform: scale(1);
    }
  }
`;

const IconFrame = styled.div<{ $pinned: boolean; $viewMode: DesktopAppViewMode }>`
  position: relative;
  overflow: hidden;
  width: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '112px';
    if ($viewMode === 'large') return '92px';
    if ($viewMode === 'small') return '52px';

    return '76px';
  }};
  height: ${({ $viewMode }) => {
    if ($viewMode === 'extraLarge') return '112px';
    if ($viewMode === 'large') return '92px';
    if ($viewMode === 'small') return '52px';

    return '76px';
  }};
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: ${({ $viewMode }) => ($viewMode === 'small' ? '16px' : '22px')};
  background: ${(props) =>
    props.$pinned ? 'var(--theme-window-surface-strong)' : 'var(--theme-window-surface-soft)'};
  box-shadow:
    0 20px 40px rgba(0, 0, 0, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.18);

  &::after {
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: linear-gradient(135deg, rgba(255, 255, 255, 0.3), transparent 62%);
    content: '';
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.18s ease;
  }

  ${AppButton}:hover &::after {
    opacity: 1;
  }

  @media (prefers-reduced-motion: reduce) {
  }
`;

const AppName = styled.span<{ $viewMode: DesktopAppViewMode }>`
  width: 100%;
  min-height: 34px;
  display: -webkit-box;
  overflow: hidden;
  color: var(--theme-window-text-primary);
  font-size: ${({ $viewMode }) => ($viewMode === 'small' ? FontSize.XSmall : FontSize.Small)};
  font-weight: ${FontWeight.Medium};
  line-height: 17px;
  text-align: center;
  text-shadow: 0 1px 4px var(--theme-window-shadow);
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
`;

const PinnedDot = styled.span`
  position: absolute;
  top: 3px;
  right: 12px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--theme-accent);
  box-shadow: 0 0 12px var(--theme-accent);
`;
