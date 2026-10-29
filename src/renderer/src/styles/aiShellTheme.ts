// info AI 壳层配色：按主应用主题派生抽屉/侧栏外壳底色与分隔线，避免浅色面板叠暗色壳
import { Theme } from '../consts/theme';
import { Color } from './Color';

// info 壳层配色集合
export interface AiShellPalette {
  // info 外壳背景色
  background: string;
  // info 外壳与面板之间的分隔线
  border: string;
  // info 拖拽把手颜色（hover 可见）
  grip: string;
}

// info 主题到壳层配色的完整映射，不静默兜底
const PALETTE_BY_THEME: Record<Theme, AiShellPalette> = {
  [Theme.Dark]: {
    background: Color.EdgePanelBackground,
    border: Color.EdgeWhiteAlpha08,
    grip: Color.EdgeWhiteAlpha45,
  },
  [Theme.White]: {
    background: Color.BackgroundSecondary,
    border: Color.BorderColor,
    grip: Color.TextGray,
  },
};

// info 读取指定主题的壳层配色
export function resolveAiShellPalette(theme: Theme): AiShellPalette {
  return PALETTE_BY_THEME[theme];
}

// info AI 对话抽屉固定深色主题：与 IDE 编辑器右侧对话抽屉保持一致，不随主应用浅色主题变化
export const AI_DRAWER_THEME = Theme.Dark;
