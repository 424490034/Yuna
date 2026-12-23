/**
 * 消息右键菜单：与悬浮工具条共用动作清单，锚定在消息右上角。
 */
import { useEffect, useRef } from 'react';
import { useClickOutside } from '../../hooks/useClickOutside';
import type { TurnActionId, TurnActionMenuItem } from '../../utils/turnActionsCore';

/** 组件参数 */
export interface TurnActionsContextMenuProps {
  /** 动作清单 */
  items: TurnActionMenuItem[];
  /** 执行动作 */
  onRun: (action: TurnActionId) => void;
  /** 关闭菜单 */
  onClose: () => void;
  /** 菜单无障碍名称 */
  ariaLabel: string;
}

/** 消息右键菜单 */
export function TurnActionsContextMenu({
  items,
  onRun,
  onClose,
  ariaLabel,
}: TurnActionsContextMenuProps) {
  // info 菜单容器引用：点击外部时关闭
  const rootRef = useRef<HTMLDivElement | null>(null);
  // info 关闭回调引用：键盘监听避免随回调重建
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useClickOutside(rootRef, true, onClose);

  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCloseRef.current();
      }
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, []);

  return (
    <div ref={rootRef} className="ref-turn-actions-menu" role="menu" aria-label={ariaLabel}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className="ref-turn-actions-menu__item"
          role="menuitem"
          data-turn-action={item.id}
          disabled={!item.enabled}
          onClick={() => {
            onRun(item.id);
            onClose();
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  );
}
