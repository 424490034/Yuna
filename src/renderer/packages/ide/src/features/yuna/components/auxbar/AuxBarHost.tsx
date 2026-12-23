/**
 * AuxBarHost — 辅助侧栏通用宿主（容器 tab 列表 + 活动容器渲染 + 右缘把手 + 宽度拖拽）。
 *
 * 官方语义（auxiliaryBarPart.ts）：顶部 tab（图标+标题）、宽度拖拽、显隐 toggle；
 * Agent 等内置容器经注册表迁入（Agent 原文件不改，包装接入）。
 */

import { memo, useCallback, useRef } from 'react';
import { useAuxBarContainers } from '../../../../../../agent-chat/src/hooks/useAuxBarContainers';
import type { TFunction } from '../../../../../../agent-chat/src/i18n';

/** AuxBarHost 入参 */
export interface AuxBarHostProps {
  /** 国际化文案 */
  t: TFunction;
  /** 拖宽开始（捕获 mousemove；宿主按 viewport 宽度换算） */
  onBeginResize?: (startWidth: number, startX: number) => void;
}

/** 辅助侧栏宿主（tab 列表 + 容器内容 + 把手） */
export const AuxBarHost = memo(function AuxBarHost({ t }: AuxBarHostProps) {
  // 容器状态（活动/宽度/显隐持久化）
  const { containers, activeContainerId, setActiveContainerId, width, setWidth, visible, toggleVisible } =
    useAuxBarContainers();
  // 拖宽起点引用（startX + startWidth）
  const dragStartRef = useRef<{ x: number; width: number } | null>(null);

  /** 拖宽 move（右缘把手：鼠标左移即加宽） */
  const handleMouseMove = useCallback(
    (event: MouseEvent) => {
      const start = dragStartRef.current;
      if (!start) {
        return;
      }
      setWidth(start.width + (start.x - event.clientX));
    },
    [setWidth],
  );

  /** 拖宽结束（移除全局监听） */
  const handleMouseUp = useCallback(() => {
    dragStartRef.current = null;
    window.removeEventListener('mousemove', handleMouseMove);
    window.removeEventListener('mouseup', handleMouseUp);
  }, [handleMouseMove]);

  /** 开始拖宽 */
  const beginResize = useCallback(
    (event: React.MouseEvent) => {
      event.preventDefault();
      dragStartRef.current = { x: event.clientX, width };
      window.addEventListener('mousemove', handleMouseMove);
      window.addEventListener('mouseup', handleMouseUp);
    },
    [width, handleMouseMove, handleMouseUp],
  );

  // 不可见时不渲染（宽度 grid 列由外层布局承载时保持占位语义）
  if (!visible) {
    return null;
  }

  // 活动容器
  const activeContainer = containers.find((c) => c.id === activeContainerId) ?? containers[0];
  const ActiveView = activeContainer?.render;

  return (
    <aside className="ref-auxbar" style={{ width: `${width}px` }} aria-label={t('app.auxBarAria')}>
      {/* 顶部容器 tab 列表（图标 + 标题，官方 auxbar title 区语义） */}
      <div className="ref-auxbar-tabs" role="tablist" aria-label={t('app.auxBarTabsAria')}>
        {containers.map((container) => {
          const isActive = container.id === activeContainer?.id;
          return (
            <button
              key={container.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`ref-auxbar-tab ${isActive ? 'is-active' : ''}`}
              title={container.title}
              onClick={() => setActiveContainerId(container.id)}
            >
              <span className="ref-auxbar-tab-icon" aria-hidden>
                {container.icon}
              </span>              <span className="ref-auxbar-tab-title">{container.title}</span>
            </button>
          );
        })}
        {/* 显隐把手（隐藏 auxbar） */}
        <button
          type="button"
          className="ref-auxbar-close"
          title={t('app.auxBarHide')}
          aria-label={t('app.auxBarHide')}
          onClick={toggleVisible}
        >
          ×
        </button>
      </div>
      {/* 活动容器内容 */}
      <div className="ref-auxbar-content">
        {ActiveView ? <ActiveView active /> : null}
      </div>
      {/* 左缘宽度拖拽把手 */}
      <div
        className="ref-auxbar-resize-handle"
        role="separator"
        aria-orientation="vertical"
        aria-label={t('app.auxBarResizeAria')}
        onMouseDown={beginResize}
        onDoubleClick={() => setWidth(280)}
      />
    </aside>
  );
});
