import React from 'react';

type CanvasUIToggleProps = {
  /** UI 是否可见 */
  uiVisible: boolean;
  /** 切换 UI 可见性回调 */
  onToggle: () => void;
};

/** UI 切换按钮组件，直接使用 onToggle 避免不必要的 useCallback 包装 */
export const CanvasUIToggle: React.FC<CanvasUIToggleProps> = ({
  uiVisible,
  onToggle,
}) => {
  return (
    <button
      className="canvas-btn canvas-btn-icon canvas-ui-toggle"
      title={uiVisible ? '隐藏工具栏与状态栏' : '显示工具栏与状态栏'}
      aria-pressed={uiVisible}
      onClick={onToggle}
    >
      {uiVisible ? '👁️' : '🙈'}
    </button>
  );
};
