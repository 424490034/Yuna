import React, { memo, useMemo } from 'react';
import { Modal } from '../../../../../../../../../components/Modal';
import { ShortcutInput } from '../../../../../../../../../components/Form/ShortcutInput';
import { ShortcutTool } from '../consts/types';

type ShortcutText = Record<ShortcutTool, string>;

type CanvasShortcutModalProps = {
  open: boolean;
  shortcutText: ShortcutText;
  capturingTool: ShortcutTool | null;
  onClose: () => void;
  onBeginCapture: (tool: ShortcutTool) => void;
  onClear: (tool: ShortcutTool) => void;
  onReset: () => void;
  onSave: () => void;
};

/** 快捷键行项子组件，使用 memo 包裹避免 map 内箭头函数导致不必要的重渲染 */
type ShortcutRowProps = {
  tool: ShortcutTool;
  label: string;
  shortcutValue: string;
  isCapturing: boolean;
  onBeginCapture: (tool: ShortcutTool) => void;
  onClear: (tool: ShortcutTool) => void;
};

const ShortcutRow = memo(
  ({
    tool,
    label,
    shortcutValue,
    isCapturing,
    onBeginCapture,
    onClear,
  }: ShortcutRowProps) => (
    <>
      <div className="canvas-shortcut-label">{label}</div>
      <ShortcutInput className="canvas-shortcut-input" value={shortcutValue} />
      <button
        className="canvas-btn canvas-btn-icon"
        onClick={() => onBeginCapture(tool)}
      >
        {isCapturing ? '捕获中' : '捕获'}
      </button>
      <button
        className="canvas-btn canvas-btn-icon"
        onClick={() => onClear(tool)}
      >
        清除
      </button>
    </>
  ),
);

ShortcutRow.displayName = 'ShortcutRow';

export const CanvasShortcutModal: React.FC<CanvasShortcutModalProps> = ({
  open,
  shortcutText,
  capturingTool,
  onClose,
  onBeginCapture,
  onClear,
  onReset,
  onSave,
}) => {
  /** 工具列表配置，静态数据无需依赖 */
  const toolList = useMemo(
    () => [
      { tool: 'brush' as ShortcutTool, label: '画笔' },
      { tool: 'arrow' as ShortcutTool, label: '箭头' },
      { tool: 'ellipse' as ShortcutTool, label: '椭圆' },
      { tool: 'rect' as ShortcutTool, label: '画框' },
      { tool: 'text' as ShortcutTool, label: '文字' },
    ],
    [],
  );

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      title="快捷键说明与设置"
      className="canvas-shortcut-modal"
      destroyOnHidden
    >
      <div style={{ width: '100%' }}>
        <div className="canvas-shortcut-tip">
          当前工具快捷键：画笔、箭头、椭圆、画框、文字。可点击&ldquo;捕获&rdquo;记录新组合并保存到本地。
        </div>
        <div className="canvas-shortcut-list">
          {toolList.map((item) => (
            <ShortcutRow
              key={item.tool}
              tool={item.tool}
              label={item.label}
              shortcutValue={shortcutText[item.tool]}
              isCapturing={capturingTool === item.tool}
              onBeginCapture={onBeginCapture}
              onClear={onClear}
            />
          ))}
        </div>
        <div className="canvas-shortcut-actions">
          <button className="canvas-btn canvas-btn-danger" onClick={onReset}>
            恢复默认
          </button>
          <button className="canvas-btn canvas-btn-primary" onClick={onSave}>
            保存到本地
          </button>
        </div>
        <div className="canvas-shortcut-tip">
          默认快捷键为 Ctrl+Alt+1/2/3/4/5（避开 Ctrl+W/T/R
          等浏览器保留）。如需自定义，推荐使用 Alt 或 Shift 组合或功能键。
        </div>
      </div>
    </Modal>
  );
};
