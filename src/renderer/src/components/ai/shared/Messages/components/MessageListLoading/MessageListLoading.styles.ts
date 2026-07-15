// info MessageListLoading 样式 — 消息列表初始加载骨架屏

import styled from 'styled-components';

/** 骨架屏容器 */
export const LoadingContainer = styled.div`
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 16px;
`;

/** 骨架文字行 */
export const SkeletonLine = styled.div<{ $width: string }>`
  height: 14px;
  width: ${({ $width }) => $width};
  border-radius: 4px;
  background: var(--background-secondary);
  animation: skeleton-pulse 1.5s ease-in-out infinite;

  @keyframes skeleton-pulse {
    0%, 100% { opacity: 0.4; }
    50% { opacity: 0.8; }
  }
`;

/** 骨架块 */
export const SkeletonBlock = styled.div<{ $height: number }>`
  height: ${({ $height }) => $height}px;
  border-radius: 8px;
  background: var(--background-secondary);
  animation: skeleton-pulse 1.5s ease-in-out infinite;
`;