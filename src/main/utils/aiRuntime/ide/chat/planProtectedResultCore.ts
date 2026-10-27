/**
 * planProtectedResultCore — 计划相关工具结果的压缩保护纯核心。
 *
 * 保护范围（从紧，不做通用白名单）：
 * 1. 计划族工具产物（plan_submit_draft / ask_plan_question，产物承载计划草稿与计划问答约束）；
 * 2. 计划路径读取（read_file/read 路径参数命中计划保护根，支持工作区相对路径与行号选择器后缀）；
 * 3. 计划路径命令产物（run_command/terminal 命令文本命中计划保护根，与执行期命令写保护同一命中口径）。
 *
 * 普通文件读取可按需重读，不纳入保护——预算裁剪保留主要裁剪目标。
 */

import path from 'node:path';
import { commandTouchesGuardedPath } from './planCommandGuardCore';

/** 计划族工具名（整工具保护） */
const PLAN_TOOL_NAMES: readonly string[] = ['plan_submit_draft', 'ask_plan_question'];

/** 命令类工具名（命令文本命中计划路径时保护其产物） */
const COMMAND_TOOL_NAMES: readonly string[] = ['run_command', 'terminal'];

/** 读取类工具名（路径参数用于计划路径判定） */
const READ_TOOL_NAMES: readonly string[] = ['read_file', 'read'];

/** 读取路径参数键（read_file 用 relPath，通用 read 用 path，其余为兼容别名） */
const PLAN_READ_PATH_ARG_KEYS: readonly string[] = [
  'relPath',
  'path',
  'file_path',
  'filePath',
  'target',
];

/** 归一化路径文本（统一斜杠、小写、去首尾空白） */
function normalizePathText(value: string): string {
  return value.trim().replace(/\\/g, '/').toLowerCase();
}

/** 计划路径读取判定入参 */
export interface PlanScopedReadPathInput {
  /** 工具路径参数原值（绝对/相对/带选择器后缀） */
  rawPath: string;
  /** 工作区根（相对路径解析基准；缺省时相对路径不命中） */
  workspaceRoot?: string;
  /** 计划保护根（计划目录/既有计划文件绝对路径） */
  planRoots: readonly string[];
}

/**
 * 判定读取路径是否命中计划保护根：
 * 相对路径先按工作区根解析；带行号选择器后缀（`:1-50`/`:raw`）按前缀命中。
 */
export function isPlanScopedReadPath(input: PlanScopedReadPathInput): boolean {
  const raw = input.rawPath.trim();
  // info 内部 scheme 引用（skill:// 等）走独立保护口径，不按计划路径判定
  if (!raw || raw.includes('://')) {
    return false;
  }
  const abs = path.isAbsolute(raw)
    ? path.resolve(raw)
    : input.workspaceRoot
      ? path.resolve(input.workspaceRoot, raw)
      : '';
  if (!abs) {
    return false;
  }
  const normalized = normalizePathText(abs);
  return input.planRoots.some((root) => {
    // info 保护根同样按绝对路径解析（跨平台盘符/分隔符形态与目标路径同口径后再比对）
    const normalizedRoot = normalizePathText(path.resolve(root));
    if (normalizedRoot.length === 0) {
      return false;
    }
    return (
      normalized === normalizedRoot ||
      normalized.startsWith(
        normalizedRoot.endsWith('/') ? normalizedRoot : `${normalizedRoot}/`,
      ) ||
      normalized.startsWith(`${normalizedRoot}:`)
    );
  });
}

/** 计划保护判定入参 */
export interface PlanProtectedResultInput {
  /** 工具名 */
  tool: string;
  /** 工具调用参数（缺省形态/旧数据无参数） */
  args?: unknown;
  /** 工作区根（相对路径解析基准） */
  workspaceRoot?: string;
  /** 计划保护根（计划目录/既有计划文件绝对路径） */
  planRoots?: readonly string[];
}

/** 从工具调用参数收敛出对象形态（非纯对象返回 undefined） */
function asArgsRecord(args: unknown): Record<string, unknown> | undefined {
  if (typeof args !== 'object' || args === null || Array.isArray(args)) {
    return undefined;
  }
  return args as Record<string, unknown>;
}

/** 从读取参数中取出路径原值（无路径参数时返回 undefined） */
function readPathOfPlanArgs(args: Record<string, unknown>): string | undefined {
  for (const key of PLAN_READ_PATH_ARG_KEYS) {
    const value = args[key];
    if (typeof value === 'string' && value.length > 0) {
      return value;
    }
  }
  return undefined;
}

/**
 * 判定工具结果是否为计划相关保护对象（命中即保护，压缩折叠时保留）：
 * 计划族工具 → 整工具保护；读取类 → 路径命中计划根；命令类 → 命令文本命中计划根。
 * 无保护根时一律返回 false（无计划会话零变化）。
 */
export function isPlanProtectedToolResult(input: PlanProtectedResultInput): boolean {
  const roots = input.planRoots;
  if (!roots || roots.length === 0) {
    return false;
  }
  // info 计划族工具：整工具保护
  if (PLAN_TOOL_NAMES.includes(input.tool)) {
    return true;
  }
  if (READ_TOOL_NAMES.includes(input.tool)) {
    const args = asArgsRecord(input.args);
    if (!args) {
      return false;
    }
    const rawPath = readPathOfPlanArgs(args);
    return typeof rawPath === 'string'
      ? isPlanScopedReadPath({
          rawPath,
          ...(input.workspaceRoot !== undefined ? { workspaceRoot: input.workspaceRoot } : {}),
          planRoots: roots,
        })
      : false;
  }
  if (COMMAND_TOOL_NAMES.includes(input.tool)) {
    const args = asArgsRecord(input.args);
    if (!args) {
      return false;
    }
    // info 命令文本拼接（terminal run/exec 的写文本在 data 键，与命令写保护同一读取口径）
    const command = [args.command, args.data]
      .filter((value): value is string => typeof value === 'string' && value.length > 0)
      .join('\n');
    if (!command.trim()) {
      return false;
    }
    // info 探测根：绝对保护根 + 工作区内相对形态（覆盖 `cat .yuna/plans/x.md` 相对路径命令）
    const probes = [...roots];
    if (input.workspaceRoot) {
      for (const root of roots) {
        const rel = path.relative(path.resolve(input.workspaceRoot), path.resolve(root));
        if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
          probes.push(rel);
        }
      }
    }
    return commandTouchesGuardedPath(command, probes);
  }
  return false;
}
