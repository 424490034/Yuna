/**
 * 检查器流式收集解析（CL2）
 * 缺省走真实子进程流式收集，注入覆盖优先（单测替换 fake）。
 */
import {
  collectCheckerDiagnostics,
  type CleanseCheckerStreamSummary,
  type CollectCheckerDiagnosticsInput,
} from './streamRunnerCore';

/** 收集覆盖函数（服务依赖注入） */
export type CleanseCheckerStreamOverride = (
  input: CollectCheckerDiagnosticsInput,
) => Promise<CleanseCheckerStreamSummary>;

/**
 * 解析本次使用的流式收集实现
 *
 * @param override 注入覆盖（缺省 undefined）
 * @param input 收集入参
 * @returns 收集结果
 */
export function resolveCheckerStreamCollector(
  override: CleanseCheckerStreamOverride | undefined,
  input: CollectCheckerDiagnosticsInput,
): Promise<CleanseCheckerStreamSummary> {
  return override ? override(input) : collectCheckerDiagnostics(input);
}
