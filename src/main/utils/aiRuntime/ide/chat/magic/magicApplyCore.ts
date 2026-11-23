/**
 * magicApplyCore — magic 编辑的单文件执行与逐文件编排。
 *
 * 单文件：把自然语言改动交给辅助模型，模型返回逐行操作，编译成一次精确替换后应用；
 * 被拒绝的回复带原因回给模型重试，单文件失败不阻塞其他文件。
 * 多文件：各文件的模型补全可并发，写入串行；每个文件独立原子，失败只影响自身。
 */

import { guardFileSyntax, guardFileSyntaxForEdit } from '../editSyntaxGuardCore';

import { blockHints, compileLineEdits } from './magicLinesCore';
import { buildMagicApplyRequest } from './magicPromptCore';
import { aggregateMagicSectionOutcomes, type MagicSectionOutcome } from './magicResultAggregateCore';
import { parseMagicInput, type MagicSection } from './magicSectionsCore';
import { normalizeMagicToLF, stripMagicBom } from './magicTextCore';
import {
  MagicEditError,
  type MagicApplyOutcome,
  type MagicCompleter,
  type MagicReplaceEdit,
  type MagicRuntimeInfo,
  type MagicToolResult,
} from './magicTypes';
import { fileViews, type FileView } from './magicViewCore';

/** 每个文件的最大补全次数：首次回复 + 被拒后的修正 */
export const MAGIC_MAX_ATTEMPTS = 3;
/** 单次补全输出 token 上限 */
export const MAGIC_COMPLETION_MAX_TOKENS = 16_384;
/** 单文件跨全部尝试的总预算（与 OMP 一致） */
export const MAGIC_APPLY_TIMEOUT_MS = 120_000;
/** 辅助模型可展示文件占其上下文窗口的最大比例 */
const MAX_CONTEXT_SHARE = 0.5;
/** 源码字符到 token 的保守估计 */
const CHARS_PER_TOKEN = 3;
/** 输出 token 相对「文件 + 改动」字符数的估计 */
const OUTPUT_TOKENS_PER_CHAR = 0.5;
/** 输出估计的固定余量 */
const OUTPUT_SLACK_TOKENS = 256;

/** 模型拒绝改动 */
const REFUSAL = /^CANNOT:\s*(.*)/i;

/** 单文件执行依赖 */
export interface MagicApplyDeps {
  /** 辅助模型完成器 */
  complete: MagicCompleter;
  /** 应用一次精确替换（内部检测陈旧快照、原子写入） */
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

/** 由精确替换推算编辑区间（行号基于替换前的 LF 快照） */
function editLineRangeOf(content: string, edit: MagicReplaceEdit): { startLine: number; endLine: number } {
  const first = content.indexOf(edit.old_string);
  const startLine = first < 0 ? 1 : content.slice(0, first).split('\n').length;
  const newLineCount =
    edit.new_string === ''
      ? 0
      : edit.new_string.split('\n').length - (edit.new_string.endsWith('\n') ? 1 : 0);
  return { startLine, endLine: startLine + newLineCount - 1 };
}

/**
 * 默认编辑后语法校验：只检查编辑区间及邻域，
 * 并与编辑前诊断做差集，避免报告未改动区域的既有语法问题。
 */
async function defaultEditedParses(
  before: string,
  after: string,
  path: string,
  edit: MagicReplaceEdit,
): Promise<boolean> {
  if (after === '') {
    return true;
  }
  const result = await guardFileSyntaxForEdit({
    relPath: path,
    content: after,
    baselineContent: before === '' ? '\n' : before,
    ranges: [editLineRangeOf(before, edit)],
  });
  return !result.checked || result.ok;
}

/** 把唯一 old_string 替换为 new_string */
function spliced(content: string, edit: MagicReplaceEdit): string {
  const at = content.indexOf(edit.old_string);
  return content.slice(0, at) + edit.new_string + content.slice(at + edit.old_string.length);
}

/**
 * 创建跨尝试共享的截止信号（AbortController + 定时器）。
 * 不依赖 AbortSignal.timeout，兼容不带该 API 的测试运行时。
 */
function createDeadline(ms: number): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  // info 截止定时器不阻止进程退出（测试/短任务提前返回时不留挂起句柄）
  (timer as unknown as { unref?: () => void }).unref?.();
  return {
    signal: controller.signal,
    dispose: () => clearTimeout(timer),
  };
}

