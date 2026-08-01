// info Webview 共享类型定义
// info 与 cherry-studio 的 src/shared/types/webview.ts 对齐

// info Webview 键盘事件
export type WebviewKeyEvent = {
  // info Webview 的 webContents ID
  webviewId: number;
  // info 按键名称
  key: string;
  // info Ctrl 键是否按下
  control: boolean;
  // info Meta/Cmd 键是否按下
  meta: boolean;
  // info Shift 键是否按下
  shift: boolean;
  // info Alt 键是否按下
  alt: boolean;
};