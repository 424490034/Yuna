/** 字体族设计 token — 统一字体定义 */
export const FontFamily = {
  /** 系统 UI 字体族 — 页面正文、标题、按钮等使用 */
  system:
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, 'Noto Sans', sans-serif, 'Apple Color Emoji', 'Segoe UI Emoji'",
  /** 等宽字体族 — 代码块、工具渲染器使用 */
  Mono: "'Cascadia Code', 'Fira Code', 'Consolas', 'Monaco', 'Courier New', monospace",
} as const;
