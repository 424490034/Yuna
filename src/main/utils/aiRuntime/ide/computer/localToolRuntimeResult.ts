// info 本地电脑工具结果拼装：文本/JSON/错误与截图内容块
// info 截图同时返回元数据与图片，路径读取失败只降级提示，不伪造成功

import { promises as fs } from 'node:fs';

import { DesktopError } from './errors';
import type {
  ComputerImageBlock,
  ComputerTextBlock,
  ComputerToolResult,
} from './localToolRuntimeTypes';
import type { DesktopCapture } from './types';

/** 文本结果 */
export function textResult(text: string, details?: unknown): ComputerToolResult {
  return {
    content: [{ type: 'text', text }],
    ...(details !== undefined ? { details } : {}),
  };
}

/** JSON 结果 */
export function jsonResult(value: unknown, details?: unknown): ComputerToolResult {
  return textResult(JSON.stringify(value, null, 2), details ?? value);
}

/** 错误结果 */
export function errorResult(message: string, hint?: string): ComputerToolResult {
  return {
    content: [{ type: 'text', text: hint ? `${message}（${hint}）` : message }],
    details: { error: message, ...(hint ? { hint } : {}) },
    isError: true,
  };
}

/** 把异常转为模型可见错误，不泄露输入原文 */
export function toErrorResult(error: unknown): ComputerToolResult {
  if (error instanceof DesktopError) {
    return errorResult(error.message, error.hint);
  }
  const message = error instanceof Error ? error.message : String(error);
  return errorResult(message);
}

/** 截图结果：同时返回文本元数据与图片内容 */
export async function captureResult(
  capture: DesktopCapture,
  target: string,
): Promise<ComputerToolResult> {
  const summary = {
    path: capture.path,
    width: capture.width,
    height: capture.height,
    coordinateWidth: capture.coordinateWidth,
    coordinateHeight: capture.coordinateHeight,
    region: capture.region,
    target,
    screenLocked:
      capture.screenState.screenLocked === true || capture.screenState.secureDesktop === true,
  };
  const blocks: Array<ComputerTextBlock | ComputerImageBlock> = [
    {
      type: 'text',
      text: `screenshot ${target} ${capture.width}x${capture.height} at ${capture.path}`,
    },
  ];
  try {
    const data = await fs.readFile(capture.path);
    blocks.push({ type: 'image', data: data.toString('base64'), mimeType: 'image/png' });
  } catch {
    blocks[0] = {
      type: 'text',
      text: `screenshot ${target} ${capture.width}x${capture.height} at ${capture.path}（图片读取失败，仅返回元数据）`,
    };
  }
  return {
    content: blocks,
    details: { screenshots: [summary], capture, ...(capture.notice ? { notice: capture.notice } : {}) },
  };
}
