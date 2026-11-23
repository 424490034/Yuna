/**
 * magicResultAggregateCore — 汇总逐文件 magic 结果。
 *
 * 统一本地完成器与 worker 原生 magic 的结果形状：成功文件收集真实 diff，
 * 失败文件保留原因；仅当全部文件失败时整体标记 isError。
 */

import type {
  MagicPerFileResult,
  MagicRuntimeInfo,
  MagicToolResult,
} from './magicTypes';

/** 单文件执行结果（成功带 diff，失败带原因） */
export interface MagicSectionOutcome {
  /** 目标文件路径 */
  path: string;
  /** 真实 diff（失败为空） */
  diff: string;
  /** 首个变更行号 */
  firstChangedLine?: number;
  /** 失败原因（成功缺省） */
  failure?: string;
}

/**
 * 把逐文件结果汇总为工具结果；本地回退原因写入内容提示与运行时详情。
 * @param outcomes 逐文件结果
 * @param runtime 运行时来源
 * @returns 与本地 edit 工具兼容的结果
 */
export function aggregateMagicSectionOutcomes(
  outcomes: readonly MagicSectionOutcome[],
  runtime?: MagicRuntimeInfo,
): MagicToolResult {
  const content: MagicToolResult['content'] = [];
  const perFileResults: MagicPerFileResult[] = [];
  for (const outcome of outcomes) {
    if (outcome.failure === undefined) {
      content.push({ type: 'text', text: `Updated ${outcome.path}.` });
      perFileResults.push({
        path: outcome.path,
        diff: outcome.diff,
        ...(outcome.firstChangedLine !== undefined
          ? { firstChangedLine: outcome.firstChangedLine }
          : {}),
      });
      continue;
    }
    content.push({ type: 'text', text: `[${outcome.path}] not applied: ${outcome.failure}` });
    perFileResults.push({
      path: outcome.path,
      diff: '',
      isError: true,
      errorText: outcome.failure,
    });
  }
  // info 本地回退原因放入模型可见内容，避免用户只看到已执行却没有降级说明
  if (runtime?.mode === 'local' && runtime.reason) {
    content.push({ type: 'text', text: `[magic] ${runtime.reason}` });
  }
  for (const fallback of runtime?.fallbacks ?? []) {
    content.push({ type: 'text', text: fallback });
  }
  const applied = perFileResults.filter((file) => file.isError !== true);
  return {
    content,
    details: {
      diff: applied.map((file) => file.diff).join('\n'),
      perFileResults,
      ...(runtime !== undefined ? { runtime } : {}),
    },
    ...(applied.length === 0 ? { isError: true } : {}),
  };
}
