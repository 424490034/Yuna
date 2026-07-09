/**
 * 房间列表样式定义
 * 左侧栏布局，包含列表容器、纵向列表、头部区域、搜索框、空状态
 * 柔和渐变+光效设计系统
 */
import styled, { keyframes } from 'styled-components';

/* 淡入动画 */
const fadeIn = keyframes`
  0% { opacity: 0; }
  100% { opacity: 1; }
`;

/* 左侧栏容器 */
export const RoomListWrapper = styled.div`
  position: relative;
  display: flex;
  flex-direction: column;
  width: 300px;
  min-width: 300px;
  height: 100%;
  border-right: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  overflow: hidden;

  /* 右边光效 */
  &::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 1px;
    background: linear-gradient(
      180deg,
      hsl(var(--primary) / 0.2) 0%,
      transparent 50%,
      hsl(var(--primary) / 0.2) 100%
    );
  }
`;

/* 纵向列表布局 */
export const RoomListGrid = styled.div`
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  overflow-y: auto;
  padding: 0 8px;
  animation: ${fadeIn} 0.3s var(--ease-out);

  &::-webkit-scrollbar {
    width: 4px;
  }

  &::-webkit-scrollbar-thumb {
    background: hsl(var(--border));
    border-radius: 2px;
  }

  &::-webkit-scrollbar-thumb:hover {
    background: hsl(var(--muted-foreground));
  }
`;

/* 列表头部 */
export const RoomListHeader = styled.div`
  display: flex;
  flex-direction: column;
  padding: 16px 12px 8px;
  gap: 8px;
`;

/* 头部左侧区域 */
export const HeaderLeft = styled.div`
  display: flex;
  align-items: center;
  gap: 8px;
`;

/* 头部右侧区域 */
export const HeaderRight = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
`;

/* 页面标题 */
export const PageTitle = styled.h2`
  font-size: 1.5rem;
  font-weight: 700;
  color: hsl(var(--foreground));
  margin: 0;
  letter-spacing: -0.025em;
`;

/* 搜索输入框 */
export const SearchInput = styled.div`
  width: 100%;

  .ant-input {
    background: hsl(var(--muted));
    border-radius: 8px;
    border-color: hsl(var(--border));
    color: hsl(var(--foreground));
    font-size: 0.875rem;
  }

  .ant-input-affix-wrapper {
    background: hsl(var(--muted));
    border-radius: 8px;
    border-color: hsl(var(--border));
  }

  .ant-input:hover,
  .ant-input-affix-wrapper:hover {
    border-color: hsl(var(--primary) / 0.5);
  }

  .ant-input:focus,
  .ant-input-affix-wrapper-focused {
    border-color: hsl(var(--primary));
    box-shadow: 0 0 0 2px hsl(var(--primary) / 0.1);
  }
`;

/* 状态筛选下拉 */
export const StatusFilterWrapper = styled.div`
  width: 100%;

  .ant-select {
    width: 100%;
  }
`;

/* 空状态 */
export const EmptyState = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 40px 0;
  color: hsl(var(--muted-foreground));
`;

/* 空状态图标 */
export const EmptyIcon = styled.div`
  font-size: 36px;
  margin-bottom: 12px;
  color: hsl(var(--primary) / 0.4);
  animation: ${fadeIn} 0.5s var(--ease-out);
`;

/* 空状态文案 */
export const EmptyText = styled.p`
  font-size: 0.875rem;
  font-weight: 500;
  color: hsl(var(--muted-foreground));
  margin: 0;
`;

/* 空状态子文案 */
export const EmptySubText = styled.p`
  font-size: 0.75rem;
  font-weight: 400;
  color: hsl(var(--muted-foreground));
  margin: 4px 0 0;
  opacity: 0.7;
`;
