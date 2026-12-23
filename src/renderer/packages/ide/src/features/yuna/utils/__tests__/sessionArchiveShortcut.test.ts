/** 会话归档快捷键：主修饰键 + Shift + A，编辑区不抢占。 */
import {
  isEditableSessionArchiveTarget,
  isSessionArchiveShortcut,
  type SessionArchiveShortcutEvent,
} from '../sessionArchiveShortcut';

/** 构造键盘事件字段。 */
function key(overrides: Partial<SessionArchiveShortcutEvent> = {}): SessionArchiveShortcutEvent {
  return { key: 'a', ctrlKey: true, metaKey: false, shiftKey: true, altKey: false, ...overrides };
}

describe('sessionArchiveShortcut', () => {
  it('识别 Ctrl/Cmd+Shift+A，拒绝缺修饰键或带 Alt 的组合', () => {
    expect(isSessionArchiveShortcut(key())).toBe(true);
    expect(isSessionArchiveShortcut(key({ ctrlKey: false, metaKey: true }))).toBe(true);
    expect(isSessionArchiveShortcut(key({ key: 'A' }))).toBe(true);
    expect(isSessionArchiveShortcut(key({ shiftKey: false }))).toBe(false);
    expect(isSessionArchiveShortcut(key({ altKey: true }))).toBe(false);
    expect(isSessionArchiveShortcut(key({ key: 'b' }))).toBe(false);
  });

  it('输入框、文本域、可编辑元素与 Monaco 编辑器内不覆盖原生快捷键', () => {
    /** 输入框 */
    const input = document.createElement('input');
    /** 普通按钮 */
    const button = document.createElement('button');
    /** 可编辑元素 */
    const editable = document.createElement('div');
    editable.setAttribute('contenteditable', 'true');
    /** Monaco 编辑器容器 */
    const monaco = document.createElement('div');
    monaco.className = 'monaco-editor';
    /** Monaco 内元素 */
    const monacoChild = document.createElement('span');
    monaco.appendChild(monacoChild);

    expect(isEditableSessionArchiveTarget(input)).toBe(true);
    expect(isEditableSessionArchiveTarget(editable)).toBe(true);
    expect(isEditableSessionArchiveTarget(monacoChild)).toBe(true);
    expect(isEditableSessionArchiveTarget(button)).toBe(false);
    expect(isEditableSessionArchiveTarget(null)).toBe(false);
  });
});
