/**
 * magicApplyCore — magic 编辑的单文件草稿循环。
 *
 * 辅助模型在最多 12 轮里通过 replace/read/search 修改内存草稿；
 * 重复的相同 replace 会被拒绝，最终草稿做一次语法回归检查后原子提交。
 */

import { guardFileSyntax } from '../editSyntaxGuardCore';

import {
  applyMagicReplace,
  diagnoseMagicDraftSyntax,
  readMagicDraftLines,
  searchMagicDraft,
  type MagicAppliedReplace,
} from './magicDraftCore';
import { buildMagicApplyRequest, buildMagicFeedback } from './magicPromptCore';
import { parseMagicDraftCalls } from './magicToolCallCore';
import { MagicEditError, type MagicApplyOutcome, type MagicCompleter, type MagicReplaceEdit } from './magicTypes';
import type { FileView } from './magicViewCore';

/** 单个文件的最大草稿轮次 */
export const MAGIC_MAX_TURNS = 12;
/** 单次补全输出 token 上限 */
export const MAGIC_COMPLETION_MAX_TOKENS = 16_384;
/** 单文件跨全部轮次的总预算 */
export const MAGIC_APPLY_TIMEOUT_MS = 120_000;
/** 源码字符到 token 的保守估计 */
const CHARS_PER_TOKEN = 3;
/** 输出 token 相对字符数的估计 */
const OUTPUT_TOKENS_PER_CHAR = 0.5;
/** 输出估计的固定余量 */
const OUTPUT_SLACK_TOKENS = 256;

/** 模型明确拒绝改动 */
const REFUSAL = /^CANNOT:\s*(.*)/i;
/** 完成标记 */
const DONE = /^DONE[.!]?$/i;

/** 单文件执行依赖 */
export interface MagicApplyDeps {
  /** 辅助模型完成器 */
  complete: MagicCompleter;
  /** 提交一次精确替换（内部检测陈旧快照、原子写入） */
  apply: (edit: MagicReplaceEdit, options: { checkSnapshot: boolean }) => Promise<MagicApplyOutcome>;
  /** 语法校验：原始文件可解析时，改后也必须可解析 */
  parses?: (code: string, path: string) => Promise<boolean>;
}

/** 单文件执行选项 */
export interface ApplyDescribedChangeOptions {
  /** 目标文件路径 */
  path: string;
  /** 自然语言改动 */
  change: string;
  /** LF 快照 */
  content: string;
  /** 可展示视图（最窄优先，至少一个） */
  views: FileView[];
  /** 辅助模型与应用器 */
  deps: MagicApplyDeps;
}

/** 默认语法校验：复用本地写后语法守卫（不支持的扩展名视为通过） */
async function defaultParses(code: string, path: string): Promise<boolean> {
  const result = await guardFileSyntax(path, code === '' ? '\n' : code);
  return !result.checked || result.ok;
}

/** 创建跨全部轮次共享的截止信号 */
function createDeadline(ms: number): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  (timer as unknown as { unref?: () => void }).unref?.();
  return { signal: controller.signal, dispose: () => clearTimeout(timer) };
}

/** 处理一次 replace 调用；返回模型可见文本与新草稿 */
function handleReplace(input: {
  text: string;
  args: Record<string, unknown>;
  attempts: Map<string, string | null>;
}): { text: string; content: string; step?: MagicAppliedReplace; failed: boolean } {
  const old = typeof input.args.old_string === 'string' ? input.args.old_string : '';
  const replacement = typeof input.args.new_string === 'string' ? input.args.new_string : '';
  const key = `${old}\u0000${replacement}\u0000${input.args.replace_all === true ? '1' : '0'}`;
  if (input.attempts.has(key)) {
    const previous = input.attempts.get(key);
    return previous === null
      ? { text: 'This exact replace was already applied. Do not repeat it.', content: input.text, failed: previous !== null }
      : { text: `This exact replace already failed: ${previous}`, content: input.text, failed: true };
  }
  const attempt = applyMagicReplace(input.text, {
    old_string: old,
    new_string: replacement,
    ...(input.args.replace_all === true ? { replace_all: true } : {}),
  });
  if ('error' in attempt) {
    input.attempts.set(key, attempt.error);
    return { text: attempt.error, content: input.text, failed: true };
  }
  input.attempts.set(key, null);
  return { text: attempt.message, content: attempt.content, step: attempt.step, failed: false };
}

/** 处理一条草稿工具调用 */
function handleCall(input: {
  call: { name: 'replace' | 'read' | 'search'; arguments: Record<string, unknown> };
  text: string;
  attempts: Map<string, string | null>;
}): { text: string; content: string; step?: MagicAppliedReplace; failed: boolean; inspected: boolean } {
  if (input.call.name === 'replace') {
    return { ...handleReplace({ text: input.text, args: input.call.arguments, attempts: input.attempts }), inspected: false };
  }
  const result =
    input.call.name === 'read'
      ? readMagicDraftLines(input.text, {
          start_line: Number(input.call.arguments.start_line),
          end_line: Number(input.call.arguments.end_line),
        })
      : searchMagicDraft(input.text, { query: String(input.call.arguments.query ?? '') });
  return 'error' in result
    ? { text: result.error, content: input.text, failed: true, inspected: false }
    : { text: result.text, content: input.text, failed: false, inspected: true };
}

