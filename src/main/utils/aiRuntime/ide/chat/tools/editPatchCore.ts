/** 默认 edit 的单文件补丁识别与安全应用核心。 */

import fs from 'node:fs/promises';
import path from 'node:path';
import {
  fileOperation,
  type FileOperationEnv,
} from '@deepseek-ai/dsh-util-file-operations';
import {
  applyDshPatchText,
  parseApplyPatchHunks,
} from '../../../../ai/tools/openclaw/applyPatch/dshPatchCore';
import {
  extractEditInputPaths,
} from '../../../../../../shared/ide/editInputPathCore';
import { buildUnifiedDiff } from '../agentSnapshotCore';

/** 默认 edit 支持的补丁输入种类 */
export type EditPatchKind = 'codex-patch' | 'unified-diff';

/** 补丁输入检查结果 */
export interface EditPatchInspection {
  /** 识别出的补丁格式 */
  readonly kind: EditPatchKind;
  /** 去掉外层围栏后的补丁文本 */
  readonly patchText: string;
  /** 单文件目标路径；解析失败时缺省 */
  readonly targetPath?: string;
  /** 输入不符合单文件补丁契约时的原因 */
  readonly error?: string;
}

/** 补丁应用选项 */
export interface ApplyEditPatchOptions {
  /** 已通过工作区白名单的目标绝对路径 */
  readonly targetPath: string;
  /** 模型和诊断展示使用的相对路径 */
  readonly displayPath: string;
  /** 待应用补丁文本 */
  readonly patchText: string;
  /** 工作区根目录 */
  readonly workspaceRoot: string;
  /** 取消信号 */
  readonly signal?: AbortSignal;
}

/** 默认 edit 补丁执行结果 */
export interface EditPatchToolResult {
  /** 是否为错误结果 */
  readonly isError?: boolean;
  /** 模型可见文本块 */
  readonly content: ReadonlyArray<{ readonly type: 'text'; readonly text: string }>;
  /** 渲染层修改卡所需差异 */
  readonly details?: { readonly diff: string };
}

/** 统一差异块头计数解析结果 */
interface UnifiedHunkHeader {
  /** 旧文本行数 */
  readonly oldCount: number;
  /** 新文本行数 */
  readonly newCount: number;
}

/** unified diff 块头正则 */
const UNIFIED_HUNK_HEADER_RE = /^@@\s+-(\d+)(?:,(\d+))?\s+\+(\d+)(?:,(\d+))?\s+@@/;

/** Codex patch 文件操作头正则 */
const CODEX_FILE_OPERATION_RE = /^\*{3}[ \t]+(Add|Update|Delete)[ \t]+File[ \t]*:/i;