/**
 * 针对 LF 快照请求一次（或多次）逐行操作，编译为一次原子替换并应用。
 * 被拒绝的回复连同原因回给模型；视图按「由窄到宽」推进。
 * 尝试次数耗尽或模型明确拒绝时抛出 {@link MagicEditError}，文件保持原样。
 */
export async function applyDescribedChange(
  options: ApplyDescribedChangeOptions,
): Promise<MagicApplyOutcome> {
  const { path, change, content, deps } = options;
  const injectedParses = deps.parses;
  const parses = injectedParses ?? defaultParses;
  const views = options.views;
  const parsed = await parses(content, path);
  let view = 0;
  let previous: string | undefined;
  let rejection = '';
  /** 范围被质疑过一次的改动：再次发送相同操作即视为确认 */
  let doubted: string | undefined;
  /** 跨全部尝试共享的总预算（防止每次尝试各自重置超时） */
  const deadline = createDeadline(MAGIC_APPLY_TIMEOUT_MS);
  try {
    for (let attempt = 1; attempt <= MAGIC_MAX_ATTEMPTS; attempt++) {
      if (deadline.signal.aborted) {
        throw new MagicEditError(
          `The edit timed out after ${MAGIC_APPLY_TIMEOUT_MS / 1000}s; the file is unchanged.`,
        );
      }
      const currentView = views[Math.min(view, views.length - 1)];
      const wider = view < views.length - 1;
      if (wider) {
        view++;
      }
      const { text: reply, truncated } = await deps.complete(
        buildMagicApplyRequest({
          path,
          file: currentView.text,
          partial: currentView.partial,
          change,
          ...(previous !== undefined ? { previous } : {}),
          ...(previous !== undefined ? { rejection } : {}),
        }),
        Math.ceil((currentView.text.length + change.length) * OUTPUT_TOKENS_PER_CHAR) +
          OUTPUT_SLACK_TOKENS,
        deadline.signal,
      );
      const refusal = reply.trim().match(REFUSAL);
      if (refusal) {
        // 摘要可能漏掉模型需要的行：有更宽视图时换视图重问
        if (wider) {
          continue;
        }
        const reason = refusal[1].trim() || 'no reason given';
        throw new MagicEditError(
          currentView.partial
            ? `No change was made to ${path}: ${reason}\nThe model saw only the lines your description names: quote the lines to change, or give their line numbers.`
            : `No change was made to ${path}: ${reason}`,
        );
      }
      const compiled = compileLineEdits(normalizeMagicToLF(reply.trim()), content, currentView, truncated);
      const hints = 'edit' in compiled ? blockHints(content, compiled.ranges, currentView) : '';
      const key =
        'edit' in compiled ? `${compiled.edit.old_string}\u0000${compiled.edit.new_string}` : '';
      const nextContent = 'edit' in compiled ? spliced(content, compiled.edit) : '';
      const afterParses =
        'edit' in compiled && parsed
          ? injectedParses !== undefined
            ? await injectedParses(nextContent, path)
            : await defaultEditedParses(content, nextContent, path, compiled.edit)
          : false;
      if ('edit' in compiled && parsed && !afterParses) {
        rejection = `Nothing was applied: after these operations the file no longer parses, so a range cuts a block in two${hints ? `: ${hints}` : ''}.`;
      } else if (hints && key !== doubted) {
        // 范围与所开启代码块的边界不一致，可能差一行：让模型重复一次以确认
        doubted = key;
        rejection = `Nothing was applied: ${hints}. Correct the range, or send the same operations again if that is intended.`;
      } else if ('edit' in compiled) {
        try {
          return await deps.apply(compiled.edit, { checkSnapshot: true });
        } catch (error) {
          rejection = error instanceof Error ? error.message : String(error);
        }
      } else if (truncated) {
        throw new MagicEditError(
          `The model ran out of output before finishing the change to ${path}; the file is unchanged. Split the change into smaller calls.`,
        );
      } else {
        rejection = compiled.problem;
      }
      previous = reply;
    }
    throw new MagicEditError(
      `The change to ${path} could not be applied in ${MAGIC_MAX_ATTEMPTS} attempts; the file is unchanged. Last rejection:\n${rejection}\nDescribe the change more exactly: quote the lines it touches.`,
    );
  } finally {
    deadline.dispose();
  }
}

