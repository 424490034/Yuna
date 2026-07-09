export type ToolType = 'move' | 'doodle' | 'circle' | 'rect' | 'text' | 'arrow';

export type ShortcutTool = 'brush' | 'arrow' | 'ellipse' | 'rect' | 'text';

export type ShortcutConfig = {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
};

export type ShortcutMap = Record<ShortcutTool, ShortcutConfig>;

export type Point = {
  x: number;
  y: number;
};

export type Size = {
  width: number;
  height: number;
};

export type Rect = Point & Size;

export type BoardExportMode = 'largest' | 'content' | 'board' | 'selected';

export type ItemRect = {
  left: number;
  top: number;
  width: number;
  height: number;
};