/** 去掉模型常见的代码围栏或 heredoc 包装 */
function stripPatchWrapper(input: string): string {
  /** 统一换行并去掉首尾空行 */
  const normalized = input.replace(/\r\n?/g, '\n').trim();
  /** 完整 Markdown 代码围栏匹配 */
  const fenced = /^```[^\n]*\n([\s\S]*?)\n```\s*$/.exec(normalized);
  if (fenced?.[1] !== undefined) {
    return fenced[1].trim();
  }
  /** 按行解析 heredoc 形态 */
  const lines = normalized.split('\n');
  /** 首行 heredoc 开始标记 */
  const heredoc = /^<<-?\s*(?:(['"])([A-Za-z_][A-Za-z0-9_]*)\1|([A-Za-z_][A-Za-z0-9_]*))\s*$/.exec(
    lines[0]?.trim() ?? '',
  );
  /** heredoc 结束标记 */
  const marker = heredoc?.[2] ?? heredoc?.[3];
  if (marker !== undefined && lines.length >= 2 && lines[lines.length - 1]?.trim() === marker) {
    return lines.slice(1, -1).join('\n').trim();
  }
  return normalized;
}

/** 解析 unified diff 路径行；dev/null 返回 null */
function parseUnifiedHeaderPath(
  line: string,
  marker: '--- ' | '+++ ',
): { readonly value: string | null; readonly devNull: boolean } | null {
  if (!line.startsWith(marker)) return null;
  /** 文件头标记之后的原始 token */
  let token = line.slice(marker.length).trimEnd();
  if (token.startsWith('"')) {
    /** 已转义引号位置 */
    let quoteEnd = -1;
    for (let index = 1; index < token.length; index += 1) {
      if (token[index] !== '"') continue;
      /** 引号前连续反斜杠数量 */
      let slashes = 0;
      for (let cursor = index - 1; cursor >= 0 && token[cursor] === '\\'; cursor -= 1) {
        slashes += 1;
      }
      if (slashes % 2 === 0) {
        quoteEnd = index;
        break;
      }
    }
    if (quoteEnd > 0) {
      /** 引号包裹的路径片段 */
      const quoted = token.slice(0, quoteEnd + 1);
      try {
        /** JSON 解码后的路径 */
        const decoded: unknown = JSON.parse(quoted);
        token = typeof decoded === 'string' ? decoded : token.slice(1, quoteEnd);
      } catch {
        token = token.slice(1, quoteEnd);
      }
    }
  } else {
    /** tab 后的时间戳分隔位置 */
    const tabIndex = token.indexOf('\t');
    if (tabIndex >= 0) token = token.slice(0, tabIndex);
  }
  /** 去掉路径尾部空白 */
  const value = token.trim();
  if (value === '/dev/null' || value.toLowerCase() === 'nul') {
    return { value: null, devNull: true };
  }
  return { value, devNull: false };
}

/** 规范化 unified diff 目标路径，默认去除 git 前缀 */
function normalizeUnifiedTarget(rawPath: string): string {
  /** 统一路径分隔符 */
  const slashed = rawPath.replace(/\\/g, '/');
  /** 去掉显式当前目录前缀 */
  const withoutDot = slashed.startsWith('./') ? slashed.slice(2) : slashed;
  if (withoutDot.startsWith('a/') || withoutDot.startsWith('b/')) {
    return withoutDot.slice(2);
  }
  return withoutDot;
}

/** 解析 unified 块头中的旧/新行计数 */
function parseUnifiedHunkHeader(line: string): UnifiedHunkHeader | null {
  /** 正则捕获的块头行号与计数 */
  const match = UNIFIED_HUNK_HEADER_RE.exec(line);
  if (!match) return null;
  return {
    oldCount: match[2] === undefined ? 1 : Number.parseInt(match[2], 10),
    newCount: match[4] === undefined ? 1 : Number.parseInt(match[4], 10),
  };
}

/** 扫描 unified diff 结构并返回全部目标路径及块头状态 */
function scanUnifiedDiff(patchText: string): {
  readonly targets: Array<string | null>;
  readonly sawHunk: boolean;
  readonly addsFile: boolean;
  readonly renamesFile: boolean;
} {
  /** 按行扫描的补丁行 */
  const lines = patchText.split('\n');
  /** 每个文件头的规范化目标；删除文件为 null */
  const targets: Array<string | null> = [];
  /** 是否出现有效块头 */
  let sawHunk = false;
  /** 是否包含从空文件创建的新增补丁 */
  let addsFile = false;
  /** 是否包含旧新路径不同的重命名补丁 */
  let renamesFile = false;
  /** 当前扫描行号 */
  let index = 0;
  while (index < lines.length) {
    /** 当前补丁行 */
    const line = lines[index] ?? '';
    if (line.startsWith('--- ') && (lines[index + 1] ?? '').startsWith('+++ ')) {
      /** 旧文件侧头部分析结果 */
      const sourceHeader = parseUnifiedHeaderPath(line, '--- ');
      /** 新文件侧头部分析结果 */
      const targetHeader = parseUnifiedHeaderPath(lines[index + 1] ?? '', '+++ ');
      if (targetHeader !== null) {
        const targetPath = targetHeader.value === null
          ? null
          : normalizeUnifiedTarget(targetHeader.value);
        targets.push(targetPath);
        if (sourceHeader?.devNull === true && targetPath !== null) {
          addsFile = true;
        }
        if (
          sourceHeader?.value !== null &&
          sourceHeader?.value !== undefined &&
          targetPath !== null &&
          normalizeUnifiedTarget(sourceHeader.value) !== targetPath
        ) {
          renamesFile = true;
        }
      }
      index += 2;
      continue;
    }
    /** 当前块头的计数 */
    const hunk = parseUnifiedHunkHeader(line);
    if (hunk === null) {
      index += 1;
      continue;
    }
    sawHunk = true;
    /** 尚待消费的旧文本行数 */
    let oldRemaining = hunk.oldCount;
    /** 尚待消费的新文本行数 */
    let newRemaining = hunk.newCount;
    index += 1;
    while (index < lines.length && (oldRemaining > 0 || newRemaining > 0)) {
      /** 块体内的当前行 */
      const bodyLine = lines[index] ?? '';
      if (bodyLine.startsWith('\\')) {
        index += 1;
        continue;
      }
      if (bodyLine === '' || bodyLine.startsWith(' ')) {
        oldRemaining -= 1;
        newRemaining -= 1;
      } else if (bodyLine.startsWith('-')) {
        oldRemaining -= 1;
      } else if (bodyLine.startsWith('+')) {
        newRemaining -= 1;
      } else {
        break;
      }
      index += 1;
    }
  }
  return { targets, sawHunk, addsFile, renamesFile };
}

/** 检查 Codex patch 是否为单文件更新 */
function inspectCodexPatch(patchText: string): EditPatchInspection {
  if (/^\*\*\*[ \t]+Move[ \t]+to[ \t]*:/im.test(patchText)) {
    return {
      kind: 'codex-patch',
      patchText,
      error: '默认 edit 的补丁输入不支持路径移动；请使用专用移动操作。',
    };
  }
  /** 全部文件操作头 */
  const operations = patchText
    .split('\n')
    .map((line) => CODEX_FILE_OPERATION_RE.exec(line))
    .filter((match): match is RegExpExecArray => match !== null);
  if (operations.length !== 1) {
    return {
      kind: 'codex-patch',
      patchText,
      error: '默认 edit 一次仅支持一个文件；多文件补丁请拆分为多次 edit 调用。',
    };
  }
  /** 唯一文件操作类型 */
  const operation = (operations[0]?.[1] ?? '').toLowerCase();
  if (operation !== 'update') {
    return {
      kind: 'codex-patch',
      patchText,
      error: '默认 edit 的补丁输入仅支持更新既有文件；新增或删除文件请使用 write 或专用删除操作。',
    };
  }
  /** 共享路径解析器提取的目标列表 */
  const targets = extractEditInputPaths(patchText, { allowMagic: false });
  /** 规范化后的目标路径 */
  const targetPath = targets[0]?.trim();
  if (!targetPath) {
    return {
      kind: 'codex-patch',
      patchText,
      error: '未找到补丁目标路径；请在 Update File 头部提供单文件路径。',
    };
  }
  return { kind: 'codex-patch', patchText, targetPath };
}

/** 检查 unified diff 是否为单文件更新 */
function inspectUnifiedDiff(patchText: string): EditPatchInspection | null {
  /** 结构扫描结果 */
  const scanned = scanUnifiedDiff(patchText);
  if (!scanned.sawHunk || scanned.targets.length === 0) return null;
  if (scanned.targets.length !== 1) {
    return {
      kind: 'unified-diff',
      patchText,
      error: '默认 edit 一次仅支持一个文件；多文件补丁请拆分为多次 edit 调用。',
    };
  }
  if (scanned.addsFile) {
    return {
      kind: 'unified-diff',
      patchText,
      error: '默认 edit 的补丁输入仅支持更新既有文件；新增文件请使用 write。',
    };
  }
  if (scanned.renamesFile) {
    return {
      kind: 'unified-diff',
      patchText,
      error: '默认 edit 的补丁输入不支持路径重命名；请更新原路径后使用专用移动操作。',
    };
  }
  /** 唯一目标路径 */
  const targetPath = scanned.targets[0];
  if (targetPath === null) {
    return {
      kind: 'unified-diff',
      patchText,
      error: '默认 edit 的补丁输入不支持删除文件；请保留目标文件或执行专用删除操作。',
    };
  }
  if (!targetPath) {
    return {
      kind: 'unified-diff',
      patchText,
      error: '未找到补丁目标路径；请在 +++ 头部提供单文件路径。',
    };
  }
  return { kind: 'unified-diff', patchText, targetPath };
}

/** 识别 edit 输入是否为单文件补丁；非补丁返回 null */
export function inspectEditPatchInput(input: string): EditPatchInspection | null {
  /** 去掉外层包装后的候选补丁 */
  const patchText = stripPatchWrapper(input);
  if (patchText.startsWith('*** Begin Patch')) {
    return inspectCodexPatch(patchText);
  }
  return inspectUnifiedDiff(patchText);
}

/** 构造官方文件操作环境 */
function createFileOperationEnv(options: ApplyEditPatchOptions): FileOperationEnv {
  return {
    fs,
    path,
    platform: process.platform,
    cwd: options.workspaceRoot,
    ...(options.signal !== undefined ? { signal: options.signal } : {}),
  };
}

/** 按文件行数口径统计，不把末尾换行产生的空尾项算作一行 */
function countTextLines(text: string): number {
  /** 去掉单个末尾换行后的有效文本 */
  const normalized = text.endsWith('\n') ? text.slice(0, -1) : text;
  return normalized === '' ? 0 : normalized.split('\n').length;
}

/** 错误结果构造 */
function patchErrorResult(message: string): EditPatchToolResult {
  return {
    isError: true,
    content: [{ type: 'text', text: `error: ${message}` }],
  };
}

/** 通过版本保护文件操作链应用单文件补丁 */
export async function applyEditPatchToFile(
  options: ApplyEditPatchOptions,
): Promise<EditPatchToolResult> {
  try {
    /** 待应用补丁的解析块 */
    const hunks = parseApplyPatchHunks(options.patchText);
    /** 官方文件操作环境 */
    const env = createFileOperationEnv(options);
    /** 目标路径解析结果 */
    const target = await fileOperation(
      { op: 'resolve', path: options.targetPath, cwd: options.workspaceRoot },
      env,
    );
    /** 带版本令牌的原始文件快照 */
    const loaded = await fileOperation(
      {
        op: 'load',
        path: target.real,
        display: options.displayPath,
        verb: 'patch',
        expected: undefined,
      },
      env,
    );
    /** 官方应用器执行结果 */
    const applied = applyDshPatchText(loaded.content, hunks);
    if (!applied.ok) {
      return patchErrorResult(applied.error);
    }
    await fileOperation(
      {
        op: 'store',
        path: target.real,
        display: options.displayPath,
        verb: 'patch',
        content: applied.after,
        crlf: loaded.crlf,
        version: loaded.version,
      },
      env,
    );
    /** 修改前文本行数 */
    const oldLineCount = countTextLines(loaded.content);
    /** 修改后文本行数 */
    const newLineCount = countTextLines(applied.after);
    return {
      content: [
        {
          type: 'text',
          text: `Updated ${options.displayPath} (${hunks.length} hunk${hunks.length === 1 ? '' : 's'}, ${oldLineCount} -> ${newLineCount} lines)`,
        },
      ],
      details: {
        diff: buildUnifiedDiff(options.displayPath, loaded.content, applied.after),
      },
    };
  } catch (error) {
    /** 统一收敛官方解析、版本保护与文件系统错误 */
    const message = error instanceof Error ? error.message : String(error);
    return patchErrorResult(message);
  }
}