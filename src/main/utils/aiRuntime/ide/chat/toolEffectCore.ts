/**
 * toolEffectCore — 同批多工具调用的副作用（effect）声明与依赖等待判定纯核心。
 *
 * 目的：让同一消息内的工具调用默认全部立即启动，每个调用只等待「更早发起、且与它真正
 * 依赖」的前序调用结算，消除「读在写落盘前执行 / 同文件多写在途交错」的竞态：
 * - read 观察文件，register 读读并行；
 * - write 改动文件，写写/读写按文件是否重叠决定串行或并行；
 * - exec 运行不透明代码（命令/求值/交互/未知工具），作为保守屏障与任何前序调用串行。
 *
 * 本模块只做纯判定，不持有调度状态；在途登记与等待编排由调度层完成。
 */

/** 工具副作用类别：`read` 观察文件，`write` 改动文件，`exec` 运行不透明代码（可能两者皆做）。 */
export type ToolEffect = 'read' | 'write' | 'exec';

/**
 * 同批中后序调用是否必须等待前序调用。
 * 规则（later 等待 earlier）：
 * | later \ earlier | read | write | exec |
 * | --------------- | ---- | ----- | ---- |
 * | read            |      | 是    | 是   |
 * | write           | 是   | 是    | 是   |
 * | exec            |      | 是    |      |
 *
 * @param later 后序调用副作用
 * @param earlier 前序调用副作用
 * @returns 需要等待时为 true
 */
export function effectWaitsFor(later: ToolEffect, earlier: ToolEffect): boolean {
  return later === 'write' || earlier === 'write' || (later === 'read' && earlier === 'exec');
}

/** 一次同批调用的副作用视图（供后序调用判定需要等待哪些前序调用）。 */
export interface EarlierToolCallEffect {
  /** 工具注册名 */
  readonly name: string;
  /** 副作用类别 */
  readonly effect: ToolEffect;
  /** 已准备（可能经钩子改写）的调用入参 */
  readonly args: Readonly<Record<string, unknown>>;
  /** 该调用读写的文件键（绝对路径/内部 URL，已归一）；undefined 表示未知 */
  readonly touchedFiles?: readonly string[] | undefined;
}

/** 只读类工具（彼此可并行，只等待更早的写/命令）。 */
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
  'web__search',
  'web__fetch',
  'begin_outcome',
]);

/** 写类工具（改动文件，按目标文件与读写/写写串行或并行）。 */
const WRITE_TOOL_NAMES: ReadonlySet<string> = new Set([
  'edit',
  'edit_file',
  'write',
  'write_file',
  'ast_edit',
  'apply_patch',
  'str_replace_editor',
  'delete_path',
  'move_path',
  'copy_path',
  'create_directory',
]);

/**
 * 解析一次工具调用的副作用类别：显式声明优先；否则按工具名归类；
 * 命令/求值/交互/未知工具统一落到 `exec`（保守屏障，与写串行、自身默认串行），
 * 避免未声明副作用的调用被误判为可并行而产生竞态。
 *
 * @param name 工具注册名
 * @param declared 工具显式声明的副作用（可选）
 * @returns 副作用类别
 */
export function resolveToolEffect(name: string, declared?: ToolEffect): ToolEffect {
  if (declared) {
    return declared;
  }
  if (READ_TOOL_NAMES.has(name)) {
    return 'read';
  }
  if (WRITE_TOOL_NAMES.has(name)) {
    return 'write';
  }
  return 'exec';
}

/**
 * 归一化文件键：反斜杠统一为 `/`，去掉开头 `./`，去尾部空白；空串返回空。
 * 工具在声明 touchedFiles 时应返回经本函数归一后的键，便于跨调用比较。
 *
 * @param value 原始路径或内部 URL
 * @returns 归一化后的键
 */
export function normalizeToolPath(value: string): string {
  const trimmed = value.trim().replace(/\\/g, '/');
  return trimmed.startsWith('./') ? trimmed.slice(2) : trimmed;
}

/** 取文件键的容器根：归档/数据库成员（`a.zip:dir/f.txt`）共享其容器键，URL 键保持整体。 */
function containerKey(key: string): string {
  const colon = key.indexOf(':');
  // info Windows 盘符（`C:/...`）不是成员分隔符，跳过首个单字符盘符冒号
  if (colon === -1 || /^[A-Za-z]:[\\/]/.test(key)) {
    return key;
  }
  return key.slice(0, colon);
}

/** `outer` 作为目录是否包含 `inner`（含相等）。 */
function isWithin(outer: string, inner: string): boolean {
  if (!inner.startsWith(outer)) {
    return false;
  }
  if (inner.length === outer.length || outer.endsWith('/')) {
    return true;
  }
  return inner[outer.length] === '/';
}

/**
 * 两组文件键是否重叠（相等或一为另一的目录祖先或同容器成员）。
 * @param a 文件键集合 A
 * @param b 文件键集合 B
 * @returns 存在重叠时为 true
 */
export function toolFilesOverlap(
  a: readonly string[],
  b: readonly string[],
): boolean {
  return a.some((left) => {
    const outer = containerKey(normalizeToolPath(left));
    return b.some((right) => {
      const inner = containerKey(normalizeToolPath(right));
      return isWithin(outer, inner) || isWithin(inner, outer);
    });
  });
}

/**
 * 在 effect 规则已判「需要等待」的前提下，按文件重叠收窄等待范围：
 * 前序与后序都声明了文件键时，仅当文件重叠才等待（不同文件并行）；
 * 任一方文件未知时保守等待。命令类前序恒等待（可能触及任意文件）。
 *
 * @param laterEffect 后序副作用
 * @param laterFiles 后序文件键（undefined 未知）
 * @param earlier 前序调用副作用视图
 * @returns 需要等待时为 true
 */
export function fileOrderWaitsFor(
  laterEffect: ToolEffect,
  laterFiles: readonly string[] | undefined,
  earlier: EarlierToolCallEffect,
): boolean {
  if (earlier.effect === 'exec' || laterEffect === 'exec') {
    return true;
  }
  if (earlier.touchedFiles === undefined || laterFiles === undefined) {
    return true;
  }
  return toolFilesOverlap(laterFiles, earlier.touchedFiles);
}
