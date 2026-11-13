/**
 * 消息悬浮工具条：按动作清单渲染小图标按钮，禁用态与右键菜单保持一致。
 */
import { useMemo } from 'react';
import type { TurnActionId, TurnActionMenuItem } from '../../utils/turnActionsCore';
import { IconCopy, IconGitSCM, IconHistory, IconPencil, IconPlay, IconRefresh } from '../common/icons';

/** 组件参数 */
export interface TurnActionsBarProps {
  /** 动作清单 */
  items: TurnActionMenuItem[];
  /** 执行动作 */
  onRun: (action: TurnActionId) => void;
  /** 工具条无障碍名称 */
  ariaLabel: string;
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
export function TurnActionsBar({ items, onRun, ariaLabel }: TurnActionsBarProps) {
  // info 无任何动作时不渲染占位，避免空白悬浮层
  const visible = useMemo(() => items, [items]);
  if (visible.length === 0) {
    return null;
  }
  return (
    <div className="ref-turn-actions" role="toolbar" aria-label={ariaLabel}>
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
    </div>
  );
}
