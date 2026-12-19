import { useCallback, useId, type MouseEvent, type PointerEvent, type ReactNode } from 'react';

import type { DshContextMenuTarget, DshMenuPoint } from '../../extensions/dshRuntime/dshContextMenuService';

/** 可选观察值选择器。 */
type SnapshotSelector<T> = <Selected = T>(
  selector?: (value: T) => Selected,
  equal?: (left: Selected, right: Selected) => boolean,
) => Selected;

/** 官方 contextMenu.button Factory 注入的 owner 与 hooks。 */
export interface DshContextMenuButtonProps {
  readonly target: DshContextMenuTarget;
  readonly label: string;
  readonly size?: 'sm' | 'row';
  readonly opener?: string;
  readonly useOpener: SnapshotSelector<string | null>;
  readonly useRegisteredKinds: SnapshotSelector<readonly string[]>;
  readonly toggle: (button: string, target: DshContextMenuTarget, point: DshMenuPoint) => void;
}

/** 省略号图标，沿用宿主菜单的轻量线性视觉。 */
function DshMenuEllipsisIcon(): ReactNode {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      <circle cx="3" cy="8" r="1.25" fill="currentColor" />
      <circle cx="8" cy="8" r="1.25" fill="currentColor" />
      <circle cx="13" cy="8" r="1.25" fill="currentColor" />
    </svg>
  );
}

/** 只有目标种类存在已注册菜单提供器时才渲染的显式触发按钮。 */
export function DshContextMenuButton({
  target,
  label,
  size,
  opener,
  useOpener,
  useRegisteredKinds,
  toggle,
}: DshContextMenuButtonProps): ReactNode {
  const ownId = useId();
  const id = opener ?? ownId;
  const expanded = useOpener((current) => current === id);
  const available = useRegisteredKinds((kinds) => kinds.includes(target.kind));
  const handlePointerDown = useCallback((event: PointerEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
  }, []);
  const handleClick = useCallback((event: MouseEvent<HTMLButtonElement>): void => {
    event.stopPropagation();
    const button = event.currentTarget;
    button.focus({ preventScroll: true });
    const rect = button.getBoundingClientRect();
    toggle(id, target, { x: rect.left, y: rect.bottom });
  }, [id, target, toggle]);
  if (!available) {
    return null;
  }
  const className = size === 'sm'
    ? 'ref-dsh-ctx-trigger ref-dsh-ctx-trigger--toolbar'
    : size === 'row'
      ? 'ref-dsh-ctx-trigger ref-dsh-ctx-trigger--row'
      : 'ref-dsh-ctx-trigger';
  return (
    <button
      type="button"
      className={className}
      data-context-menu-trigger=""
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={expanded}
      title={size === 'sm' ? label : undefined}
      onPointerDown={handlePointerDown}
      onClick={handleClick}
    >
      <DshMenuEllipsisIcon />
    </button>
  );
}
