// info 本地电脑工具统一入口的类型：工具请求、内容结果与运行环境
// info 结果形状使用 content/details，截图与错误均可直接转为模型可见内容

import type { DesktopBackend } from './backend';
import type { DesktopClipboard } from './clipboard';
import type { DesktopInputController } from './input';
import type { DesktopAxNode, DesktopDisplay, DesktopWindow } from './types';

/** 方法链单步 */
export interface ComputerCallStep {
  /** 方法名 */
  method: string;
  /** 位置参数 */
  args: unknown[];
}

/** 工具请求 */
export interface ComputerToolRequest {
  /** 动作 */
  action: 'capabilities' | 'call' | 'run' | 'close';
  /** 方法链（action=call） */
  chain?: ComputerCallStep[];
  /** 脚本源码（action=run） */
  code?: string;
  /** 函数体（action=run） */
  fn?: string;
  /** 脚本参数 */
  args?: unknown[];
  /** 只读标记 */
  read_only?: boolean;
  /** 超时（秒） */
  timeout?: number;
}

/** 文本内容块 */
export interface ComputerTextBlock {
  type: 'text';
  text: string;
}

/** 图片内容块 */
export interface ComputerImageBlock {
  type: 'image';
  data: string;
  mimeType: string;
}

/** 工具结果 */
export interface ComputerToolResult {
  content: Array<ComputerTextBlock | ComputerImageBlock>;
  details?: unknown;
  isError?: boolean;
}

/** 本地运行环境 */
export interface LocalComputerRuntime {
  /** 桌面后端 */
  backend: DesktopBackend;
  /** 输入控制器 */
  controller: DesktopInputController;
  /** 剪贴板 */
  clipboard: DesktopClipboard;
  /** 只读会话 */
  readOnly: boolean;
  /** 是否存在可交互 UI */
  interactiveUi: boolean;
}

/** 窗口句柄 */
export interface WindowHandle {
  kind: 'window';
  window: DesktopWindow;
}

/** 显示器句柄 */
export interface DisplayHandle {
  kind: 'display';
  display: DesktopDisplay;
}

/** 元素句柄 */
export interface ElementHandle {
  kind: 'element';
  node: DesktopAxNode;
}

/** 句柄联合 */
export type ComputerHandle = WindowHandle | DisplayHandle | ElementHandle;

/** 根方法结果 */
export interface RootMethodOutcome {
  /** 句柄（window/display/ref） */
  handle?: ComputerHandle;
  /** 直接结果 */
  result?: ComputerToolResult;
}
