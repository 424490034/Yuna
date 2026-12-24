/**
 * 组合输入（中文输入法）期间的按键保护单测
 */

import { isImeComposingEvent, shouldIgnoreComposerKeyForIme } from '../../../../../../agent-chat/src/utils/composerImeGuard';

describe('shouldIgnoreComposerKeyForIme', () => {
  it('组合中（isComposing）忽略菜单与发送按键', () => {
    expect(
      shouldIgnoreComposerKeyForIme({ key: 'Enter', nativeEvent: { isComposing: true } }),
    ).toBe(true);
    expect(
      shouldIgnoreComposerKeyForIme({ key: 'ArrowDown', nativeEvent: { isComposing: true } }),
    ).toBe(true);
  });

  it('旧浏览器 keyCode=229 视为组合中', () => {
    expect(shouldIgnoreComposerKeyForIme({ key: 'Enter', nativeEvent: { keyCode: 229 } })).toBe(
      true,
    );
  });

  it('非组合输入正常放行', () => {
    expect(
      shouldIgnoreComposerKeyForIme({ key: 'Enter', nativeEvent: { isComposing: false } }),
    ).toBe(false);
    expect(shouldIgnoreComposerKeyForIme({ key: 'a' })).toBe(false);
  });

  it('原生键盘事件直接携带组合态同样识别', () => {
    expect(shouldIgnoreComposerKeyForIme({ key: 'Escape', isComposing: true })).toBe(true);
    expect(shouldIgnoreComposerKeyForIme({ key: 'Enter', keyCode: 229 })).toBe(true);
    expect(shouldIgnoreComposerKeyForIme({ key: 'Enter', isComposing: false, keyCode: 13 })).toBe(
      false,
    );
  });

  it('isImeComposingEvent 与旧入口判定一致', () => {
    expect(isImeComposingEvent({ key: 'Enter', nativeEvent: { isComposing: true } })).toBe(true);
    expect(isImeComposingEvent({ key: 'Enter', nativeEvent: { keyCode: 229 } })).toBe(true);
    expect(isImeComposingEvent({ key: 'Enter' })).toBe(false);
  });
});
