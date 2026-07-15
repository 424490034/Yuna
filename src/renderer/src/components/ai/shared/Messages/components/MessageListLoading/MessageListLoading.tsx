// info MessageListLoading — 消息列表初始加载骨架屏。
// 带 delayMs 延迟显示，避免快速加载时的闪烁。

import React, { useState, useEffect } from 'react';
import * as S from './MessageListLoading.styles';

export interface MessageListLoadingProps {
  /** 延迟显示时间（ms），默认 1000ms，避免闪烁 */
  delayMs?: number;
}

export const MessageListLoading: React.FC<MessageListLoadingProps> = ({ delayMs = 1000 }) => {
  const [show, setShow] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setShow(true), delayMs);
    return () => clearTimeout(timer);
  }, [delayMs]);

  if (!show) return null;

  return (
    <S.LoadingContainer>
      {/* 模拟用户消息 */}
      <S.SkeletonLine $width="30%" />
      {/* 模拟助理消息块 */}
      <S.SkeletonBlock $height={80} />
      {/* 模拟助理消息 */}
      <S.SkeletonLine $width="60%" />
      <S.SkeletonLine $width="45%" />
      <S.SkeletonLine $width="75%" />
      <S.SkeletonLine $width="50%" />
    </S.LoadingContainer>
  );
};