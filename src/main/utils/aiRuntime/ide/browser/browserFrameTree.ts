// info 内嵌浏览器 Frame 枚举与 frame 级脚本执行
// info 只依赖 WebFrameMain 的结构子集，便于测试中用普通对象构造帧树

import { webContents as electronWebContents } from 'electron';

/** 帧树节点结构子集（由 Electron WebFrameMain 提供） */
export interface BrowserFrameLike {
  /** 帧树节点 id */
  frameTreeNodeId: number;
  /** 帧名称 */
  name: string;
  /** 当前 URL */
  url: string;
  /** 父帧（主帧为 null） */
  parent: BrowserFrameLike | null;
  /** 子树内的全部帧（含自身） */
  framesInSubtree: readonly BrowserFrameLike[];
  /** 在帧内执行脚本 */
  executeJavaScript(code: string, userGesture?: boolean): Promise<unknown>;
}

/** 面向模型返回的 frame 信息 */
export interface BrowserFrameInfo {
  /** 帧 id（frameTreeNodeId 字符串） */
  id: string;
  /** 帧名称 */
  name: string;
  /** 帧 URL */
  url: string;
  /** 父帧 id（主帧为 null） */
  parentId: string | null;
}

/** 判断帧 URL 是否为空白页（尚未提交导航或停留 about:blank） */
export function isBlankBrowserFrameUrl(url: string | undefined | null): boolean {
  const trimmed = String(url ?? '').trim();
  return trimmed === '' || trimmed === 'about:blank' || trimmed.startsWith('about:blank#');
}

/** 单帧映射 */
export function mapBrowserFrame(frame: BrowserFrameLike): BrowserFrameInfo {
  return {
    id: String(frame.frameTreeNodeId),
    name: String(frame.name ?? ''),
    url: String(frame.url ?? ''),
    parentId: frame.parent ? String(frame.parent.frameTreeNodeId) : null,
  };
}

/** 枚举帧树（按 frameTreeNodeId 去重，避免子树重叠重复输出） */
export function listBrowserFrames(mainFrame: BrowserFrameLike): BrowserFrameInfo[] {
  const source = mainFrame.framesInSubtree.length
    ? mainFrame.framesInSubtree
    : [mainFrame];
  const seen = new Set<string>();
  const frames: BrowserFrameInfo[] = [];
  for (const frame of source) {
    const info = mapBrowserFrame(frame);
    if (seen.has(info.id)) {
      continue;
    }
    seen.add(info.id);
    frames.push(info);
  }
  return frames;
}

/** 按 id 查找帧（找不到返回 null，调用方须显式报错而非回退主帧） */
export function findBrowserFrame(
  mainFrame: BrowserFrameLike,
  frameId: string,
): BrowserFrameLike | null {
  const id = String(frameId ?? '').trim();
  if (!id) {
    return null;
  }
  const source = mainFrame.framesInSubtree.length
    ? mainFrame.framesInSubtree
    : [mainFrame];
  return source.find((frame) => String(frame.frameTreeNodeId) === id) ?? null;
}

/** 按 webContents id 取主帧（用于 Playwright 工具复用 frame 能力） */
export function resolveBrowserMainFrame(
  webContentsId: number,
): BrowserFrameLike | null {
  const contents = electronWebContents.fromId(webContentsId);
  if (!contents || contents.isDestroyed()) {
    return null;
  }
  return contents.mainFrame as unknown as BrowserFrameLike;
}

/** 在指定 frame 内执行脚本（不存在时抛出明确错误） */
export async function executeInBrowserFrame(
  mainFrame: BrowserFrameLike,
  frameId: string,
  script: string,
): Promise<unknown> {
  const frame = findBrowserFrame(mainFrame, frameId);
  if (!frame) {
    if (isBlankBrowserFrameUrl(mainFrame.url)) {
      // info 空白帧树说明页面尚未提交导航（或标签已陈旧）：先恢复页面再重新枚举，避免使用旧 frame id
      throw new Error(
        `frame-tree-stale-blank: frame ${String(frameId)} is not in the current frame tree at about:blank. ` +
          'The page has not committed a navigation, or the tab is stale. ' +
          'Call reload or navigate (goto), then frameList, and use one of the returned ids.',
      );
    }
    throw new Error(
      `frame-not-found: no frame with id ${String(frameId)}. Call frameList and use one of the returned ids.`,
    );
  }
  return frame.executeJavaScript(script, true);
}
