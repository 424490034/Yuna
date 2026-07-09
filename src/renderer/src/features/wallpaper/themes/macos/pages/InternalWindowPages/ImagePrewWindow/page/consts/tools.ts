import { ToolType } from './types';

export const TOOL_LABELS: Record<ToolType, string> = {
  move: '拖动',
  doodle: '涂鸦',
  circle: '椭圆',
  rect: '画框',
  text: '文字',
  arrow: '箭头',
};

export const TOOL_ALIASES: Record<string, ToolType> = {
  brush: 'doodle',
  ellipse: 'circle',
};
