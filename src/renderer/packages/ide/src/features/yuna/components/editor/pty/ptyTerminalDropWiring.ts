/**
 * ptyTerminalDropWiring — 终端文件拖放（VS Code 1:1 移植）。
 *
 * 上游参照：browser/terminalInstance.ts：
 * - `TerminalInstanceDragAndDropController`（dragenter/dragover 显示 drop overlay，
 *   dragleave/dragend 清除；drop 解析路径）
 * - `onDropFile` → `this.focus()` → `sendPath(path, false)`（仅插入不执行）
 * - `sendPath` → `preparePathForShell` → `sendText(text, false, forceBracketedPasteMode)`
 *   → 括号粘贴包裹 → 写会话 → `scrollToBottom`
 *
 * 路径提取顺序（对齐上游 onDrop）：终端资源 → VS Code RESOURCES/FILES（本项目无）→
 * uri-list（资源管理器拖出 / OS 文件拖放均携带）→ files[0]（preload webUtils 桥）。
 */

import type { Terminal } from '@xterm/xterm';
import { preparePathForShell, resolveTerminalShellPlatform } from './ptyTerminalShellPath';

/** 拖放装配依赖 */
export type PtyTerminalDropDeps = {
  /** xterm 挂载容器（drop 落点） */
  el: HTMLElement;
  term: Terminal;
  /** 会话写入通道（随绑定会话更新；未就绪时返回 null 忽略拖放） */
  getSessionWrite(): ((data: string) => Promise<unknown>) | null;
  /** 渲染层平台标识（documentElement data-platform；路径引用按平台分流） */
  getRendererPlatform(): string;
  /** 会话 shell 名（路径引用按 shell 分流；异步获取，未知为 ''） */
  getShell(): Promise<string>;
  /** 绝对路径解析桥（preload webUtils；缺省按 File.path 兜底） */
  getPathForFile?: (file: File) => string | null;
};

/** 从 uri-list 中解析 file:// 路径（OS 文件拖放与资源管理器拖出共用） */
function resolvePathFromUriList(raw: string): string | null {
  const first = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find((line) => line.length > 0 && !line.startsWith('#'));
  if (!first || !/^file:/i.test(first)) {
    return null;
  }
  try {
    const url = new URL(first);
    // Windows 盘符：file:///C:/x → C:/x；POSIX：file:///home → /home
    let pathname = decodeURIComponent(url.pathname);
    if (/^\/[A-Za-z]:\//.test(pathname)) {
      pathname = pathname.slice(1);
    }
    return pathname || null;
  } catch {
    return null;
  }
}

/** 从落点事件解析文件绝对路径（上游 onDrop 路径提取顺序的等价实现） */
function resolveDropPath(event: DragEvent, getPathForFile: ((file: File) => string | null) | undefined): string | null {
  const dt = event.dataTransfer;
  if (!dt) {
    return null;
  }
  // 1) uri-list：资源管理器拖出与 OS 文件拖放
  const uriList = dt.getData('text/uri-list');
  if (uriList) {
    const path = resolvePathFromUriList(uriList);
    if (path) {
      return path;
    }
  }
  // 2) files[0]：preload webUtils 桥（webUtils.getPathForFile），旧环境回落 File.path
  if (dt.files.length > 0) {
    const file = dt.files[0];
    const viaBridge = getPathForFile?.(file) ?? null;
    const legacy = (file as unknown as { path?: string }).path ?? null;
    const path = viaBridge || legacy;
    if (path) {
      return path;
    }
  }
  return null;
}

/** drop overlay 半透明遮罩（上游 .terminal-drop-overlay 等价；内联样式避免样式表耦合） */
function createDropOverlay(): HTMLDivElement {
  const overlay = document.createElement('div');
  overlay.className = 'terminal-drop-overlay';
  overlay.style.position = 'absolute';
  overlay.style.inset = '0';
  overlay.style.border = '2px dashed rgba(127, 127, 127, 0.6)';
  overlay.style.background = 'rgba(127, 127, 127, 0.15)';
  overlay.style.pointerEvents = 'none';
  overlay.style.zIndex = '5';
  return overlay;
}

/**
 * 装配文件拖放：dragenter/dragover 显示遮罩并 preventDefault（阻止默认打开），
 * dragleave/dragend/drop 清除遮罩；drop 解析路径后聚焦终端并仅插入带引用的路径。
 */
export function wirePtyTerminalDrop(deps: PtyTerminalDropDeps): () => void {
  const { el, term, getSessionWrite, getRendererPlatform, getShell, getPathForFile } = deps;

  const overlay = createDropOverlay();
  let overlayVisible = false;

  const showOverlay = (): void => {
    if (!overlayVisible) {
      overlayVisible = true;
      el.appendChild(overlay);
    }
    overlay.style.opacity = '1';
  };
  const clearOverlay = (): void => {
    overlayVisible = false;
    overlay.remove();
  };

  const hasDragFiles = (event: DragEvent): boolean => {
    const dt = event.dataTransfer;
    return !!dt && (dt.types.includes('Files') || dt.types.includes('text/uri-list'));
  };

  const onDragEnter = (event: DragEvent): void => {
    if (!hasDragFiles(event)) {
      return;
    }
    event.preventDefault();
    showOverlay();
  };
  const onDragOver = (event: DragEvent): void => {
    if (!overlayVisible) {
      return;
    }
    // 阻止默认打开：dragover 必须持续 preventDefault 才允许 drop
    event.preventDefault();
    showOverlay();
  };
  const onDragLeave = (): void => {
    clearOverlay();
  };
  const onDragEnd = (): void => {
    clearOverlay();
  };
  const onDrop = (event: DragEvent): void => {
    clearOverlay();
    event.preventDefault();
    const path = resolveDropPath(event, getPathForFile);
    if (!path) {
      return;
    }
    void dropFile(path);
  };

  /** 上游 onDropFile → focus() → sendPath(path, false)：仅插入不执行 */
  const dropFile = async (path: string): Promise<void> => {
    term.focus();
    const platform = resolveTerminalShellPlatform(getRendererPlatform());
    const shell = await getShell();
    const prepared = preparePathForShell(path, { platform, shell });
    const write = getSessionWrite();
    if (!write) {
      return;
    }
    // 上游 sendText(text, shouldExecute=false, forceBracketedPasteMode=true)
    let text = prepared;
    if (term.modes.bracketedPasteMode) {
      text = `\x1b[200~${text}\x1b[201~`;
    }
    text = text.replace(/\r?\n/g, '\r');
    await write(text);
    term.scrollToBottom();
  };

  el.addEventListener('dragenter', onDragEnter);
  el.addEventListener('dragover', onDragOver);
  el.addEventListener('dragleave', onDragLeave);
  el.addEventListener('dragend', onDragEnd);
  el.addEventListener('drop', onDrop);

  return () => {
    el.removeEventListener('dragenter', onDragEnter);
    el.removeEventListener('dragover', onDragOver);
    el.removeEventListener('dragleave', onDragLeave);
    el.removeEventListener('dragend', onDragEnd);
    el.removeEventListener('drop', onDrop);
    clearOverlay();
  };
}
