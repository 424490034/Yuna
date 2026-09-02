/** ide 独立页面 — 自定义事件分发工具 */
import { CustomEventName } from '../consts/event';

/** 事件值类型 */
type ValidValue = string | number | object | null | undefined;

/** 分发自定义事件 */
export const dispatchEvent = <T = ValidValue>(
  name: CustomEventName,
  value?: T,
) => {
  const customEvent = new CustomEvent(name, { detail: value });
  window.dispatchEvent(customEvent);
};
