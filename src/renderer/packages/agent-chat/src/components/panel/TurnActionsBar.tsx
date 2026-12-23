/**
 * 消息悬浮工具条：按动作清单渲染小图标按钮，禁用态与右键菜单保持一致。
 */
import { useMemo, type ReactNode } from 'react';
import type { TurnActionId, TurnActionMenuItem } from '../../utils/turnActionsCore';
import { IconCopy, IconGitSCM, IconHistory, IconPencil, IconPlay, IconRefresh } from '../common/icons';

/** 组件属性 */
export interface TurnActionsBarProps {
  /** 动作清单 */
  items: TurnActionMenuItem[];
  /** 执行动作 */
  onRun: (action: TurnActionId) => void;
  /** 工具栏无障碍名称 */
  ariaLabel: string;
  /** 追加的消息级动作（朗读、审阅改动等），渲染在轮次动作之后 */
  extraActions?: ReactNode;
  /** 附加类名 */
  className?: string;
  /** 是否有持续激活的消息级动作（朗读中/审阅开启时保持可见） */
  active?: boolean;
}

/** 动作图标映射 */
const ACTION_ICONS = {
  copy: IconCopy,
  edit: IconPencil,
  retry: IconRefresh,
  continue: IconPlay,
  rewind: IconHistory,
  fork: IconGitSCM,
} as const;

/** 消息悬浮工具条 */
export function TurnActionsBar({
  items,
  onRun,
  ariaLabel,
  extraActions,
  className,
  active = false,
}: TurnActionsBarProps) {
  // info 无任何动作时不渲染占位，避免空白悬浮条
  const visible = useMemo(() => items, [items]);
  if (visible.length === 0 && !extraActions) {
    return null;
  }
  return (
    <div
      className={`ref-turn-actions${active ? ' is-active' : ''}${className ? ` ${className}` : ''}`}
      role="toolbar"
      aria-label={ariaLabel}
    >
      {visible.map((item) => {
        const Icon = ACTION_ICONS[item.id];
        return (
          <button
            key={item.id}
            type="button"
            className="ref-turn-actions__btn"
            data-turn-action={item.id}
            title={item.label}
            aria-label={item.label}
            disabled={!item.enabled}
            onClick={() => onRun(item.id)}
          >
            <Icon />
          </button>
        );
      })}
      {extraActions}
    </div>
  );
}
