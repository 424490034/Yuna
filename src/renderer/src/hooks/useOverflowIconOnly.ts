// info 溢出图标模式 Hook
// info 检测容器内容是否超出可视宽度，超出时切换到仅图标模式（iconOnly）
// info 带 24px 释放缓冲，避免在临界宽度来回抖动

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

// info 释放缓冲宽度：超过激活宽度 + 缓冲后才恢复非图标模式
const OVERFLOW_RELEASE_WIDTH_BUFFER = 24;

// info 溢出检测返回值
export interface OverflowIconOnlyResult {
  // info 是否处于仅图标模式
  iconOnly: boolean;
  // info 容器引用（绑定到待检测的工具栏 DOM 节点）
  containerRef: (node: HTMLDivElement | null) => void;
}

/**
 * useOverflowIconOnly — 容器溢出时自动切换为仅图标模式。
 *
 * 原理：
 * - 容器 clientWidth < scrollWidth 说明内容溢出，切换到 iconOnly
 * - 记录激活时的容器宽度，恢复时需超过 激活宽度+缓冲 才退出 iconOnly（防抖动）
 * - 通过 ResizeObserver + MutationObserver 监听容器尺寸与子节点变化
 */
export function useOverflowIconOnly(): OverflowIconOnlyResult {
  // info 容器 DOM 节点
  const [container, setContainer] = useState<HTMLDivElement | null>(null);
  // info 溢出激活时的容器宽度（null 表示未激活过）
  const overflowActivationWidthRef = useRef<number | null>(null);
  // info 当前 iconOnly 状态（ref 版，供 update 闭包读取最新值）
  const iconOnlyRef = useRef(false);
  // info 跳过下一次恢复判断（激活溢出后的首次恢复只扩大激活宽度）
  const skipNextCompactReleaseRef = useRef(false);
  // info 对外暴露的 iconOnly 状态
  const [iconOnly, setIconOnly] = useState(false);

  // info 容器引用回调（供 useLayoutEffect/ResizeObserver 依赖稳定）
  const containerRef = useCallback((node: HTMLDivElement | null) => setContainer(node), []);

  // info 更新溢出状态
  // info measuredWidth 由 ResizeObserver 传入，可避免强制同步布局
  const update = useCallback(
    (measuredWidth?: number) => {
      if (!container) return;

      const clientWidth =
        container.clientWidth || measuredWidth || container.getBoundingClientRect().width;
      if (clientWidth <= 0) return;

      const scrollWidth = container.scrollWidth || clientWidth;

      const currentIconOnly = iconOnlyRef.current;
      const hasOverflow = scrollWidth > clientWidth + 1;

      // info 首次溢出时记录激活宽度，并跳过下一次恢复判断
      if (!currentIconOnly && hasOverflow) {
        overflowActivationWidthRef.current = clientWidth;
        skipNextCompactReleaseRef.current = true;
      }

      // info 溢出的首次恢复：扩大激活宽度，避免临界抖动
      if (currentIconOnly && !hasOverflow && skipNextCompactReleaseRef.current) {
        overflowActivationWidthRef.current = Math.max(
          overflowActivationWidthRef.current ?? clientWidth,
          clientWidth,
        );
        skipNextCompactReleaseRef.current = false;
      }

      // info 已处于 iconOnly 且宽度未超过 激活宽度+缓冲 时保持紧凑模式
      const overflowActivationWidth = overflowActivationWidthRef.current;
      const shouldKeepOverflowCompact =
        currentIconOnly &&
        overflowActivationWidth != null &&
        clientWidth <= overflowActivationWidth + OVERFLOW_RELEASE_WIDTH_BUFFER;
      const nextIconOnly = hasOverflow || shouldKeepOverflowCompact;

      // info 退出紧凑模式时清除激活宽度
      if (!nextIconOnly) {
        overflowActivationWidthRef.current = null;
        skipNextCompactReleaseRef.current = false;
      }

      if (currentIconOnly === nextIconOnly) return;

      iconOnlyRef.current = nextIconOnly;
      setIconOnly(nextIconOnly);
    },
    [container],
  );

  // info 每次渲染后测量一次（useLayoutEffect 避免闪烁）
  useLayoutEffect(() => {
    update();
  });

  useEffect(() => {
    if (!container || typeof ResizeObserver === 'undefined') return;

    update();

    const observer = new ResizeObserver((entries) => {
      const containerEntry = entries.find((entry) => entry.target === container);
      update(containerEntry?.contentRect.width);
    });

    // info 同时监听子节点尺寸变化（按钮显隐会改变 scrollWidth）
    const observedChildren = new Set<Element>();
    const observeChildren = () => {
      const nextChildren = new Set(Array.from(container.children));
      for (const child of observedChildren) {
        if (!nextChildren.has(child)) {
          observer.unobserve(child);
          observedChildren.delete(child);
        }
      }
      for (const child of nextChildren) {
        if (!observedChildren.has(child)) {
          observer.observe(child);
          observedChildren.add(child);
        }
      }
    };

    observer.observe(container);
    observeChildren();

    // info 监听子节点增删（动态按钮场景）
    const mutationObserver =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(() => {
            observeChildren();
            update();
          });
    mutationObserver?.observe(container, { childList: true });

    return () => {
      mutationObserver?.disconnect();
      observer.disconnect();
    };
  }, [container, update]);

  return { iconOnly, containerRef };
}
