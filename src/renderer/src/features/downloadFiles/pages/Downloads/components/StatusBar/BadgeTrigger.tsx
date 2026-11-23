import React, { useCallback } from 'react';
import { BadgeBase, BadgeButton } from './styles';

/** 徽标触发器属性 */
export interface BadgeTriggerProps {
  /** 静态提示 */
  title: string;
  /** 交互标签 */
  actionLabel?: string;
  /** 点击回调 */
  onClick?: () => void;
  /** 徽标内容 */
  children: React.ReactNode;
}

/**
 * 徽标触发器
 * 提供按钮语义、焦点样式与回车/空格激活
 * @param props 触发器属性
 * @returns 徽标元素
 */
export const BadgeTrigger: React.FC<BadgeTriggerProps> = ({
  title,
  actionLabel,
  onClick,
  children,
}: BadgeTriggerProps) => {
  // 键盘激活
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (!onClick) {
        return;
      }
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        onClick();
      }
    },
    [onClick],
  );

  if (!onClick) {
    return <BadgeBase title={title}>{children}</BadgeBase>;
  }

  const label = actionLabel ?? title;
  return (
    <BadgeButton
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      onKeyDown={handleKeyDown}
    >
      {children}
    </BadgeButton>
  );
};
