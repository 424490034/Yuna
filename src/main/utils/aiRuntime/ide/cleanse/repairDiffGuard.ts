/**
 * repairDiffGuard — CL4 修复范围硬校验
 *
 * 口径：修复前后对批次涉及文件做快照；只允许诊断行内容变化，
 * 行数变化、文件缺失或诊断行之外的行变化均判为越界，交由循环停止后续轮次。
 */

import { readFile } from 'node:fs/promises';
import path from 'node:path';

import type { CleanseDiagnostic } from './types';

/** 单个文件快照 */
export interface CleanseFileSnapshot {
  /** 项目相对路径（与诊断 file 字段同域） */
  file: string;
  /** 文件全文；null 表示快照时文件不存在 */
  content: string | null;
}

/** 越界失败原因前缀（循环据此立即停止后续轮次） */
export const DIFF_SCOPE_VIOLATION_PREFIX = 'diff-scope-violation:';

/** 越界类别 */
export type CleanseDiffViolationReason =
  | 'missing-file'
  | 'line-count-changed'
  | 'out-of-scope-lines';

/** 单条越界记录 */
export interface CleanseDiffViolation {
  /** 越界文件 */
  file: string;
  /** 越界类别 */
  reason: CleanseDiffViolationReason;
  /** 允许的行集合（诊断行） */
  allowedLines?: number[];
  /** 实际越界行号 */
  lines?: number[];
}

/** 修复范围守卫（注入式：测试替换文件读取） */
export interface CleanseRepairDiffGuard {
  /** 修复前快照批次涉及文件 */
  snapshot(files: readonly string[]): Promise<CleanseFileSnapshot[]>;
  /** 修复后校验只有诊断行发生变化 */
  validate(input: {
    before: readonly CleanseFileSnapshot[];
    diagnostics: readonly CleanseDiagnostic[];
  }): Promise<CleanseDiffViolation[]>;
}

/** 拆分文本为行（保留空行；CRLF 归一） */
function splitLines(content: string): string[] {
  return content.replace(/\r\n/g, '\n').split('\n');
}

/** 诊断按文件聚合出允许变更的行号集合 */
function allowedLinesByFile(
  diagnostics: readonly CleanseDiagnostic[],
): Map<string, Set<number>> {
  const allowed = new Map<string, Set<number>>();
  for (const diagnostic of diagnostics) {
    const file = diagnostic.file?.trim() ?? '';
    const line = diagnostic.line;
    if (!file || typeof line !== 'number' || !Number.isInteger(line) || line <= 0) {
      continue;
    }
    const set = allowed.get(file) ?? new Set<number>();
    set.add(line);
    allowed.set(file, set);
  }
  return allowed;
}

/**
 * 评估修复范围（纯函数）
 *
 * @param before 修复前快照
 * @param after 修复后快照
 * @param diagnostics 本批诊断
 * @returns 越界记录
 */
export function evaluateRepairDiffScope(input: {
  before: readonly CleanseFileSnapshot[];
  after: readonly CleanseFileSnapshot[];
  diagnostics: readonly CleanseDiagnostic[];
}): CleanseDiffViolation[] {
  const allowed = allowedLinesByFile(input.diagnostics);
  const afterByFile = new Map(input.after.map((item) => [item.file, item.content]));
  const violations: CleanseDiffViolation[] = [];
  for (const snapshot of input.before) {
    const allowedSet = allowed.get(snapshot.file) ?? new Set<number>();
    const afterContent = afterByFile.get(snapshot.file);
    if (afterContent === undefined || afterContent === null) {
      violations.push({ file: snapshot.file, reason: 'missing-file' });
      continue;
    }
    if (snapshot.content === null) {
      // info 修复前快照缺失：仅允许本批诊断行全部命中（不可信快照一律判越界）
      violations.push({ file: snapshot.file, reason: 'missing-file' });
      continue;
    }
    const beforeLines = splitLines(snapshot.content);
    const afterLines = splitLines(afterContent);
    if (beforeLines.length !== afterLines.length) {
      violations.push({
        file: snapshot.file,
        reason: 'line-count-changed',
        allowedLines: [...allowedSet].sort((a, b) => a - b),
      });
      continue;
    }
    const outOfScope: number[] = [];
    for (let index = 0; index < beforeLines.length; index += 1) {
      if (beforeLines[index] === afterLines[index]) {
        continue;
      }
      const lineNumber = index + 1;
      if (!allowedSet.has(lineNumber)) {
        outOfScope.push(lineNumber);
      }
    }
    if (outOfScope.length > 0) {
      violations.push({
        file: snapshot.file,
        reason: 'out-of-scope-lines',
        allowedLines: [...allowedSet].sort((a, b) => a - b),
        lines: outOfScope,
      });
    }
  }
  return violations;
}

/** 拼接越界说明（进入批次失败原因与报告） */
export function describeDiffViolations(violations: readonly CleanseDiffViolation[]): string {
  return violations
    .map((violation) => {
      if (violation.reason === 'out-of-scope-lines') {
        return `${violation.file}: 越界行 ${violation.lines?.join(',') ?? ''}（仅允许 ${violation.allowedLines?.join(',') ?? ''}）`;
      }
      if (violation.reason === 'line-count-changed') {
        return `${violation.file}: 行数变化（仅允许诊断行变更）`;
      }
      return `${violation.file}: 文件缺失或不可读`;
    })
    .join('；');
}

/**
 * 创建基于文件系统的修复范围守卫
 *
 * @param options 项目根与注入的读取函数
 * @returns 范围守卫
 */
export function createFileDiffGuard(options: {
  projectCwd: string;
  read?: (absoluteFile: string) => Promise<string>;
}): CleanseRepairDiffGuard {
  const read = options.read ?? ((absoluteFile: string) => readFile(absoluteFile, 'utf8'));
  /** 读取单文件快照（不存在返回 null，不抛出） */
  const snapshotOne = async (file: string): Promise<CleanseFileSnapshot> => {
    try {
      const content = await read(path.resolve(options.projectCwd, file));
      return { file, content };
    } catch {
      return { file, content: null };
    }
  };
  return {
    async snapshot(files: readonly string[]): Promise<CleanseFileSnapshot[]> {
      const unique = [...new Set(files.filter((file) => file.trim().length > 0))];
      return Promise.all(unique.map(snapshotOne));
    },
    async validate(input): Promise<CleanseDiffViolation[]> {
      const after = await Promise.all(
        input.before.map((snapshot) => snapshotOne(snapshot.file)),
      );
      return evaluateRepairDiffScope({
        before: input.before,
        after,
        diagnostics: input.diagnostics,
      });
    },
  };
}
