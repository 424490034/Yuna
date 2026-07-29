// info RightPanelContentCard - 右侧面板内容卡片基础组件
// info 统一卡片视觉：圆角、边框、内边距、标题样式
import React, { type ReactNode } from 'react';
import styled from 'styled-components';
import { FontWeight } from '../../../../styles/FontWeight';

// info 卡片容器
const Card = styled.div`
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 12px;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 8px;
`;

// info 居中撑满 wrapper - 用于占位内容
const CenteredWrapper = styled.div`
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 12px;
  min-height: 0;
`;

// info 卡片标题栏
const CardHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

// info 标题图标
const CardIcon = styled.span`
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: hsl(var(--muted-foreground));
  font-size: 14px;
  flex-shrink: 0;
`;

// info 标题文字
const CardTitle = styled.h4`
  margin: 0;
  font-size: 14px;
  font-weight: ${FontWeight.Medium};
  color: hsl(var(--foreground));
  line-height: 1.4;
`;

// info 卡片内容区
const CardBody = styled.div`
  font-size: 14px;
  line-height: 1.5;
  color: hsl(var(--muted-foreground));
`;

// info RightPanelContentCard Props
export interface RightPanelContentCardProps {
  // info 卡片标题
  title?: string;
  // info 标题左侧图标
  icon?: ReactNode;
  // info 卡片内容
  children: ReactNode;
  // info 是否垂直水平居中撑满父容器
  centered?: boolean;
  // info 附加类名
  className?: string;
}

/**
 * RightPanelContentCard - 右侧面板统一的内容卡片组件。
 */
export const RightPanelContentCard: React.FC<RightPanelContentCardProps> = ({
  title,
  icon,
  children,
  centered = false,
  className,
}) => {
  const card = (
    <Card className={className}>
      {title && (
        <CardHeader>
          {icon && <CardIcon>{icon}</CardIcon>}
          <CardTitle>{title}</CardTitle>
        </CardHeader>
      )}
      <CardBody>{children}</CardBody>
    </Card>
  );

  // info 占位内容需要居中撑满时，外层包裹居中容器
  if (centered) {
    return <CenteredWrapper>{card}</CenteredWrapper>;
  }

  return card;
};
