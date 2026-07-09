/**
 * 子智能体监控页面样式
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
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 24px;
`;

/* 标题区域 */
export const TitleSection = styled.div``;

/* 页面标题 */
export const PageTitle = styled.h1`
  font-size: 28px;
  font-weight: 600;
  font-family: 'Georgia', serif;
  color: hsl(var(--foreground));
  margin: 0;
  letter-spacing: -0.02em;
`;

/* 页面描述 */
export const PageDescription = styled.p`
  font-size: 14px;
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0 0;
`;

/* 操作按钮容器 */
export const ActionButtonsContainer = styled.div`
  display: flex;
  gap: 12px;
`;

/* 刷新按钮 */
export const RefreshButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 500;
  color: hsl(var(--foreground));
  background: hsl(var(--muted));
  border: 1px solid hsl(var(--border));
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    background: hsl(var(--muted) / 0.8);
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* 终止全部按钮 */
export const TerminateAllButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 500;
  color: white;
  background: hsl(var(--destructive));
  border: none;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    opacity: 0.9;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* 危险按钮 */
export const DangerButton = styled.button`
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 16px;
  font-size: 13px;
  font-weight: 500;
  color: white;
  background: hsl(var(--destructive));
  border: none;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s;

  &:hover {
    opacity: 0.9;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`;

/* 统计卡片容器 */
export const StatsContainer = styled.div`
  display: grid;
  grid-template-columns: repeat(4, 1fr);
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

/* 列表区域 */
export const ListSection = styled.div`
  display: flex;
  flex-direction: column;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  overflow: hidden;
`;

/* 列表头部 */
export const ListHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 列表标题 */
export const ListTitle = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
`;

/* 列表内容 */
export const ListContent = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 12px;
`;

/* 子智能体卡片 */
export const SubagentCard = styled.div<{ $status: string; $selected: boolean }>`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  background: hsl(var(--muted) / 0.3);
  border: 2px solid
    ${({ $status, $selected }) =>
      $selected
        ? 'hsl(160, 84%, 39%)'
        : $status === 'running'
          ? 'hsl(263, 70%, 50%)'
          : $status === 'completed'
            ? 'hsl(160, 84%, 39%)'
            : $status === 'failed'
              ? 'hsl(var(--destructive))'
              : 'transparent'};
  border-radius: 12px;
  margin-bottom: 8px;
  cursor: pointer;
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

/* 状态图标容器 */
export const StatusIconContainer = styled.div<{ $status: string }>`
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 12px;
  background: ${({ $status }) =>
    $status === 'running'
      ? 'hsl(263, 70%, 50% / 0.1)'
      : $status === 'completed'
        ? 'hsl(160, 84%, 39% / 0.1)'
        : $status === 'failed'
          ? 'hsl(var(--destructive) / 0.1)'
          : 'hsl(var(--muted))'};
`;

/* 子智能体信息 */
export const SubagentInfo = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 子智能体名称 */
export const SubagentName = styled.p`
  font-size: 14px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 子智能体任务 */
export const SubagentTask = styled.p`
  font-size: 12px;
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
`;

/* 子智能体元信息 */
export const SubagentMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
`;

/* 元信息标签 */
export const MetaTag = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  font-size: 11px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  background: hsl(var(--muted));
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

/* 详情面板 */
export const DetailSection = styled.div`
  display: flex;
  flex-direction: column;
  background: hsl(var(--card));
  border: 1px solid hsl(var(--border));
  border-radius: 16px;
  overflow: hidden;
`;

/* 详情头部 */
export const DetailHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 20px;
  border-bottom: 1px solid hsl(var(--border));
`;

/* 详情标题 */
export const DetailTitle = styled.h3`
  font-size: 16px;
  font-weight: 600;
  color: hsl(var(--foreground));
  margin: 0;
`;

/* 详情内容 */
export const DetailContent = styled.div`
  flex: 1;
  overflow-y: auto;
  padding: 20px;
`;

/* 详情项 */
export const DetailItem = styled.div`
  margin-bottom: 16px;

  &:last-child {
    margin-bottom: 0;
  }
`;

/* 详情标签 */
export const DetailLabel = styled.p`
  font-size: 12px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin: 0 0 4px 0;
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* 详情值 */
export const DetailValue = styled.p`
  font-size: 14px;
  color: hsl(var(--foreground));
  margin: 0;
  word-break: break-all;
`;

/* Token 使用进度条容器 */
export const TokenUsageContainer = styled.div`
  margin-top: 8px;
`;

/* Token 使用进度条 */
export const TokenUsageBar = styled.div`
  display: flex;
  height: 8px;
  background: hsl(var(--muted));
  border-radius: 4px;
  overflow: hidden;
`;

/* Token 使用进度段 */
export const TokenUsageSegment = styled.div<{ $color: string }>`
  height: 100%;
  background: ${({ $color }) => $color};
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 48px;
  color: hsl(var(--muted-foreground));
  text-align: center;
`;

/* 空状态图标 */
export const EmptyIcon = styled.div`
  font-size: 48px;
  margin-bottom: 16px;
  opacity: 0.5;
`;

/* 空状态文本 */
export const EmptyText = styled.p`
  font-size: 14px;
  margin: 0;
`;

/* 加载容器 */
export const LoadingContainer = styled.div`
  display: flex;
  align-items: center;
  justify-content: center;
  height: 100%;
`;

/* 信息行 */
export const InfoRow = styled.div`
  margin-bottom: 16px;

  &:last-child {
    margin-bottom: 0;
  }
`;

/* 信息标签 */
export const InfoLabel = styled.p`
  font-size: 12px;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin: 0 0 4px 0;
  text-transform: uppercase;
  letter-spacing: 0.05em;
`;

/* 信息值 */
export const InfoValue = styled.p<{ $error?: boolean }>`
  font-size: 14px;
  color: ${({ $error }) => ($error ? 'hsl(var(--destructive))' : 'hsl(var(--foreground))')};
  margin: 0;
  word-break: break-all;
`;
