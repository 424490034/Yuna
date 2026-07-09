/**
 * 成员面板样式
 * 包含面板容器、搜索栏、状态摘要、分组列表、成员卡片等样式
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes, css } from 'styled-components';

/* 卡片入场动画 */
const cardEnter = keyframes`
  0% { opacity: 0; transform: translateY(8px) scale(0.97); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
`;

/* 在线状态脉冲动画 */
const statusPulse = keyframes`
  0%, 100% { box-shadow: 0 0 0 0 hsl(var(--success) / 0.4); }
  50% { box-shadow: 0 0 0 4px hsl(var(--success) / 0); }
`;

/* 徽章弹性入场动画 */
const badgeBounce = keyframes`
  0% { opacity: 0; transform: scale(0.5); }
  60% { transform: scale(1.1); }
  100% { opacity: 1; transform: scale(1); }
`;

/* Drawer内容容器 */
export const DrawerContent = styled.div`
  display: flex;
  flex-direction: column;
  height: 100%;
  gap: 12px;
`;

/* 搜索栏容器 */
export const SearchBarWrapper = styled.div`
  margin-bottom: 12px;
`;

/* 状态摘要条 */
export const StatusSummary = styled.div`
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  border-radius: 10px;
  background: hsl(var(--muted));
  margin-bottom: 12px;
  font-size: 0.75rem;
`;

/* 状态摘要项 */
export const StatusItem = styled.span`
  display: flex;
  align-items: center;
  gap: 4px;
  color: hsl(var(--foreground));
`;

/* 状态圆点 */
export const StatusDot = styled.span<{ $status: 'registered' | 'unregistered' | 'busy' | 'away' }>`
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: ${(props) => {
    switch (props.$status) {
      case 'registered':
        return 'hsl(var(--success))';
      case 'busy':
        return 'hsl(var(--warning))';
      case 'away':
        return 'hsl(var(--muted-foreground))';
      default:
        return 'hsl(var(--muted-foreground) / 0.7)';
    }
  }};
  flex-shrink: 0;

  ${(props) =>
    props.$status === 'registered' &&
    css`
      animation: ${statusPulse} 2s ease-in-out infinite;
    `}
`;

/* 分组标题 */
export const GroupHeader = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 4px 4px;
  font-size: 0.75rem;
  font-weight: 600;
  color: hsl(var(--muted-foreground));
  border-bottom: 1px solid hsl(var(--border));
  margin-bottom: 4px;
`;

/* 分组计数 */
export const GroupCount = styled.span`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  margin-left: auto;
`;

/* 成员卡片容器 */
export const MemberCardWrapper = styled.div<{
  $isExpanded: boolean;
  $isMuted: boolean;
  $index: number;
}>`
  position: relative;
  padding: 10px 12px;
  border-radius: 12px;
  background: hsl(var(--card));
  cursor: pointer;
  margin-bottom: 4px;
  transition:
    background var(--duration-normal) var(--ease-out),
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);
  animation: ${cardEnter} 0.3s var(--ease-out);
  animation-delay: ${(props) => props.$index * 50}ms;
  animation-fill-mode: backwards;
  border: 1px solid transparent;

  /* 禁言态左侧红色条 */
  &::before {
    content: '';
    position: absolute;
    left: 0;
    top: 8px;
    bottom: 8px;
    width: ${(props) => (props.$isMuted ? '4px' : '0px')};
    border-radius: 2px;
    background: hsl(var(--destructive));
    transition: width var(--duration-normal) var(--ease-out);
  }

  /* 展开时底部圆角为0 */
  border-bottom-left-radius: ${(props) => (props.$isExpanded ? '0' : '12px')};
  border-bottom-right-radius: ${(props) => (props.$isExpanded ? '0' : '12px')};

  &:hover {
    background: hsl(var(--muted));
    transform: translateY(-2px);
    box-shadow: var(--shadow-glow);
    border-color: hsl(var(--primary) / 0.15);
  }
`;

/* 卡片主行 */
export const MemberCardRow = styled.div`
  display: flex;
  align-items: center;
  gap: 10px;
`;

/* 头像容器 */
export const AvatarContainer = styled.div`
  position: relative;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
`;

/* Emoji头像 */
export const AvatarEmoji = styled.div<{ $colorCode: string }>`
  width: 36px;
  height: 36px;
  border-radius: 10px;
  background: ${(props) => props.$colorCode}15;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  box-shadow: var(--shadow-primary);