/** 记录一轮工具结果，保持模型可见的对话连续性 */
function appendToolTurn(transcript: string, reply: string, results: readonly string[]): string {
  return `${transcript}\n\n<assistant>\n${reply}\n</assistant>\n<tool_results>\n${results.join('\n')}\n</tool_results>`;
}

/**
 * 对 LF 快照驱动 12 轮草稿工具循环，并在 DONE 时提交。
 * 视图由窄到宽推进；CANNOT 或轮次耗尽均抛出 MagicEditError，文件保持原样。
 */
export async function applyDescribedChange(
  options: ApplyDescribedChangeOptions,
): Promise<MagicApplyOutcome> {
  const { path, change, content, deps } = options;
  const parses = deps.parses ?? defaultParses;
  const parsed = await parses(content, path);
  const deadline = createDeadline(MAGIC_APPLY_TIMEOUT_MS);
  try {
    viewLoop: for (const [viewIndex, view] of options.views.entries()) {
      let working = content;
      const applied: MagicAppliedReplace[] = [];
      const attempts = new Map<string, string | null>();
      let inspected = false;
      let failedReplacement = false;
      let lastFeedback: string | undefined;
      let transcript = buildMagicApplyRequest({
        path,
        file: view.text,
        partial: view.partial,
        change,
      });
      for (let turn = 1; turn <= MAGIC_MAX_TURNS; turn += 1) {
        if (deadline.signal.aborted) {
          throw new MagicEditError(`The edit timed out after ${MAGIC_APPLY_TIMEOUT_MS / 1000}s; the file is unchanged.`);
        }
        const reply = await deps.complete(
          transcript,
          Math.ceil((view.text.length + change.length) * OUTPUT_TOKENS_PER_CHAR) + OUTPUT_SLACK_TOKENS,
          deadline.signal,
        );
        const parsedCalls = parseMagicDraftCalls(reply.text);
        if (reply.truncated) {
          failedReplacement = true;
        } else if (parsedCalls.calls.length > 0) {
          const results: string[] = [];
          let replaced = false;
          let failed = false;
          for (const call of parsedCalls.calls) {
            const outcome = handleCall({ call, text: working, attempts });
            working = outcome.content;
            if (outcome.step) {
              applied.push(outcome.step);
              replaced = true;
            }
            failed ||= outcome.failed;
            inspected ||= outcome.inspected;
            results.push(outcome.text);
          }
          failedReplacement = failed;
          transcript = appendToolTurn(transcript, reply.text, results);
          if (replaced) {
            lastFeedback = undefined;
          }
          continue;
        } else {
          const refusal = reply.text.trim().match(REFUSAL);
          if (refusal) {
            if (!inspected && applied.length === 0 && viewIndex + 1 < options.views.length) {
              continue viewLoop;
            }
            throw new MagicEditError(`No change was made to ${path}: ${refusal[1]?.trim() || 'no reason given'}`);
          }
          if (!failedReplacement && DONE.test(reply.text.trim()) && working !== content) {
            if (parsed && !(await parses(working, path))) {
              transcript = `${transcript}\n\n<assistant>\n${reply.text}\n</assistant>`;
              lastFeedback = buildMagicFeedback({
                syntax: diagnoseMagicDraftSyntax({
                  original: content,
                  working,
                  applied,
                  parses: () => false,
                }),
              });
              transcript = `${transcript}\n\n<feedback>\n${lastFeedback}\n</feedback>`;
              continue;
            }
            return await deps.apply({ old_string: content, new_string: working }, { checkSnapshot: true });
          }
          transcript = `${transcript}\n\n<assistant>\n${reply.text}\n</assistant>`;
        }
        const feedback = buildMagicFeedback({
          ...(reply.truncated ? { truncated: true } : {}),
          ...(failedReplacement ? { failed: true } : {}),
          ...(parsedCalls.attempted && parsedCalls.calls.length === 0 ? { callFormat: true } : {}),
        });
        if (turn === MAGIC_MAX_TURNS || feedback === lastFeedback) {
          throw new MagicEditError(`The change to ${path} did not finish; the file is unchanged. ${feedback}`);
        }
        lastFeedback = feedback;
        transcript = `${transcript}\n\n<feedback>\n${feedback}\n</feedback>`;
      }
      throw new MagicEditError(`The change to ${path} did not finish within ${MAGIC_MAX_TURNS} turns; the file is unchanged.`);
    }
    throw new MagicEditError(`The change to ${path} could not be applied; the file is unchanged.`);
  } finally {
    deadline.dispose();
  }
}
