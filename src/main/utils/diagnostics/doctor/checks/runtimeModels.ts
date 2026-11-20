// info 检查：当前模型可用性（配置解析 + 凭据；轻量自检不触达网络）

import type { DoctorProbeOutcome } from '../types';
import {
  evaluateModelAvailability,
  type RuntimeModelFailureKind,
  type RuntimeModelSnapshot,
} from './runtimeModelsCore';

/**
 * 运行模型可用性检查（动态加载 IDE 设置链，避免诊断纯核测试图加载重依赖）
 *
 * @returns 诊断结论
 */
async function runModelAvailabilityCheck(): Promise<DoctorProbeOutcome<'runtime-models-available'>> {
  try {
    const { resolveIdeModelRuntimeConfig } = await import('../../../aiRuntime/ide/chat/ideChatService');
    const resolution = resolveIdeModelRuntimeConfig();
    const snapshot: RuntimeModelSnapshot = resolution.ok
      ? { ok: true, modelId: resolution.config.modelId }
      : {
          ok: false,
          failureKind: resolution.failureKind as RuntimeModelFailureKind,
          error: resolution.error,
        };
    return evaluateModelAvailability(snapshot);
  } catch (error) {
    return evaluateModelAvailability({
      ok: false,
      failureKind: 'provider-missing',
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

export const modelsAvailableCheck = {
  id: 'runtime-models-available' as const,
  run: runModelAvailabilityCheck,
  fixes: {},
};
