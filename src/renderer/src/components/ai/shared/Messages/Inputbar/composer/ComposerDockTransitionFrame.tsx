// info Composer 停靠过渡框架组件
// info 基于 Cherry Studio ComposerDockTransitionFrame 设计迁移
// info 管理消息列表和 Composer 输入栏之间的停靠布局过渡动画
// info home 模式下 Composer 居中显示，docked 模式下固定在底部

import type React from 'react';
import { useLayoutEffect, useRef, useState } from 'react';

// info 停靠位置类型
export type ComposerDockPlacement = 'home' | 'docked';

// info 组件 Props
interface ComposerDockTransitionFrameProps {
  // info 停靠位置
  placement: ComposerDockPlacement;
  // info 主内容区（消息列表）
  main: React.ReactNode;
  // info Composer 输入栏
  composer: React.ReactNode;
  // info 主内容区是否可见
  mainVisible?: boolean;
  // info 是否提升 Composer 层级（如全屏侧边面板覆盖时）
  composerElevated?: boolean;
  // info 覆盖层内容
  overlay?: React.ReactNode;
}

// info 消息列表与 Composer 的间距（像素）
const COMPOSER_MESSAGE_GAP_PX = 16;

// info Composer 内联边距
interface ComposerInlineInsets {
  left: number;
  right: number;
}

const ZERO_COMPOSER_INLINE_INSETS: ComposerInlineInsets = { left: 0, right: 0 };

// info 底部覆盖边距信息
interface ChatBottomOverlayInsets {
  contentBottomPadding: number;
  scrollerBottomMargin: number;
}

// info 查找 Composer 视口内边距目标元素
function findComposerViewportInsetTarget(node: HTMLElement): HTMLElement | null {
  const activeLayer = node.querySelector<HTMLElement>('[data-composer-active-layer]');
  const targetRoot = activeLayer ?? node;

  return (
    targetRoot.querySelector<HTMLElement>('[data-composer-viewport-inset-target]') ??
    targetRoot.querySelector<HTMLElement>('[data-composer-inputbar]')
  );
}