`;

/* 头像上的状态点 */
export const AvatarStatusDot = styled.span<{ $status: string }>`
  position: absolute;
  right: -2px;
  bottom: -2px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid hsl(var(--card));
  background: ${(props) => {
    switch (props.$status) {
      case 'registered':
        return 'hsl(var(--success))';
      case 'busy':
        return 'hsl(var(--warning))';
      case 'away':
        return 'hsl(var(--muted-foreground))';
      default:
        return 'hsl(var(--muted-foreground) / 0.7)';
    }
  }};
`;

/* 成员信息区 */
export const MemberInfoArea = styled.div`
  flex: 1;
  min-width: 0;
`;

/* 角色名称 */
export const MemberName = styled.div<{ $isMuted: boolean }>`
  font-size: 0.875rem;
  font-weight: 600;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  ${(props) =>
    props.$isMuted &&
    css`
      text-decoration: line-through;
      opacity: 0.6;
    `}
`;

/* Agent名称 */
export const AgentName = styled.div`
  font-size: 0.75rem;
  color: hsl(var(--muted-foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 角色徽章 */
export const RoleBadge = styled.span<{ $bgColor: string; $fgColor: string }>`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  background: ${(props) => props.$bgColor};
  color: ${(props) => props.$fgColor};
  animation: ${badgeBounce} 0.3s var(--ease-out);
  white-space: nowrap;
`;

/* 管理员标识 */
export const AdminBadge = styled.span`
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  background: hsl(var(--warning) / 0.15);
  color: hsl(var(--warning));
  white-space: nowrap;
`;

/* 禁言开关 */
export const MuteSwitch = styled.button<{ $isMuted: boolean }>`
  position: relative;
  width: 36px;
  height: 20px;
  border-radius: 10px;
  border: none;
  background: ${(props) =>
    props.$isMuted ? 'hsl(var(--destructive))' : 'hsl(var(--border))'};
  cursor: pointer;
  flex-shrink: 0;
  transition: background var(--duration-normal) var(--ease-out);
`;

/* 禁言开关旋钮 */
export const MuteSwitchKnob = styled.span<{ $isMuted: boolean }>`
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: hsl(var(--card));
  transition: transform var(--duration-normal) var(--ease-out);
  transform: ${(props) =>
    props.$isMuted ? 'translateX(16px)' : 'translateX(0)'};
`;

/* 详情展开区域 */
export const MemberDetailWrapper = styled.div<{ $isExpanded: boolean }>`
  max-height: ${(props) => (props.$isExpanded ? '300px' : '0px')};
  opacity: ${(props) => (props.$isExpanded ? 1 : 0)};
  padding: ${(props) =>
    props.$isExpanded ? '12px 12px 12px 48px' : '0 12px 0 48px'};
  background: hsl(var(--muted));
  border-radius: 0 0 12px 12px;
  overflow: hidden;
  transition:
    max-height var(--duration-normal) var(--ease-out),
    opacity var(--duration-normal) var(--ease-out),
    padding var(--duration-normal) var(--ease-out);
`;

/* 详情标签 */
export const DetailLabel = styled.div`
  font-size: 0.6875rem;
  font-weight: 600;
  color: hsl(var(--primary));
  margin-bottom: 4px;
  text-transform: uppercase;
  letter-spacing: 0.5px;
`;

/* 详情内容 */
export const DetailContent = styled.div`
  font-size: 0.75rem;
  line-height: 1.5;
  color: hsl(var(--foreground));
  margin-bottom: 12px;
`;

/* 操作链接按钮 */
export const DetailActionLink = styled.button<{ $danger?: boolean }>`
  padding: 0;
  border: none;
  background: transparent;
  font-size: 0.75rem;
  color: ${(props) =>
    props.$danger ? 'hsl(var(--destructive))' : 'hsl(var(--primary))'};
  cursor: pointer;
  text-decoration: none;
  font-weight: 500;
  transition: all var(--duration-normal) var(--ease-out);

  &:hover {
    text-decoration: underline;
    opacity: 0.8;
  }
`;

/* 操作按钮组 */
export const DetailActions = styled.div`
  display: flex;
  gap: 12px;
  flex-wrap: wrap;
`;

/* 空状态 */
export const EmptyMemberState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 16px;
  color: hsl(var(--muted-foreground));
  font-size: 0.875rem;
`;

/* 成员列表滚动容器 */
export const MemberListScroll = styled.div`
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 2px;
  }
`;
