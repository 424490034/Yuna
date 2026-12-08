/**
 * toolEffectCore — 工具副作用（effect）声明与冲突判定纯核心。
 *
 * 目的：把工具并发从「shared/exclusive 白名单粗粒度屏障」升级为「依赖感知」——
 * 同批调用默认全部立即启动，每个调用只等待与它真正冲突的前序调用：
 * - 读工具彼此从不冲突（多路 read/glob/grep 并行）；
 * - 读与写仅在「同文件」时冲突，不同文件的读写在途并行；
 * - 写与写仅在「同文件」时冲突，不同文件的编辑并行；
 * - 命令/求值/交互/未知工具视为屏障，与任何调用冲突（串行，fail-safe）。
 */

/** 工具 effect 类别 */
export type IdeToolEffectKind = 'read' | 'write' | 'command' | 'eval' | 'none' | 'barrier';

/** 一次工具调用的副作用描述 */
export interface IdeToolEffect {
  /** effect 类别 */
  kind: IdeToolEffectKind;
  /** 读/写涉及的文件路径（命令/求值/交互/无副作用类别为空） */
  paths: string[];
}

/** 只读类工具（彼此不冲突，可与不同文件的写并行） */
const READ_TOOL_NAMES: ReadonlySet<string> = new Set([
  'read',
  'read_file',
  'glob',
  'grep',
  'list_dir',
  'view_image',
  'memory_read',
  'lsp',
  'lsp_diagnostics',
  'job_status',
  'TaskList',
  'TaskGet',
  'TaskOutput',
  'TaskCreate',
  'list_mcp_resources',
  'read_mcp_resource',
  'tool_search',
  'web__search',
  'web__fetch',
]);

/** 写类工具（仅同文件时互相冲突，可与不同文件的读/写并行） */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'edit',
  'edit_file',
  'write',
  'write_file',
  'ast_edit',
]);

/** 命令类工具（与任何调用冲突，串行） */
const COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set(['bash', 'run_command', 'terminal']);

/** 求值类工具（与任何调用冲突，串行） */
const EVAL_TOOL_NAMES: ReadonlySet<string> = new Set(['eval']);

/** 无副作用工具（不参与冲突） */
const NONE_TOOL_NAMES: ReadonlySet<string> = new Set(['begin_outcome']);

/** 从工具输入中提取文件路径的候选字段名 */
const EFFECT_PATH_KEYS: readonly string[] = [
  'path',
  'file_path',
  'filePath',
  'file',
  'target',
  'target_file',
  'targetFile',
  'paths',
  'files',
];

/**
 * 归一化单个路径（分隔符统一为 `/`，去掉开头 `./`），空串返回空。
 * @param value 原始路径
 * @returns 归一化路径
 */
function normalizeEffectPath(value: string): string {
  const slashed = value.replace(/\\/g, '/');
  const trimmed = slashed.startsWith('./') ? slashed.slice(2) : slashed;
  return trimmed;
}

/**
 * 递归收集字符串或字符串数组中的路径。
 * @param value 任意字段值
 * @param out 收集结果
 */
function collectPathValues(value: unknown, out: string[]): void {
  if (typeof value === 'string') {
    if (value.length > 0) {
      out.push(normalizeEffectPath(value));
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectPathValues(item, out);
    }
  }
}

/**
 * 从工具输入中提取归一化、去重后的文件路径集合。
 * @param input 工具入参（未知结构，按候选字段宽松提取）
 * @returns 路径数组（无命中时为空数组）
 */
export function extractEffectPaths(input: unknown): string[] {
  if (!input || typeof input !== 'object') {
    return [];
  }
  const record = input as Record<string, unknown>;
  const collected: string[] = [];
  for (const key of EFFECT_PATH_KEYS) {
    collectPathValues(record[key], collected);
  }
  return Array.from(new Set(collected));
}

/**
 * 解析一次工具调用的副作用描述。
 * @param name 工具注册名
 * @param input 工具入参
 * @returns effect 描述（未知工具按 barrier 处理，fail-safe 串行）
 */
export function resolveIdeToolEffect(name: string, input: unknown): IdeToolEffect {
  if (READ_TOOL_NAMES.has(name)) {
    return { kind: 'read', paths: extractEffectPaths(input) };
  }
  if (WRITE_TOOL_NAMES.has(name)) {
    return { kind: 'write', paths: extractEffectPaths(input) };
  }
  if (COMMAND_TOOL_NAMES.has(name)) {
    return { kind: 'command', paths: [] };
  }
  if (EVAL_TOOL_NAMES.has(name)) {
    return { kind: 'eval', paths: [] };
  }
  if (NONE_TOOL_NAMES.has(name)) {
    return { kind: 'none', paths: [] };
  }
  return { kind: 'barrier', paths: [] };
}

/**
 * 两个路径集合是否相交（任一为空视为「可能相交」，由调用方决定保守策略）。
 * @param a 路径集合 A
 * @param b 路径集合 B
 * @returns 是否存在相同路径
 */
function pathsIntersect(a: readonly string[], b: readonly string[]): boolean {
  const set = new Set(a);
  return b.some((path) => set.has(path));
}

/**
 * 判定后发起的调用是否必须等待前序调用结算（对称冲突判定）。
 *
 * 调用方按发起顺序只对「更早」的冲突调用施加等待，因此不会成环。
 * @param earlier 前序调用 effect
 * @param later 后序调用 effect
 * @returns 需要等待时为 true
 */
export function effectWaitsFor(earlier: IdeToolEffect, later: IdeToolEffect): boolean {
  // info 命令/求值/屏障与任何调用冲突：串行保证副作用与交互顺序
  if (
    earlier.kind === 'barrier' ||
    later.kind === 'barrier' ||
    earlier.kind === 'command' ||
    later.kind === 'command' ||
    earlier.kind === 'eval' ||
    later.kind === 'eval'
  ) {
    return true;
  }
  // info 无副作用工具与纯读互不冲突
  if (earlier.kind === 'none' || later.kind === 'none') {
    return false;
  }
  // info 读读不冲突：多路只读并行
  if (earlier.kind === 'read' && later.kind === 'read') {
    return false;
  }
  // info 写写：未知写目标一律保守串行，已知目标仅同文件冲突
  if (earlier.kind === 'write' && later.kind === 'write') {
    if (earlier.paths.length === 0 || later.paths.length === 0) {
      return true;
    }
    return pathsIntersect(earlier.paths, later.paths);
  }
  // info 读写：未知写目标保守串行；未知读目标视为不冲突（容错并行）；已知目标仅同文件冲突
  const write = earlier.kind === 'write' ? earlier : later;
  const read = earlier.kind === 'write' ? later : earlier;
  if (write.paths.length === 0) {
    return true;
  }
  if (read.paths.length === 0) {
    return false;
  }
  return pathsIntersect(write.paths, read.paths);
}
