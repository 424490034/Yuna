import {
  VISUALIZATION_THEME_RAINBOW,
  DEFAULT_VISUALIZATION_THEME_COLOR,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

// info 解析后的主题色值（hex 用于 CSS，rgb 用于 rgba 拼接）
export type ResolvedThemeColor = {
  hex: string;
  rgb: string;
};

// info 十六进制颜色转 rgb 缓存
const rgbCache = new Map<string, string>();

// info 将非法颜色值归一为默认白色
const normalizeHex = (input?: string): string => {
  if (!input) return DEFAULT_VISUALIZATION_THEME_COLOR;
  const value = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase();
  }
  return DEFAULT_VISUALIZATION_THEME_COLOR;
};

// info 十六进制颜色转逗号分隔 rgb 字符串
const hexToRgbString = (hex: string): string => {
  const cached = rgbCache.get(hex);
  if (cached) return cached;
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const rgb = `${r}, ${g}, ${b}`;
  rgbCache.set(hex, rgb);
  return rgb;
};

// info HSL 转逗号分隔 rgb 字符串
const hslToRgbString = (hue: number, saturation: number, lightness: number) => {
  const h = hue / 360;
  const s = saturation / 100;
  const l = lightness / 100;
  const hueToRgb = (p: number, q: number, t: number) => {
    let value = t;
    if (value < 0) value += 1;
    if (value > 1) value -= 1;
    if (value < 1 / 6) return p + (q - p) * 6 * value;
    if (value < 1 / 2) return q;
    if (value < 2 / 3) return p + (q - p) * (2 / 3 - value) * 6;
    return p;
  };
  if (s === 0) {
    const gray = Math.round(l * 255);
    return `${gray}, ${gray}, ${gray}`;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const r = Math.round(hueToRgb(p, q, h + 1 / 3) * 255);
  const g = Math.round(hueToRgb(p, q, h) * 255);
  const b = Math.round(hueToRgb(p, q, h - 1 / 3) * 255);
  return `${r}, ${g}, ${b}`;
};

// info 解析主题色：七彩模式按时间流转色相，普通模式返回固定颜色
export const resolveThemeColor = (
  themeColor: string | undefined,
  time: number,
  hueOffset = 0,
): ResolvedThemeColor => {
  if (themeColor === VISUALIZATION_THEME_RAINBOW) {
    const hue = (((time * 60 + hueOffset) % 360) + 360) % 360;
    return {
      hex: `hsl(${hue.toFixed(1)}, 88%, 68%)`,
      rgb: hslToRgbString(hue, 88, 68),
    };
  }
  const hex = normalizeHex(themeColor);
  return { hex, rgb: hexToRgbString(hex) };
};

// info 将主题色写入元素 CSS 变量供样式复用
export const applyThemeColorVars = (
  element: HTMLElement | null,
  color: ResolvedThemeColor,
) => {
  if (!element) return;
  if (element.style.getPropertyValue('--vis-color') !== color.hex) {
    element.style.setProperty('--vis-color', color.hex);
  }
  if (element.style.getPropertyValue('--vis-rgb') !== color.rgb) {
    element.style.setProperty('--vis-rgb', color.rgb);
  }
};
