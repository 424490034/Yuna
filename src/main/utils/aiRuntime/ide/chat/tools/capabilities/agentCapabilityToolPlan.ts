/**
 * agentCapabilityToolPlan — Agent 能力工具注册计划纯核心
 *
 * 口径：总开关关闭时四项全部关闭；开启时逐项跟随就绪状态。
 */

/** 四项能力就绪状态 */
export interface AgentCapabilityReadiness {
  /** STT 转写可用 */
  transcribe: boolean;
  /** TTS 合成可用 */
  speak: boolean;
  /** 本地 OCR 可用 */
  ocr: boolean;
  /** 本地 Embedding 可用 */
  semanticSearch: boolean;
}

/** 工具注册计划 */
export interface AgentCapabilityToolPlan extends AgentCapabilityReadiness {
  /** 总开关 */
  enabled: boolean;
}

/** 依据总开关与就绪状态生成注册计划 */
export function resolveAgentCapabilityToolPlan(input: {
  enabled: boolean;
  readiness: AgentCapabilityReadiness;
}): AgentCapabilityToolPlan {
  const enabled = input.enabled === true;
  return {
    enabled,
    transcribe: enabled && input.readiness.transcribe,
    speak: enabled && input.readiness.speak,
    ocr: enabled && input.readiness.ocr,
    semanticSearch: enabled && input.readiness.semanticSearch,
  };
}
