/**
 * 退出前钩子否决交互：对话框规格与用户裁决（纯函数，便于单测）。
 *
 * 口径：
 * - 钩子否决退出时，弹出可交互确认框，让用户选择「取消退出」或「仍然退出」；
 * - 默认与 Esc 语义均为取消退出（不静默跳过用户钩子）；
 * - 只有明确选择「仍然退出」才放行，其余响应一律按取消处理。
 */

/** 退出前钩子否决信息 */
export interface PreShutdownVetoInfo {
  /** 否决退出的钩子名称 */
  blockedBy?: string;
  /** 否决说明 */
  reason?: string;
}

/** 退出前钩子否决对话框规格 */
export interface PreShutdownVetoDialogSpec {
  /** 标题 */
  title: string;
  /** 主消息 */
  message: string;
  /** 详细说明 */
  detail: string;
  /** 按钮文案（首项为默认与取消语义） */
  buttons: string[];
  /** 默认按钮索引 */
  defaultId: number;
  /** 取消按钮索引 */
  cancelId: number;
}

/** 用户对否决对话框的裁决 */
export type PreShutdownVetoDecision = 'cancel' | 'force';

/** 「仍然退出」按钮索引 */
const FORCE_BUTTON_INDEX = 1;

/**
 * 构造退出前钩子否决对话框。
 *
 * @param info 否决策略信息
 * @returns 对话框规格（取消退出为默认与取消语义）
 */
export function buildPreShutdownVetoDialog(
  info: PreShutdownVetoInfo,
): PreShutdownVetoDialogSpec {
  // info 钩子名缺失时给出可读占位，避免对话框出现空引号
  const hookName = info.blockedBy?.trim() || '未知钩子';
  const reason = info.reason?.trim();
  const forceHint = '仍然退出将跳过该钩子，可能丢失未保存的工作。';
  return {
    title: '退出前检查未通过',
    message: `钩子「${hookName}」阻止了本次退出。`,
    detail: reason ? `${reason}\n\n${forceHint}` : forceHint,
    buttons: ['取消退出', '仍然退出'],
    defaultId: 0,
    cancelId: 0,
  };
}

/**
 * 将对话框按钮索引裁决为取消或强制退出。
 *
 * @param response 用户点击的按钮索引
 * @returns force=仍然退出；其余一律 cancel
 */
export function resolvePreShutdownVetoDecision(
  response: number,
): PreShutdownVetoDecision {
  return response === FORCE_BUTTON_INDEX ? 'force' : 'cancel';
}
