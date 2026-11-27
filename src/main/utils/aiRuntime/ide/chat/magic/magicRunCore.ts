/**
 * magicRunCore — magic 编辑的逐文件编排。
 *
 * 每个文件读取快照、计算视图、走草稿循环；写入串行，单文件失败不阻塞其他文件。
 */

import { applyDescribedChange } from './magicApplyCore';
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
import { fileViews } from './magicViewCore';

/** 辅助模型可展示文件占其上下文窗口的最大比例 */
const MAX_CONTEXT_SHARE = 0.5;
/** 源码字符到 token 的保守估计 */
const CHARS_PER_TOKEN = 3;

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
  /** 外部取消信号 */
  signal?: AbortSignal;
  /** 逐文件审批（缺省视为已批准） */
  approve?: (section: MagicSection, absolutePath: string) => Promise<boolean>;
  /** 语法校验覆盖（测试可注入真实守卫） */
  parses?: (code: string, path: string) => Promise<boolean>;
  /** 运行时来源 */
  runtime?: MagicRuntimeInfo;
}

/** 单文件执行：读文件、算视图、驱动草稿循环、提交替换 */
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
  const content = normalizeMagicToLF(stripMagicBom(raw).text);
  if (content === '') {
    throw new MagicEditError(`${section.path} is empty; use write instead.`);
  }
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
      ...(parses !== undefined ? { parses } : {}),
      apply: (edit, applyOptions) => io.apply(absolute, edit, applyOptions.checkSnapshot ? raw : ''),
    },
  });
}

/**
 * 执行一次 magic 编辑：逐文件独立应用，汇总成功 diff 与逐文件失败原因。
 * 仅当全部文件失败时 `isError` 为 true；部分失败只记录失败文件。
 */
export async function runMagicEdit(options: RunMagicEditOptions): Promise<MagicToolResult> {
  const sections = parseMagicInput(options.input);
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
