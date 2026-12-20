import {
  VISUALIZATION_THEME_RAINBOW,
  DEFAULT_VISUALIZATION_THEME_COLOR,
  DEFAULT_VISUALIZATION_GRADIENT_COLOR,
} from '../../../../../../../main/utils/nodeServer/types/desktopWallpaper/wallpaperAttachConfig';

// info 解析后的主题色值（hex 用于 CSS，rgb 用于 rgba 拼接）
export type ResolvedThemeColor = {
  hex: string;
  rgb: string;
};

// info 十六进制颜色转 rgb 缓存
const rgbCache = new Map<string, string>();
// info rgb 字符串转分量缓存
const parseCache = new Map<string, [number, number, number]>();

// info 将非法颜色值归一为兜底颜色
const normalizeHex = (
  input?: string,
  fallback = DEFAULT_VISUALIZATION_THEME_COLOR,
): string => {
  if (!input) return fallback;
  const value = input.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(value)) return value.toLowerCase();
  if (/^#[0-9a-fA-F]{3}$/.test(value)) {
    return `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}`.toLowerCase();
  }
  return fallback;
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

// info 解析逗号分隔 rgb 字符串为分量数组
const parseRgb = (rgb: string): [number, number, number] => {
  const cached = parseCache.get(rgb);
  if (cached) return cached;
  const parts = rgb.split(',').map((item) => Number(item.trim()));
  const result: [number, number, number] = [
    parts[0] || 0,
    parts[1] || 0,
    parts[2] || 0,
  ];
  parseCache.set(rgb, result);
  return result;
};

// info 按比例混合两个逗号分隔 rgb 颜色
export const mixRgb = (fromRgb: string, toRgb: string, t: number): string => {
  const from = parseRgb(fromRgb);
  const to = parseRgb(toRgb);
  const ratio = Math.min(1, Math.max(0, t));
  const r = Math.round(from[0] + (to[0] - from[0]) * ratio);
  const g = Math.round(from[1] + (to[1] - from[1]) * ratio);
  const b = Math.round(from[2] + (to[2] - from[2]) * ratio);
  return `${r}, ${g}, ${b}`;
};

// info 解析主题色：七彩按时间流转色相，渐变色在双色间流动混合，普通模式返回固定颜色
export const resolveThemeColor = (
  themeColor: string | undefined,
  time: number,
  hueOffset = 0,
  gradientColor?: string,
): ResolvedThemeColor => {
  if (themeColor === VISUALIZATION_THEME_RAINBOW) {
    const hue = (((time * 60 + hueOffset) % 360) + 360) % 360;
    return {
      hex: `hsl(${hue.toFixed(1)}, 88%, 68%)`,
      rgb: hslToRgbString(hue, 88, 68),
    };
  }
  const startHex = normalizeHex(themeColor);
  if (gradientColor) {
    const endHex = normalizeHex(
      gradientColor,
      DEFAULT_VISUALIZATION_GRADIENT_COLOR,
    );
    if (endHex !== startHex) {
      // info 不同 hueOffset 相位不同，形成空间渐变，同时随动画时间流动
      const wave =
        (Math.sin(time * 1.1 - (hueOffset / 360) * Math.PI * 2) + 1) / 2;
      const rgb = mixRgb(
        hexToRgbString(startHex),
        hexToRgbString(endHex),
        wave,
      );
      return { hex: `rgb(${rgb})`, rgb };
    }
  }
  return { hex: startHex, rgb: hexToRgbString(startHex) };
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
