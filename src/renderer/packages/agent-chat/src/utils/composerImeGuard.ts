/**
 * 组合输入（中文输入法）按键保护
 *
 * 输入法组合期间的 Enter/方向键用于确认候选词或移动候选，不应被
 * 斜杠菜单选中、发送消息或历史浏览接管；旧 WebKit 仅上报 keyCode 229。
 */

/** 最小按键形状（React 合成事件、原生事件均可直接传入） */
export interface ComposerImeKeyLike {
  /** 按键名 */
  key?: string;
  /** 原生事件标记（React 合成事件自身不带组合态） */
  isComposing?: boolean;
  /** 原生事件兼容字段：229 表示组合输入 */
  keyCode?: number;
  /** React 合成事件的原生事件载体 */
  nativeEvent?: {
    /** 是否处于组合输入 */
    isComposing?: boolean;
    /** 兼容字段：229 表示组合输入 */
    keyCode?: number;
  };
}

/**
 * 判定事件是否处于输入法组合态（兼容 React 合成事件与原生键盘事件）。
 * @param event 按键事件（或其最小形状）
 * @returns 组合输入中返回 true
 */
export function isImeComposingEvent(event: ComposerImeKeyLike): boolean {
  if (event.isComposing === true || event.keyCode === 229) {
    return true;
  }
  const native = event.nativeEvent;
  if (!native) {
    return false;
  }
  return native.isComposing === true || native.keyCode === 229;
}

/**
 * 判定按键是否应因组合输入被忽略。
 * @param event 按键事件（或其最小形状）
 * @returns 组合输入中返回 true
 */
export function shouldIgnoreComposerKeyForIme(event: ComposerImeKeyLike): boolean {
  return isImeComposingEvent(event);
}
