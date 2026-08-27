// info ComposerCore — Composer 覆盖层容器组件
// info 管理主 Composer 和覆盖层（AskUserQuestion、PermissionRequest）之间的切换，
// info 支持焦点恢复和层叠渲染
// info 参考 ComposerCore.tsx 设计

import type React from 'react';
import { useLayoutEffect, useRef } from 'react';
import styled from 'styled-components';
import { useActiveComposerOverride } from './ComposerContext';

// info 覆盖层卡片容器（复用 ComposerSurface 输入栏的视觉风格）
const OverrideCard = styled.div`
  position: relative;
  width: 100%;
  border-radius: 20px;
  border: 0.5px solid var(--border-color, rgba(0, 0, 0, 0.08));
  box-shadow: 0 1px 3px var(--shadow-color, rgba(0, 0, 0, 0.04));
  padding: 12px 12px 8px;
  margin-bottom: 12px;
  background-color: var(--card, #fff);
`;

// info ComposerCore Props
interface ComposerCoreProps {
  // info 主 Composer 降级内容
  fallback: React.ReactNode;
  // info 可选的 CSS 类名
  className?: string;
}

// info ComposerCore 组件
export default function ComposerCore({ fallback, className: _className }: ComposerCoreProps) {
  const activeOverride = useActiveComposerOverride();
  const primaryLayerRef = useRef<HTMLDivElement>(null);
  const previousOverrideIdRef = useRef<string | null>(null);
  const primaryFocusTargetRef = useRef<HTMLElement | null>(null);
  const primaryHadFocusRef = useRef(false);
  const activeOverrideId = activeOverride?.id ?? null;

  // info 覆盖层切换时管理焦点
  useLayoutEffect(() => {
    const previousOverrideId = previousOverrideIdRef.current;

    // info 从主层切换到覆盖层：保存当前焦点元素
    if (!previousOverrideId && activeOverrideId) {
      const activeElement = document.activeElement;
      const focusedPrimaryElement =
        activeElement instanceof HTMLElement && primaryLayerRef.current?.contains(activeElement)
          ? activeElement
          : null;

      if (focusedPrimaryElement || primaryHadFocusRef.current) {
        primaryFocusTargetRef.current = focusedPrimaryElement ?? primaryFocusTargetRef.current;
        focusedPrimaryElement?.blur();
      } else {
        primaryFocusTargetRef.current = null;
      }
      primaryHadFocusRef.current = false;
    }
    // info 从覆盖层切换回主层：恢复焦点
    else if (previousOverrideId && !activeOverrideId) {
      const focusTarget = primaryFocusTargetRef.current;
      const activeElement = document.activeElement;
      const canRestoreFocus =
        !activeElement || activeElement === document.body || !activeElement.isConnected;

      if (focusTarget?.isConnected && canRestoreFocus) {
        focusTarget.focus({ preventScroll: true });
      }
      primaryFocusTargetRef.current = null;
    }

    previousOverrideIdRef.current = activeOverrideId;
  }, [activeOverrideId]);

  return (
    <div
      data-composer-core=""
      data-composer-active-override={activeOverrideId ?? undefined}
      className="relative w-full"
    >
      {/* info 主 Composer 层 */}
      <div
        ref={primaryLayerRef}
        data-composer-primary-layer=""
        data-composer-active-layer={activeOverride ? undefined : ''}
        // info 覆盖层活跃时隐藏主层
        inert={activeOverride ? true : undefined}
        aria-hidden={activeOverride ? true : undefined}
        className={
          activeOverride
            ? 'pointer-events-none invisible absolute inset-x-0 bottom-0 w-full'
            : 'relative w-full'
        }
        onFocusCapture={(event) => {
          if (activeOverride) return;
          primaryFocusTargetRef.current = event.target as HTMLElement;
          primaryHadFocusRef.current = true;
        }}
        onBlurCapture={(event) => {
          if (activeOverride) return;
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
            primaryHadFocusRef.current = false;
          }
        }}
      >
        {fallback}
      </div>

      {/* info 覆盖层 */}
      {activeOverride ? (
        <OverrideCard
          key={activeOverride.id}
          data-composer-override-layer=""
          data-composer-active-layer=""
        >
          {activeOverride.render({})}
        </OverrideCard>
      ) : null}
    </div>
  );
}