/** magic 文件读写与应用面（由集成层注入真实实现） */
export interface MagicEditFileIO {
  /** 读取原始文件文本（保留 BOM 与行尾） */
  read: (path: string) => Promise<string>;
  /** 以精确替换应用（检测陈旧快照并原子写入，返回真实 diff） */
  apply: (
    path: string,
    edit: MagicReplaceEdit,
    rawSnapshot: string,
  ) => Promise<MagicApplyOutcome>;
}

/** 多文件执行选项 */
export interface RunMagicEditOptions {
  /** 模型载荷（`# path` 段落） */
  input: string;
  /** 辅助模型完成器 */
  complete: MagicCompleter;
  /** 辅助模型名称（错误信息展示） */
  modelName: string;
  /** 文件读写与应用面 */
  io: MagicEditFileIO;
  /** 把段落路径解析为受控绝对路径（越界时抛错） */
  resolvePath: (target: string) => Promise<string>;
  /** 辅助模型上下文窗口（用于丢弃放不下的视图） */
  contextWindow?: number;
  /** 外部取消信号（透传到完成器） */
  signal?: AbortSignal;
  /** 逐文件审批（缺省视为已批准；absolute 为校验后的受控路径） */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 语法校验覆盖（测试可注入真实守卫） */
  parses?: (code: string, path: string) => Promise<boolean>;
  /** 运行时来源（本地回退原因写入结果） */
  runtime?: MagicRuntimeInfo;
}

/** 单文件执行：读文件、算视图、请求辅助模型、应用替换 */
async function applySection(options: {
  section: MagicSection;
  absolute: string;
  complete: MagicCompleter;
  parses?: (code: string, path: string) => Promise<boolean>;
  io: MagicEditFileIO;
  contextWindow?: number;
}): Promise<MagicApplyOutcome> {
  const { section, absolute, complete, parses, io, contextWindow } = options;
  let raw: string;
  try {
    raw = await io.read(absolute);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new MagicEditError(`${section.path} could not be read: ${reason}`);
  }
  if (raw.includes('\0')) {
    throw new MagicEditError(`${section.path} is binary; this edit changes text files.`);
  }
  // 编辑引擎按 LF 快照匹配，BOM 单独剥离
  const content = normalizeMagicToLF(stripMagicBom(raw).text);
  const window = contextWindow ?? 0;
  const limit = window > 0 ? window * MAX_CONTEXT_SHARE * CHARS_PER_TOKEN : undefined;
  const views = fileViews(content, section.change, limit);
  if (views.length === 0) {
    throw new MagicEditError(
      `${section.path} is too large for the apply model to read whole, and the change names no part of it to show instead: quote the lines to change, or give their line numbers.`,
    );
  }
  return applyDescribedChange({
    path: section.path,
    change: section.change,
    content,
    views,
    deps: {
      complete,
      parses: parses ?? defaultParses,
      apply: (edit, applyOptions) =>
        io.apply(absolute, edit, applyOptions.checkSnapshot ? raw : ''),
    },
  });
}

/**
 * 执行一次 magic 编辑：逐文件独立应用，汇总成功 diff 与逐文件失败原因。
 * 仅当全部文件失败时 `isError` 为 true；部分失败只记录失败文件。
 */
export async function runMagicEdit(options: RunMagicEditOptions): Promise<MagicToolResult> {
  const sections = parseMagicInput(options.input);
  // 写入串行：补全可并发，落盘一次一个，和普通 edit 调用语义一致
  let writes: Promise<unknown> = Promise.resolve();
  const serializedIo: MagicEditFileIO = {
    read: options.io.read,
    apply: (target, edit, rawSnapshot) => {
      const write = writes.then(() => options.io.apply(target, edit, rawSnapshot));
      writes = write.catch(() => undefined);
      return write;
    },
  };
  const settled = await Promise.all(
    sections.map(async (section): Promise<MagicSectionOutcome> => {
      try {
        const absolute = await options.resolvePath(section.path);
        if (options.approve && !(await options.approve(section, absolute))) {
          return { path: section.path, diff: '', failure: '用户未批准此次文件写入。' };
        }
        const result = await applySection({
          section,
          absolute,
          complete: options.complete,
          ...(options.parses !== undefined ? { parses: options.parses } : {}),
          io: serializedIo,
          ...(options.contextWindow !== undefined ? { contextWindow: options.contextWindow } : {}),
        });
        return { path: section.path, diff: result.diff };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return { path: section.path, diff: '', failure: message };
      }
    }),
  );

  return aggregateMagicSectionOutcomes(settled, options.runtime);
}
