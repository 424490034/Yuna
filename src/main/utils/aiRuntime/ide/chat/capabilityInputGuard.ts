// info 能力工具统一入参门：当前浏览器目标由用户设置与运行时路由决定
// info 模型不再显式指定浏览器后端，电脑能力无高风险入参，统一放行

/** 入参校验结论 */
export interface CapabilityInputCheck {
  /** 是否通过校验 */
  ok: boolean;
  /** 不通过时的可读原因（面向模型与日志） */
  reason?: string;
}

/** 通过的校验结论 */
const PASS: CapabilityInputCheck = { ok: true };

/** 校验能力调用入参（浏览器目标绕行已下线，其余能力暂无高风险入参） */
export function checkCapabilityInput(_toolName: string, _params: unknown): CapabilityInputCheck {
  return PASS;
}
