/**
 * 会话归档快捷键判定：只响应 Ctrl/Cmd+Shift+A，并避开编辑型焦点。
 */

/** 快捷键事件的最小字段。 */
export interface SessionArchiveShortcutEvent {
  /** 物理键名。 */
  readonly key: string;
  /** Windows/Linux 主修饰键。 */
  readonly ctrlKey: boolean;
  /** macOS 主修饰键。 */
  readonly metaKey: boolean;
  /** Shift。 */
  readonly shiftKey: boolean;
  /** Alt。 */
  readonly altKey: boolean;
}

/**
 * 判断键盘事件是否为当前会话归档快捷键。
 * @param event 键盘事件
 * @returns 是否命中
 */
export function isSessionArchiveShortcut(event: SessionArchiveShortcutEvent): boolean {
  return (event.ctrlKey || event.metaKey)
    && event.shiftKey
    && !event.altKey
    && event.key.toLowerCase() === 'a';
}

/**
 * 判断焦点是否在会消费 Ctrl/Cmd+Shift+A 的编辑区域内。
 * @param target 键盘事件目标
 * @returns 编辑区域返回 true，快捷键不应覆盖其原生行为
 */
export function isEditableSessionArchiveTarget(target: EventTarget | null): boolean {
  if (typeof HTMLElement === 'undefined' || !(target instanceof HTMLElement)) {
    return false;
  }
  if (target.isContentEditable) {
    return true;
  }
  /** 最近的 contenteditable 宿主；显式关闭的不算编辑区。 */
  const editableHost = target.closest('[contenteditable]');
  if (editableHost && editableHost.getAttribute('contenteditable')?.toLowerCase() !== 'false') {
    return true;
  }
  /** 小写标签名。 */
  const tag = target.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select') {
    return true;
  }
  return target.closest('.monaco-editor') !== null;
}
