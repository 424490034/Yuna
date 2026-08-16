// info MessageNavigation 组件 - 右侧浮动导航面板
// info 鼠标移动到右侧触发区域显示，包含上/下消息导航和滚动到顶/底按钮
import React, { useState, useCallback, useEffect, useRef } from 'react';
// 图标组件
import { CloseOutlined, VerticalAlignTopOutlined, VerticalAlignBottomOutlined, UpOutlined, DownOutlined } from '@ant-design/icons';
// 样式组件
import * as S from './MessageNavigation.styles';

export interface MessageNavigationProps {
  messageIds: string[];
  activeMessageId: string | null;
  onScrollToTop: () => void;
  onScrollToBottom: () => void;
  onNavigate: (messageId: string) => void;
  visible?: boolean;
}

// info MessageNavigation — 右侧浮动导航面板
export const MessageNavigation: React.FC<MessageNavigationProps> = ({
  messageIds,
  activeMessageId,
  onScrollToTop,
  onScrollToBottom,
  onNavigate,
  visible: controlledVisible,
}) => {
  // info 鼠标悬停状态
  const [isHovering, setIsHovering] = useState(false);
  // info 手动关闭状态，关闭后 5 秒自动恢复
  const [manuallyClosed, setManuallyClosed] = useState(false);
  // info 关闭延迟定时器
  const closeTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);

  // info 面板可见性：受控优先，否则由悬停状态决定
  const visible = controlledVisible !== undefined ? controlledVisible : (isHovering && !manuallyClosed);

  // info 鼠标进入触发区域，取消延迟关闭
  const handleMouseEnter = useCallback(() => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    setIsHovering(true);
  }, []);

  // info 鼠标离开触发区域，延迟 500ms 关闭
  const handleMouseLeave = useCallback(() => {
    closeTimerRef.current = setTimeout(() => setIsHovering(false), 500);
  }, []);

  // info 手动关闭导航面板
  const handleClose = useCallback(() => {
    setManuallyClosed(true);
    setIsHovering(false);
  }, []);

  // info 手动关闭后 5 秒自动恢复
  useEffect(() => {
    if (manuallyClosed) {
      const timer = setTimeout(() => setManuallyClosed(false), 5000);
      return () => clearTimeout(timer);
    }
  }, [manuallyClosed]);

  // info 卸载时清理悬停关闭定时器，防止卸载后 setState
  useEffect(() => {
    return () => {
      if (closeTimerRef.current) {
        clearTimeout(closeTimerRef.current);
        closeTimerRef.current = undefined;
      }
    };
  }, []);

  // info 当前消息索引
  const currentIndex = activeMessageId ? messageIds.indexOf(activeMessageId) : -1;

  // info 上一条消息导航
  const handlePrev = useCallback(() => {
    if (currentIndex > 0) {
      onNavigate(messageIds[currentIndex - 1]);
    }
  }, [currentIndex, messageIds, onNavigate]);

  // info 下一条消息导航
  const handleNext = useCallback(() => {
    if (currentIndex < messageIds.length - 1) {
      onNavigate(messageIds[currentIndex + 1]);
    }
  }, [currentIndex, messageIds, onNavigate]);

  // info 消息数量少于 3 条时不显示导航面板
  if (messageIds.length < 3) return null;

  return (
    <>
      <S.TriggerArea
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      />
      <S.NavigationContainer
        $visible={visible}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
      >
        <S.NavButton onClick={handleClose} title="关闭">
          <CloseOutlined />
        </S.NavButton>
        <S.NavButton onClick={onScrollToTop} title="滚动到顶部">
          <VerticalAlignTopOutlined />
        </S.NavButton>
        <S.NavButton onClick={handlePrev} title="上一条消息">
          <UpOutlined />
        </S.NavButton>
        <S.NavButton onClick={handleNext} title="下一条消息">
          <DownOutlined />
        </S.NavButton>
        <S.NavButton onClick={onScrollToBottom} title="滚动到底部">
          <VerticalAlignBottomOutlined />
        </S.NavButton>
      </S.NavigationContainer>
    </>
  );
};