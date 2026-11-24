/**
 * 输入法组合态判定（渲染层通用）
 *
 * 组合输入期间 Enter/方向键/退格用于确认候选或编辑候选文本，
 * 不应被发送、打开、删除等业务快捷键接管；旧 WebKit 仅上报 keyCode 229。
 */

/** 最小按键形状（React 合成事件、原生事件均可直接传入） */
export interface ImeKeyLike {
  /** 按键名 */
  key?: string;
  /** 原生事件标记 */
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
 * 判定事件是否处于输入法组合态。
 * @param event 按键事件（或其最小形状）
 * @returns 组合输入中返回 true
 */
export function isImeComposingEvent(event: ImeKeyLike): boolean {
  if (event.isComposing === true || event.keyCode === 229) {
    return true;
  }
  const native = event.nativeEvent;
  if (!native) {
    return false;
  }
  return native.isComposing === true || native.keyCode === 229;
}
