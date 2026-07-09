import React, { useCallback, useMemo } from 'react';
import { Input } from '../../../../../../../../../components/Form/Input';

type InlineToolbarState = {
  visible: boolean;
  left: number;
  top: number;
  fontSize: number;
  color: string;
};

type CanvasInlineToolbarProps = {
  inlineToolbar: InlineToolbarState;
  onFontSizeChange: (value: number) => void;
  onColorChange: (value: string) => void;
};

const toHexColor = (value: string) => {
  if (!value) return '#000000';
  if (value.startsWith('#')) return value;
  const match = value.replace(/\s+/g, '').match(/^rgba?\((\d+),(\d+),(\d+)/i);
  if (!match) return '#000000';
  const r = Math.max(0, Math.min(255, parseInt(match[1], 10)));
  const g = Math.max(0, Math.min(255, parseInt(match[2], 10)));
  const b = Math.max(0, Math.min(255, parseInt(match[3], 10)));
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
};

export const CanvasInlineToolbar: React.FC<CanvasInlineToolbarProps> = ({
  inlineToolbar,
  onFontSizeChange,
  onColorChange,
}) => {
  const style = useMemo(
    () => ({
      left: inlineToolbar.left,
      top: inlineToolbar.top,
    }),
    [inlineToolbar.left, inlineToolbar.top],
  );

  const fontSizeValue = useMemo(
    () => String(inlineToolbar.fontSize || 16),
    [inlineToolbar.fontSize],
  );

  const colorValue = useMemo(
    () => toHexColor(inlineToolbar.color),
    [inlineToolbar.color],
  );

  const handleFontSizeChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const value = Number(e.target.value);
      if (!Number.isFinite(value)) return;
      onFontSizeChange(value);
    },
    [onFontSizeChange],
  );

  const handleColorChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      onColorChange(e.target.value);
    },
    [onColorChange],
  );

  if (!inlineToolbar.visible) return null;

  return (
    <div className="canvas-inline-toolbar" style={style}>
      <div className="canvas-inline-item">
        <span className="canvas-inline-label">字号</span>
        <Input
          className="canvas-inline-input"
          type="number"
          min={10}
          max={200}
          value={fontSizeValue}
          onChange={handleFontSizeChange}
        />
      </div>
      <div className="canvas-inline-item">
        <span className="canvas-inline-label">颜色</span>
        <input
          className="canvas-color-input"
          type="color"
          value={colorValue}
          onChange={handleColorChange}
        />
      </div>
    </div>
  );
};
