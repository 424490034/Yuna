/**
 * magicNativeRuntime — worker 原生 magic 的逐文件执行与本地回退。
 *
 * 每个文件单独调用原生 magic，便于逐文件审批、逐文件失败与单文件回退；
 * 原生不可用或未返回有效 diff 时，仅该文件改用本地完成器，不影响其他文件。
 */

import { interpretNativeMagicResult } from './magicNativeResultCore';
import {
  aggregateMagicSectionOutcomes,
  type MagicSectionOutcome,
} from './magicResultAggregateCore';
import type { MagicSection } from './magicSectionsCore';
import type {
  MagicNativeRunner,
  MagicRuntimeInfo,
  MagicToolResult,
} from './magicTypes';

/** 原生 magic 逐文件执行选项 */
export interface NativeMagicRuntimeOptions {
  /** 已解析的逐文件段落 */
  sections: readonly MagicSection[];
  /** worker 原生 magic 执行入口 */
  runNative: MagicNativeRunner;
  /** 单段落本地完成器（原生失败时回退） */
  runLocal: (input: string) => Promise<MagicToolResult>;
  /** 解析受控绝对路径 */
  resolvePath: (target: string) => Promise<string>;
  /** 逐文件审批（缺省视为已批准） */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** worker 引擎版本 */
  engineVersion?: string;
}

/** 段落载荷重建（原生 magic 仍使用 `# path` 段落协议） */
function sectionInput(section: MagicSection): string {
  return `# ${section.path}\n${section.change}`;
}

/** 从本地单段落结果提取成功 diff（失败返回 undefined） */
function localSuccess(result: MagicToolResult): MagicSectionOutcome | undefined {
  const first = result.details.perFileResults[0];
  if (first === undefined || first.isError === true) {
    return undefined;
  }
  return {
    path: first.path,
    diff: first.diff,
    ...(first.firstChangedLine !== undefined
      ? { firstChangedLine: first.firstChangedLine }
      : {}),
  };
}

/** 读取失败原因文本 */
function failureText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * 逐文件执行 worker 原生 magic；原生不可用时回退本地完成器。
 * @param options 执行选项
 * @returns 与本地 edit 工具兼容的汇总结果
 */
export async function runNativeMagicSections(
  options: NativeMagicRuntimeOptions,
): Promise<MagicToolResult> {
  const outcomes: MagicSectionOutcome[] = [];
  const fallbacks: string[] = [];
  // info 原生写入串行执行：逐文件审批与失败隔离优先于并发收益
  for (const section of options.sections) {
    try {
      const absolute = await options.resolvePath(section.path);
      if (options.approve && !(await options.approve(section, absolute))) {
        outcomes.push({ path: section.path, diff: '', failure: '用户未批准此次文件写入。' });
        continue;
      }
    } catch (error) {
      outcomes.push({ path: section.path, diff: '', failure: failureText(error) });
      continue;
    }
    let nativeFailure = '';
    try {
      const raw = await options.runNative(sectionInput(section), options.signal);
      const native = interpretNativeMagicResult(raw, section.path);
      if (native.failure === undefined) {
        outcomes.push({
          path: section.path,
          diff: native.diff,
          ...(native.firstChangedLine !== undefined
            ? { firstChangedLine: native.firstChangedLine }
            : {}),
        });
        continue;
      }
      nativeFailure = native.failure;
    } catch (error) {
      nativeFailure = failureText(error);
    }
    try {
      const local = await options.runLocal(sectionInput(section));
      const success = localSuccess(local);
      if (success !== undefined) {
        outcomes.push(success);
        fallbacks.push(
          `[${section.path}] 原生 magic 不可用（${nativeFailure}），已回退本地完成器。`,
        );
        continue;
      }
      const localError = local.details.perFileResults[0]?.errorText ?? '本地完成器未返回结果。';
      outcomes.push({
        path: section.path,
        diff: '',
        failure: `原生 magic 不可用（${nativeFailure}）；本地回退失败：${localError}`,
      });
    } catch (error) {
      outcomes.push({
        path: section.path,
        diff: '',
        failure: `原生 magic 不可用（${nativeFailure}）；本地回退失败：${failureText(error)}`,
      });
    }
  }
  const runtime: MagicRuntimeInfo = {
    mode: 'native',
    ...(options.engineVersion !== undefined ? { engineVersion: options.engineVersion } : {}),
    ...(fallbacks.length > 0 ? { fallbacks } : {}),
  };
  return aggregateMagicSectionOutcomes(outcomes, runtime);
}
