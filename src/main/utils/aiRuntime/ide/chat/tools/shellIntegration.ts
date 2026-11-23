/**
 * shellIntegration — run_command 工具的机制接线
 * 执行前用共享检出守卫拦截会丢弃他人未提交改动或移动 HEAD 的 git 子命令；
 * 输出达到最小化阈值时按命令结构判定压缩（管道/复合/子 shell 形态不改写），
 * 改写时把原文落到工作区日志目录并附指针，保证完整输出仍可读取。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

import { aiLogger } from '../../../../logger';
import {
  DEFAULT_MINIMIZER_CONFIG,
  applyMinimizer,
  isBelowMinimizeThreshold,
  modeFor,
} from './minimizer/engine';
import { judgeShellCommand } from './shellGitGuard';

/** 最小化原文落盘目录（工作区元数据目录，不进快照） */
const MINIMIZED_REL_DIR = '.yuna/shell-output';

/**
 * git 危险命令守卫：命中返回面向模型的拒绝话术，未命中返回 null。
 * 未提供仓库读取能力时按从严判据处理（指向非 HEAD 版本的 reset、无冲突时的
 * checkout/switch/工作区 restore 均拒绝）。
 */
export function guardGitCommand(command: string): string | null {
  const verdict = judgeShellCommand(command, { env: process.env });
  if (verdict.allowed) {
    return null;
  }
  return verdict.reason ?? 'git 命令被共享检出守卫拒绝：该工作区可能被多方共享。';
}

/** 最小化结果 */
export interface ShellMinimizeOutcome {
  /** 面向模型的输出文本 */
  text: string;
  /** 改写时的附加说明（含原文指针），未改写为空串 */
  notice: string;
}

/** 原文落盘（失败返回 null：最小化不应因落盘失败而丢结果） */
function persistOriginal(workspaceRoot: string | undefined, original: string): string | null {
  if (!workspaceRoot) {
    return null;
  }
  const rel = `${MINIMIZED_REL_DIR}/min-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}.log`;
  try {
    const abs = path.join(workspaceRoot, rel);
    mkdirSync(path.dirname(abs), { recursive: true });
    writeFileSync(abs, original, 'utf8');
    return rel;
  } catch (err) {
    aiLogger.warn(
      `[ide-agent] shell 输出原文落盘失败: ${err instanceof Error ? err.message : String(err)}`,
    );
    return null;
  }
}

/**
 * 输出最小化：短于阈值、结构复杂（管道/复合/子 shell）或超出捕获上限时原样返回；
 * 过滤真正改写文本时把原文落盘并附指针。
 */
export function minimizeShellOutput(input: {
  command: string;
  output: string;
  exitCode: number;
  workspaceRoot?: string;
}): ShellMinimizeOutcome {
  if (isBelowMinimizeThreshold(input.output)) {
    return { text: input.output, notice: '' };
  }
  const config = { ...DEFAULT_MINIMIZER_CONFIG, enabled: true };
  // info 捕获上限快速判定：字符长度是字节长度的下界，超限直接透传，避免整段字节扫描
  if (input.output.length > config.maxCaptureBytes) {
    return { text: input.output, notice: '' };
  }
  // info 只有单条可识别命令才值得过滤；管道/复合/未知命令直接透传，避免重复解析与全文扫描
  if (modeFor(input.command, config) !== 'wholeCommand') {
    return { text: input.output, notice: '' };
  }
  const outcome = applyMinimizer(input.command, input.output, input.exitCode, config);
  if (!outcome.changed || outcome.originalText === undefined) {
    return { text: input.output, notice: '' };
  }
  const pointer = persistOriginal(input.workspaceRoot, outcome.originalText);
  return {
    text: outcome.text,
    notice:
      `\n[output minimized by "${outcome.filter}" filter; ` +
      `${input.output.length} → ${outcome.text.length} chars` +
      `${pointer ? `; full output preserved at ${pointer}` : ''}]`,
  };
}
