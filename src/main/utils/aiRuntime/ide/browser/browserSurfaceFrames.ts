// info 内嵌浏览器 Frame 动作：枚举帧树并在指定 frame 内执行点击/输入

import {
  buildBrowserClickScript,
  buildBrowserInputScript,
} from '../../../../../shared/browser/browserPageOpsScript';
import {
  executeInBrowserFrame,
  listBrowserFrames,
  type BrowserFrameLike,
} from './browserFrameTree';
import type {
  BrowserSurfaceActionInput,
  BrowserSurfaceActionResult,
  BrowserSurfaceTarget,
} from './browserSurfaceTypes';

/** 读取目标主帧（类型按 WebFrameMain 结构子集收窄） */
function mainFrameOf(target: BrowserSurfaceTarget): BrowserFrameLike {
  return target.webContents.mainFrame as unknown as BrowserFrameLike;
}

/** 判断脚本返回值是否显式失败 */
function readScriptError(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (obj.ok === false) {
    return typeof obj.error === 'string' ? obj.error : 'frame script failed';
  }
  return null;
}

/** 枚举所有 frame（id/name/url/parentId） */
export function handleFrameList(
  target: BrowserSurfaceTarget,
): BrowserSurfaceActionResult {
  const mainFrame = mainFrameOf(target);
  const frames = listBrowserFrames(mainFrame);
  return {
    ok: true,
    result: {
      mainFrameId: String(mainFrame.frameTreeNodeId),
      total: frames.length,
      frames,
    },
  };
}

/** 在指定 frame 内点击元素 */
export async function handleFrameClick(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
): Promise<BrowserSurfaceActionResult> {
  if (!input.frameId) {
    return { ok: false, error: 'frameId is required for frame-scoped click' };
  }
  if (!input.selector) {
    return {
      ok: false,
      error: 'selector is required for frame-scoped click (frame ops do not support role/text locators)',
    };
  }
  const raw = await executeInBrowserFrame(
    mainFrameOf(target),
    input.frameId,
    buildBrowserClickScript({ selector: input.selector }),
  );
  const error = readScriptError(raw);
  if (error) {
    return { ok: false, error: `frame-click-failed: ${error}` };
  }
  return { ok: true, result: { frameId: input.frameId, result: raw } };
}

/** 在指定 frame 内填写文本 */
export async function handleFrameInput(
  target: BrowserSurfaceTarget,
  input: BrowserSurfaceActionInput,
): Promise<BrowserSurfaceActionResult> {
  if (!input.frameId) {
    return { ok: false, error: 'frameId is required for frame-scoped input' };
  }
  if (!input.selector) {
    return {
      ok: false,
      error: 'selector is required for frame-scoped input (frame ops do not support role/text locators)',
    };
  }
  const raw = await executeInBrowserFrame(
    mainFrameOf(target),
    input.frameId,
    buildBrowserInputScript({
      selector: input.selector,
      text: input.text ?? '',
      pressEnter: input.pressEnter === true,
    }),
  );
  const error = readScriptError(raw);
  if (error) {
    return { ok: false, error: `frame-input-failed: ${error}` };
  }
  return { ok: true, result: { frameId: input.frameId, result: raw } };
}
