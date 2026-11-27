/**
 * magicFileApplyCore — magic 编辑的真实文件提交面。
 *
 * 路径受限校验、原子写、edit 引擎唯一匹配与 LSP 写后同传都在这里，
 * 与普通 edit 工具共用同一套提交语义。
 */

import fs from 'node:fs/promises';
import path from 'node:path';

import { buildRangeUnifiedDiff } from '../agentSnapshotCore';
import { runLspWriteThroughNotice } from '../lspToolMapping';
import { isPathInsideRoot, resolveEditMatch } from '../workspaceToolsCore';

import { detectMagicLineEnding, normalizeMagicToLF, restoreMagicLineEndings, stripMagicBom } from './magicTextCore';
import { MagicEditError, type MagicApplyOutcome, type MagicReplaceEdit } from './magicTypes';

/** 非本地 URL 形态；magic 只改真实文件 */
const REMOTE_URL = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//;

/** 路径解析上下文 */
export interface MagicPathContext {
  /** 工作区根 */
  workspaceRoot: string;
  /** 额外可写根 */
  writableExtraRoots?: string[];
}

/**
 * 把段落路径解析为受控绝对路径；拒绝空路径、远程 URL 与越界写入。
 * @param target 段落里的路径
 * @param context 路径上下文
 */
export function resolveMagicTargetPath(target: string, context: MagicPathContext): string {
  const trimmed = target.trim();
  if (trimmed === '') {
    throw new MagicEditError('A `# path` section names an empty file path.');
  }
  if (REMOTE_URL.test(trimmed)) {
    throw new MagicEditError(`${trimmed} is not a local file; magic edit changes real files.`);
  }
  const abs = path.isAbsolute(trimmed)
    ? path.normalize(trimmed)
    : path.resolve(context.workspaceRoot, trimmed);
  const inMainRoot = isPathInsideRoot(path.resolve(context.workspaceRoot), abs);
  const inExtraRoot = (context.writableExtraRoots ?? []).some(
    (root) => root !== '' && isPathInsideRoot(path.resolve(root), abs),
  );
  if (!inMainRoot && !inExtraRoot) {
    throw new MagicEditError(`${trimmed} is outside the workspace; magic edit writes inside it only.`);
  }
  return abs;
}

/** 同目录临时文件原子写，失败清理临时文件 */
async function atomicWriteFile(absolute: string, content: string): Promise<void> {
  const directory = path.dirname(absolute);
  const temp = path.join(directory, `.${path.basename(absolute)}.magic-${process.pid}-${Date.now()}.tmp`);
  try {
    await fs.writeFile(temp, content, 'utf8');
    await fs.rename(temp, absolute);
  } catch (error) {
    await fs.rm(temp, { force: true }).catch(() => undefined);
    throw error;
  }
}

/** 替换文本按行拆分，末尾换行不产生额外空行 */
function splitEditLines(text: string): string[] {
  if (text === '') {
    return [];
  }
  const lines = text.split('\n');
  if (text.endsWith('\n')) {
    lines.pop();
  }
  return lines;
}

/** 生成已知编辑区间的 unified diff */
function buildDiff(input: {
  /** 展示路径 */
  displayPath: string;
  /** 编辑前 LF 文本 */
  before: string;
  /** 替换起始行，1 起 */
  startLine: number;
  /** 被替换行数 */
  oldLineCount: number;
  /** 替换后的行 */
  newLines: readonly string[];
}): string {
  return buildRangeUnifiedDiff(input.displayPath, input.before, [
    { startLine: input.startLine, oldLineCount: input.oldLineCount, newLines: input.newLines },
  ]);
}

/** 提交选项 */
export interface MagicExactReplaceOptions {
  /** 绝对路径 */
  absolute: string;
  /** 展示路径 */
  displayPath: string;
  /** 唯一替换 */
  edit: MagicReplaceEdit;
  /** 读取时的原始快照，用于拒绝并发外部修改 */
  rawSnapshot: string;
  /** 工作区根，用于 LSP 写后同传 */
  workspaceRoot: string;
}

/**
 * 用 edit 引擎的唯一匹配语义提交一次替换，随后走 LSP 写后同传。
 * @param options 提交选项
 * @returns 真实 diff
 */
export async function applyMagicExactReplace(
  options: MagicExactReplaceOptions,
): Promise<MagicApplyOutcome> {
  const { absolute, displayPath, edit, rawSnapshot, workspaceRoot } = options;
  const current = await fs.readFile(absolute, 'utf8');
  if (rawSnapshot !== '' && current !== rawSnapshot) {
    throw new MagicEditError(
      `${displayPath} changed while the model was answering; the file is unchanged. Read it again and retry.`,
    );
  }
  const { bom, text } = stripMagicBom(current);
  const lineEnding = detectMagicLineEnding(text);
  const content = normalizeMagicToLF(text);
  const matched = resolveEditMatch(content, edit.old_string, edit.new_string);
  if (matched === null) {
    throw new MagicEditError(`The anchored lines are no longer in ${displayPath}; the file is unchanged.`);
  }
  const occurrences = content.split(matched.matchedOld).length - 1;
  if (occurrences !== 1) {
    throw new MagicEditError(`The anchored lines are not unique in ${displayPath}; the file is unchanged.`);
  }
  const at = content.indexOf(matched.matchedOld);
  const nextContent = content.slice(0, at) + matched.matchedNew + content.slice(at + matched.matchedOld.length);
  const next = bom + restoreMagicLineEndings(nextContent, lineEnding);
  if (next === current) {
    throw new MagicEditError(`The operations produce no changes in ${displayPath}.`);
  }
  await atomicWriteFile(absolute, next);
  // info 写后同传：formatOnWrite 返回的新文本再次落盘，诊断回注由上层决定是否展示
  await runLspWriteThroughNotice({
    cwd: workspaceRoot,
    absPath: absolute,
    content: next,
    threadId: '',
    sessionKey: '',
    kind: 'edit',
    onFormatted: async (finalContent) => {
      await atomicWriteFile(absolute, finalContent);
      return finalContent;
    },
  });
  const startLine = content.slice(0, at).split('\n').length;
  return {
    diff: buildDiff({
      displayPath,
      before: content,
      startLine,
      oldLineCount: splitEditLines(matched.matchedOld).length,
      newLines: splitEditLines(matched.matchedNew),
    }),
  };
}
