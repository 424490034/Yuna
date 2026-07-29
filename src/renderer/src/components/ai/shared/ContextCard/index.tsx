import { CardWrapper, CardIcon, CardContent } from './styles';

import type { JSX } from "react";

// info 上下文卡片 Props
interface ContextCardProps {
  // info 图标（emoji 或 ReactNode）
  icon?: React.ReactNode;
  // info 卡片内容
  children: React.ReactNode;
  // info 自定义类名
  className?: string;
}

// info 上下文信息卡片
// info 通用插槽组件，用于展示 Feature 特有的上下文信息（页面 URL、壁纸数据等）
export function ContextCard(props: ContextCardProps): JSX.Element {
  const { icon = '🌐', children, className } = props;

  return (
    <CardWrapper className={className}>
      <CardIcon>{icon}</CardIcon>
      <CardContent>{children}</CardContent>
    </CardWrapper>
  );
}
