import React, { useMemo } from 'react';

type CanvasStatusBarProps = {
  /** 状态栏显示的提示文本 */
  statusText: string;
  /** 图片数量显示文本 */
  countText: string;
  /** 缩放比例显示文本 */
  zoomText: string;
  /** UI 是否可见 */
  uiVisible: boolean;
  /** 重置缩放回调 */
  onResetZoom: () => void;
  /** 打开快捷键帮助回调 */
  onShortcutHelp: () => void;
};

export const CanvasStatusBar: React.FC<CanvasStatusBarProps> = ({
  statusText,
  countText,
  zoomText,
  uiVisible,
  onResetZoom,
  onShortcutHelp,
}) => {
  const statusClassName = useMemo(
    () => `canvas-statusbar${uiVisible ? '' : ' hidden'}`,
    [uiVisible],
  );

  return (
    <div className={statusClassName}>
      <div>{statusText}</div>
      <div className="canvas-status-right">
        <div>{zoomText}</div>
        <button className="canvas-btn canvas-btn-primary" onClick={onResetZoom}>
          100%
        </button>

        <div className="canvas-count-help">
          <div>{countText}</div>
          <button
            className="canvas-btn canvas-btn-icon"
            title="快捷键与设置"
            onClick={onShortcutHelp}
          >
            ⌨️
          </button>
        </div>
      </div>
    </div>
  );
};
