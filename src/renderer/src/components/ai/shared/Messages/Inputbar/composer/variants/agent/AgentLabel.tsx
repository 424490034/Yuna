// info Agent 标签组件
// info 显示 Agent 名称和头像的简单标签组件

import React from 'react';
import { Bot } from 'lucide-react';

// info Agent 配置类型
interface AgentConfiguration {
  icon?: string;
  avatar?: string;
  name?: string;
}

// info Agent 标签组件 Props
export interface AgentLabelProps {
  // info Agent 实体
  agent?: { name?: string; configuration?: AgentConfiguration | null } | undefined | null;
  // info 头像尺寸
  avatarSize?: number;
  // info 自定义类名
  classNames?: {
    container?: string;
    avatar?: string;
    name?: string;
  };
  // info 是否隐藏图标
  hideIcon?: boolean;
}

// info 简易 class 名拼接工具
const cn = (...classes: (string | false | null | undefined)[]): string =>
  classes.filter(Boolean).join(' ');

// info 从 Agent 配置中获取头像图标
const getAgentAvatarFromConfiguration = (
  configuration?: AgentConfiguration | null,
): string | undefined => {
  return configuration?.icon || configuration?.avatar;
};

// info Agent 图标组件
const AgentIcon: React.FC<{
  emoji?: string;
  className?: string;
  size?: number;
}> = ({ emoji, className, size = 24 }) => {
  if (!emoji) {
    return (
      <Bot
        size={size}
        aria-hidden
        className={cn('shrink-0 text-muted-foreground', className)}
      />
    );
  }
  return (
    <span
      className={cn('shrink-0 flex items-center justify-center', className)}
      style={{ fontSize: size, width: size, height: size }}
      aria-hidden
    >
      {emoji}
    </span>
  );
};

// info Agent 标签组件
export const AgentLabel: React.FC<AgentLabelProps> = ({
  agent,
  avatarSize = 24,
  classNames,
  hideIcon,
}) => {
  const emoji = getAgentAvatarFromConfiguration(agent?.configuration);

  return (
    <div className={cn('flex w-full items-center gap-2 truncate', classNames?.container)}>
      {!hideIcon && (
        <AgentIcon emoji={emoji} className={classNames?.avatar} size={avatarSize} />
      )}
      <span className={cn('truncate text-foreground', classNames?.name)}>
        {agent?.name ?? ''}
      </span>
    </div>
  );
};