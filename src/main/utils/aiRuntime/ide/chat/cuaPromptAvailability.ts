// info CUA 提示词可用性判定（纯函数）：开关开启且 provider 就绪才算可用

/** CUA 提示词可用性入参 */
export interface CuaPromptAvailabilityInput {
  /** 宿主行 ui-cua 的 enabled 开关值 */
  uiCuaEnabled?: unknown;
  /** 主进程 CUA provider 服务是否就绪 */
  providerReady?: unknown;
}

/**
 * 判定 CUA 是否可用于提示词条件段
 * - 仅 ui-cua.enabled 严格为 true 且 provider 就绪时返回 true
 */
export function isCuaAvailableForPrompt(input: CuaPromptAvailabilityInput): boolean {
  return input.uiCuaEnabled === true && Boolean(input.providerReady);
}

/**
 * 判定当前是否缺少可用 UI 运行时（浏览器与 CUA 任一不可用即视为缺少）
 * - 浏览器开关与 CUA 可用性同时满足时才视为具备 UI 运行时
 */
export function computeNoUiRuntime(browserEnabled: boolean, cuaEnabled: boolean): boolean {
  return !(browserEnabled && cuaEnabled);
}
