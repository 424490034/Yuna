/**
 * 房间卡片样式定义
 * 侧栏列表项样式，选中高亮
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';

/* 卡片入场动画 */
const cardEnter = keyframes`
  0% {
    opacity: 0;
    transform: translateX(-8px);
  }
  100% {
    opacity: 1;
    transform: translateX(0);
  }
`;

/* 脉冲动画 */
const pulseAnimation = keyframes`
  0%, 100% {
    opacity: 1;
  }
  50% {
    opacity: 0.6;
  }
`;

/* 卡片容器（侧栏列表项） */
export const RoomCardWrapper = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  padding: 10px 12px;
  border-radius: 10px;
  background: transparent;
  cursor: pointer;
  transition:
    background var(--duration-normal) var(--ease-out),
    transform var(--duration-normal) var(--ease-out),
    box-shadow var(--duration-normal) var(--ease-out);
  animation: ${cardEnter} 0.3s var(--ease-out);

  &:hover {
    background: hsl(var(--muted) / 0.5);
    transform: translateX(2px);
  }

  /* 选中态左侧高亮条 */
  &.active {
    background: hsl(var(--primary) / 0.08);

    &::before {
      content: '';
      position: absolute;
      left: 0;
      top: 50%;
      transform: translateY(-50%);
      width: 3px;
      height: 60%;
      background: var(--gradient-primary);
      border-radius: 0 2px 2px 0;
      box-shadow: var(--glow-primary-sm);
    }
  }
`;

/* 卡片头部 */
export const RoomCardHeader = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 2px;
`;

/* 房间名称 */
export const RoomCardTitle = styled.span`
  font-size: 0.9375rem;
  font-weight: 600;
  color: hsl(var(--foreground));
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
`;

/* 房间描述 */
export const RoomCardDesc = styled.p`
  font-size: 0.75rem;
  font-weight: 400;
  color: hsl(var(--muted-foreground));
  line-height: 1.4;
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
`;

/* 卡片底部 */
export const RoomCardFooter = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 4px;
`;

/* 状态标签 */
export const RoomCardStatus = styled.span<{ $isActive: boolean }>`
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 6px;
  font-size: 0.6875rem;
  font-weight: 600;
  background: ${({ $isActive }) =>
    $isActive
      ? 'hsl(var(--primary) / 0.15)'
      : 'hsl(var(--muted))'};
  color: ${({ $isActive }) =>
    $isActive
      ? 'hsl(var(--primary))'
      : 'hsl(var(--muted-foreground))'};
  transition:
    background var(--duration-normal) var(--ease-out),
    color var(--duration-normal) var(--ease-out);
`;

/* 元信息 */
export const RoomCardMeta = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 0.6875rem;
  font-weight: 400;
  color: hsl(var(--muted-foreground));
`;

/* 未读消息红点 */
export const UnreadDot = styled.span<{ $count: number }>`
  position: absolute;
  top: 8px;
  right: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 16px;
  height: 16px;
  padding: 0 4px;
  border-radius: 8px;
  background: hsl(var(--destructive));
  color: hsl(var(--destructive-foreground));
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 0 8px hsl(var(--destructive) / 0.4);
  animation: ${pulseAnimation} 2s ease-in-out infinite;
`;