// info Composer 停靠过渡框架组件
export default function ComposerDockTransitionFrame({
  placement,
  main,
  composer,
  mainVisible = placement === 'docked',
  composerElevated = false,
  overlay,
}: ComposerDockTransitionFrameProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const [bottomOverlayInsets, setBottomOverlayInsets] =
    useState<ChatBottomOverlayInsets | null>(null);
  const [composerInlineInsets, setComposerInlineInsets] = useState<ComposerInlineInsets>(
    ZERO_COMPOSER_INLINE_INSETS,
  );
  const isDocked = placement === 'docked';
  const hasComposer = Boolean(composer);

  // info 计算底部边距，确保消息列表不被 Composer 遮挡
  useLayoutEffect(() => {
    const node = composerRef.current;
    if (!node) return;
    let observer: ResizeObserver | null = null;
    let observedInsetTarget: HTMLElement | null = null;

    const updateInset = () => {
      if (!isDocked || !hasComposer) {
        setBottomOverlayInsets(null);
        setComposerInlineInsets((current) =>
          current.left === 0 && current.right === 0 ? current : ZERO_COMPOSER_INLINE_INSETS,
        );
        return;
      }
      const insetTarget = findComposerViewportInsetTarget(node);
      if (observer && insetTarget !== observedInsetTarget) {
        if (observedInsetTarget) observer.unobserve(observedInsetTarget);
        if (insetTarget) observer.observe(insetTarget);
        observedInsetTarget = insetTarget;
      }
      const root = rootRef.current;
      if (!insetTarget || !root) {
        setBottomOverlayInsets(null);
        setComposerInlineInsets((current) =>
          current.left === 0 && current.right === 0 ? current : ZERO_COMPOSER_INLINE_INSETS,
        );
        return;
      }
      const insetTargetRect = insetTarget.getBoundingClientRect();
      // info Composer 正在切换时可能测量为零矩形，跳过以避免消息列表高度塌陷
      if (insetTargetRect.width === 0 && insetTargetRect.height === 0) return;
      const composerRect = node.getBoundingClientRect();
      const rootRect = root.getBoundingClientRect();
      const scroller = root.querySelector<HTMLElement>('[data-message-virtual-list-scroller]');
      const scrollerRect = scroller?.getBoundingClientRect();
      const scrollerClientWidth = scroller?.clientWidth ?? 0;
      const nextBottomOverlayInsets = {
        contentBottomPadding: Math.max(
          0,
          insetTargetRect.bottom - composerRect.top + COMPOSER_MESSAGE_GAP_PX,
        ),
        scrollerBottomMargin: Math.max(0, rootRect.bottom - insetTargetRect.bottom),
      };
      const nextComposerInlineInsets = {
        left: scrollerRect ? Math.max(0, scrollerRect.left - rootRect.left) : 0,
        right: scrollerRect
          ? Math.max(0, rootRect.right - scrollerRect.left - scrollerClientWidth)
          : 0,
      };
      setBottomOverlayInsets((current) =>
        current?.contentBottomPadding === nextBottomOverlayInsets.contentBottomPadding &&
        current.scrollerBottomMargin === nextBottomOverlayInsets.scrollerBottomMargin
          ? current
          : nextBottomOverlayInsets,
      );
      setComposerInlineInsets((current) =>
        current.left === nextComposerInlineInsets.left &&
        current.right === nextComposerInlineInsets.right
          ? current
          : nextComposerInlineInsets,
      );
    };
    updateInset();

    if (typeof ResizeObserver === 'undefined') return;

    observer = new ResizeObserver(updateInset);
    if (rootRef.current) observer.observe(rootRef.current);
    observer.observe(node);
    const scroller = rootRef.current?.querySelector<HTMLElement>(
      '[data-message-virtual-list-scroller]',
    );
    if (scroller) observer.observe(scroller);
    updateInset();

    // info 监听 Composer 属性变化
    const mutationObserver =
      typeof MutationObserver === 'undefined'
        ? null
        : new MutationObserver(updateInset);
    mutationObserver?.observe(node, {
      attributes: true,
      attributeFilter: ['data-composer-active-layer', 'data-composer-active-override'],
      subtree: true,
    });

    return () => {
      mutationObserver?.disconnect();
      observer?.disconnect();
    };
  }, [hasComposer, isDocked]);

  return (
    <div
      ref={rootRef}
      style={{
        position: 'relative',
        display: 'flex',
        height: '100%',
        minHeight: 0,
        flex: 1,
        flexDirection: 'column',
        overflow: 'hidden',
      }}>
      {/* info 主内容区 */}
      <div
        style={{
          display: 'flex',
          height: '100%',
          minHeight: 0,
          flex: 1,
          flexDirection: 'column',
          overflow: 'hidden',
          opacity: mainVisible ? 1 : 0,
          pointerEvents: mainVisible ? 'auto' : 'none',
          ...(bottomOverlayInsets
            ? {
                paddingBottom: bottomOverlayInsets.contentBottomPadding,
                marginBottom: bottomOverlayInsets.scrollerBottomMargin,
              }
            : {}),
        }}>
        {main}
      </div>

      {/* info Composer 停靠层 */}
      <div
        style={{
          position: 'absolute',
          insetInline: 0,
          width: '100%',
          pointerEvents: 'none',
          zIndex: composerElevated ? 50 : 10,
          ...(isDocked
            ? {
                bottom: 0,
                paddingInlineStart: composerInlineInsets.left,
                paddingInlineEnd: composerInlineInsets.right,
              }
            : {
                top: 0,
                bottom: 0,
                display: 'flex',
                alignItems: 'center',
                paddingBottom: '12vh',
              }),
        }}>
        <div style={{ width: '100%' }}>
          <div
            ref={composerRef}
            data-composer-dock-surface=""
            style={{ width: '100%' }}>
            {composer}
          </div>
        </div>
      </div>

      {/* info 覆盖层 */}
      {overlay}
    </div>
  );
}