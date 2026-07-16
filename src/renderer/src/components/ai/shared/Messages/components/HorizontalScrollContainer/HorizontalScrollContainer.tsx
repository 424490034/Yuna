// info HorizontalScrollContainer — 横向滚动容器
// info 支持 overflow-x: auto + 隐藏滚动条 + canScroll 检测 + 滚动按钮
import React, { useCallback, useEffect, useRef, useState } from 'react';
import styled from 'styled-components';
import { RightOutlined } from '@ant-design/icons';
import { Spacing } from '../../../../../../styles/Spacing';
/** HorizontalScrollContainer Props */
export interface HorizontalScrollContainerProps {
  children: React.ReactNode;
}

/** 横向滚动容器 */
const ScrollContainer = styled.div`
  display: flex;
  gap: ${Spacing.XS};
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;
  flex: 1;
  min-width: 0;

  &::-webkit-scrollbar {
    display: none;
  }
`;

/** 滚动按钮 — 右侧圆形按钮，hover 时显示 */
const ScrollButton = styled.button`
  position: absolute;
  right: 0;
  top: 50%;
  transform: translateY(-50%);
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  border: 1px solid hsl(var(--border));
  background: hsl(var(--card));
  color: hsl(var(--muted-foreground));
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.2s;
  box-shadow: 0 2px 6px rgba(0, 0, 0, 0.08);
  padding: 0;
  font-size: 12px;

  &:hover {
    background: hsl(var(--muted));
    color: hsl(var(--foreground));
  }
`;

/** 外部容器 — 用于 hover 显隐滚动按钮 */
const Container = styled.div`
  display: flex;
  align-items: center;
  min-width: 0;
  flex: 1;
  position: relative;

  &:hover ${ScrollButton} {
    opacity: 1;
  }
`;

/** HorizontalScrollContainer 组件 */
export const HorizontalScrollContainer: React.FC<
  HorizontalScrollContainerProps
> = ({ children }) => {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [canScroll, setCanScroll] = useState(false);
  const [isScrolledToEnd, setIsScrolledToEnd] = useState(true);

  /** 检查容器是否可滚动以及是否已滚动到最右侧 */
  const checkScrollability = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const canScrollValue = el.scrollWidth > el.clientWidth;
    setCanScroll(canScrollValue);
    if (canScrollValue) {
      const isAtEnd =
        Math.abs(el.scrollLeft + el.clientWidth - el.scrollWidth) <= 1;
      setIsScrolledToEnd(isAtEnd);
    } else {
      setIsScrolledToEnd(true);
    }
  }, []);

  /** 监听容器尺寸变化和滚动事件 */
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;

    checkScrollability();

    const handleScroll = () => {
      checkScrollability();
    };

    // info 延迟到 rAF + setTimeout 执行，避免同步布局写入触发 ResizeObserver loop
    let rafId = 0;
    let timeoutId = 0;
    const handleResize = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        if (timeoutId) clearTimeout(timeoutId);
        timeoutId = window.setTimeout(() => {
          timeoutId = 0;
          checkScrollability();
        }, 0);
      });
    };

    const resizeObserver = new ResizeObserver(handleResize);
    resizeObserver.observe(el);

    el.addEventListener('scroll', handleScroll);
    window.addEventListener('resize', handleResize);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      if (timeoutId) clearTimeout(timeoutId);
      resizeObserver.disconnect();
      el.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleResize);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 点击滚动按钮向右滚动 200px */
  const handleScrollRight = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
    scrollRef.current?.scrollBy({ left: 200, behavior: 'smooth' });
  }, []);

  return (
    <Container>
      <ScrollContainer ref={scrollRef}>{children}</ScrollContainer>
      {canScroll && !isScrolledToEnd && (
        <ScrollButton onClick={handleScrollRight}>
          <RightOutlined style={{ fontSize: 12 }} />
        </ScrollButton>
      )}
    </Container>
  );
};
