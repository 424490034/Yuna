// info Doctor 工具核心：把诊断运行结果转为模型可读的脱敏报告。
// info 纯逻辑不直接依赖 Electron，宿主注入 run 以便测试与复用。

import type { DoctorRunResult, DoctorTier } from '../../../../../shared/types/doctor';
import { formatDoctorReportMarkdown, sanitizeDoctorReport } from '../../../diagnostics/doctor/reportCore';

/** Doctor 工具入参 */
export interface DoctorToolInput {
  /** 诊断层级：quick 快扫 / live 深扫 */
  tier?: DoctorTier;
}

/** Doctor 运行依赖 */
export interface DoctorToolDeps {
  /** 启动一次诊断 */
  run: (tier: DoctorTier) => Promise<DoctorRunResult>;
}

/**
 * 执行 Doctor 自检并返回 Markdown。
 * 运行中或取消时给出可读状态，不伪造通过项。
 */
export async function runDoctorTool(
  input: DoctorToolInput,
  deps: DoctorToolDeps,
): Promise<string> {
  const tier = input.tier === 'live' ? 'live' : 'quick';
  const result = await deps.run(tier);
  if (result.status === 'busy') {
    return `诊断正在运行（runId=${result.runId}），请稍后再次运行 doctor 获取结果。`;
  }
  if (result.status === 'canceled') {
    return `诊断已取消（runId=${result.runId}），未产生可判定的结论。`;
  }
  return formatDoctorReportMarkdown(sanitizeDoctorReport(result.report));
}
