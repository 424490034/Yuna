/**
 * 消息路由可视化页面样式
 */
import styled from 'styled-components';

/* 页面容器 */
export const PageContainer = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  background: hsl(var(--background));
`;

/* 内容包装器 */
export const ContentWrapper = styled.div`
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 24px;
  overflow: hidden;
`;

/* 头部区域 */
export const HeaderSection = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 24px;
`;

/* 标题区域 */
export const TitleSection = styled.div`
  flex: 1;
`;

/* 页面标题 */
export const PageTitle = styled.h1`
  font-size: 28px;
  font-weight: 700;
  color: hsl(var(--foreground));
  margin: 0;
  font-family: 'Georgia', serif;
  letter-spacing: -0.02em;
`;

/* 页面描述 */
export const PageDescription = styled.p`
  font-size: 14px;
  color: hsl(var(--foreground) / 0.7);
  margin: 8px 0 0 0;
`;

/* 操作按钮容器 */
export const ActionButtonsContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
`;

/* 添加按钮 */
export const AddButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 500;
  color: white;
  background: hsl(263, 70%, 50%);
  border: none;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: hsl(263, 70%, 45%);
  }
`;

/* 统计卡片容器 */
export const StatsContainer = styled.div`
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-bottom: 24px;
`;

/* 统计卡片 */
export const StatCard = styled.div<{ $color?: string }>`
  display: flex;
  flex-direction: column;
  padding: 16px 20px;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  transition: all 0.2s;

  &:hover {
    border-color: ${({ $color }) => $color || 'hsl(var(--border))'};
    box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
  }
`;

/* 统计标签 */
export const StatLabel = styled.span`
  font-size: 12px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* 统计值 */
export const StatValue = styled.span<{ $color?: string }>`
  font-size: 28px;
  font-weight: 600;
  color: ${({ $color }) => $color || 'hsl(var(--foreground))'};
  margin-top: 4px;
`;

/* 主内容区域 */
export const MainContent = styled.div`
  display: grid;
  grid-template-columns: 1fr 400px;
  gap: 24px;
  flex: 1;
  overflow: hidden;
`;

/* 图区域 */
export const GraphSection = styled.div`
  display: flex;
  flex-direction: column;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  overflow: hidden;
`;

/* 图头部 */
export const GraphHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 图标题 */
export const GraphTitle = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
`;

/* 图内容 */
export const GraphContent = styled.div`
  flex: 1;
  overflow: hidden;
  padding: 16px;
`;

/* 规则列表区域 */
export const RulesSection = styled.div`
  display: flex;
  flex-direction: column;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  overflow: hidden;
`;

/* 规则列表头部 */
export const RulesHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 规则列表标题 */
export const RulesTitle = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
`;

/* 规则列表内容 */
export const RulesContent = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 12px;
`;

/* 规则卡片 */
export const RuleCard = styled.div<{ $enabled: boolean; $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  background: hsl(var(--muted) / 0.3);
  border: 2px solid
    ${({ $selected }) =>
      $selected
        ? 'hsl(263, 70%, 50%)'
        : 'transparent'};
  border-radius: 12px;
  margin-bottom: 8px;
  cursor: pointer;
  opacity: ${({ $enabled }) => ($enabled ? 1 : 0.6)};
  transition: all 0.2s;

  &:hover {
    background: hsl(var(--muted) / 0.5);
  }

  &:focus {
    outline: none;
    box-shadow: 0 0 0 3px hsl(263, 70%, 50% / 0.3);
  }

  &:focus-visible {
    outline: 2px solid hsl(263, 70%, 50%);
    outline-offset: 2px;
  }

  &:last-child {
    margin-bottom: 0;
  }
`;

/* 规则信息 */
export const RuleInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 规则名称 */
export const RuleName = styled.p`
  font-size: 14px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 规则描述 */
export const RuleDescription = styled.p`
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 规则元信息 */
export const RuleMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
`;

/* 元信息标签 */
export const MetaTag = styled.span<{ $variant?: 'success' | 'warning' | 'default' }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 500;
  color: ${({ $variant }) =>
    $variant === 'success'
      ? 'hsl(160, 84%, 39%)'
      : $variant === 'warning'
        ? 'hsl(38, 92%, 50%)'
        : 'hsl(var(--muted-foreground))'};
  background: ${({ $variant }) =>
    $variant === 'success'
      ? 'hsl(160, 84%, 39% / 0.1)'
      : $variant === 'warning'
        ? 'hsl(38, 92%, 50% / 0.1)'
        : 'hsl(var(--muted))'};
  border-radius: 6px;
`;

/* 操作按钮 */
export const ActionButton = styled.button<{ $variant?: 'danger' | 'primary' }>`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background: ${({ $variant }) =>
    $variant === 'danger'
      ? 'hsl(var(--destructive) / 0.1)'
      : $variant === 'primary'
        ? 'hsl(263, 70%, 50% / 0.1)'
        : 'hsl(var(--muted))'};
  color: ${({ $variant }) =>
    $variant === 'danger'
      ? 'hsl(var(--destructive))'
      : $variant === 'primary'
        ? 'hsl(263, 70%, 50%)'
        : 'hsl(var(--muted-foreground))'};
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    opacity: 0.8;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px 24px;
  color: hsl(var(--muted-foreground));
`;

/* 空状态文本 */
export const EmptyText = styled.p`
  font-size: 14px;
  margin: 16px 0 0 0;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
`;

/* 开关容器 */
export const SwitchContainer = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 开关 */
export const ToggleSwitch = styled.button<{ $checked: boolean }>`
  position: relative;
  width: 44px;
  height: 24px;
  border: none;
  border-radius: 12px;
  background: ${({ $checked }) =>
    $checked ? 'hsl(263, 70%, 50%)' : 'hsl(var(--muted))'};
  cursor: pointer;
  transition: all 0.2s;

  &::after {
    content: '';
    position: absolute;
    top: 2px;
    left: ${({ $checked }) => ($checked ? '22px' : '2px')};
    width: 20px;
    height: 20px;
    border-radius: 50%;
    background: white;
    transition: all 0.2s;
  }
`;

/* 刷新按钮 */
export const RefreshButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 16px;
  border: 1px solid hsl(var(--border));
  border-radius: 10px;
  background: hsl(var(--card));
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  transition: all 0.2s;

  &:hover {
    background: hsl(var(--muted));
    color: hsl(var(--foreground));
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;
