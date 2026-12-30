/**
 * toolCallSafetyCore — 工具调用安全语义与文件键解析纯核心。
 *
 * 负责按解析后的参数求值副作用、提取并归一文件键；任何无法确认的分类都
 * 返回保守结果，由调度器串行处理。
 */
import path from 'node:path';
import { extractEditInputPaths } from '../../../../../shared/ide/editInputPathCore';
import {
  normalizeToolPath,
  resolveToolEffect,
  type ToolEffect,
} from './toolEffectCore';

/** 工具可声明的安全元数据：静态或按入参求值的副作用 + 可选文件键提取器 */
export interface IdeToolSafetyMetadata {
  /** 副作用类别；函数返回非法值或抛错时由调度器按 exec 处理 */
  readonly effect?: ToolEffect | ((input: unknown) => ToolEffect | undefined);
  /** 文件键提取器；返回 undefined 表示无法确认目标文件 */
  readonly touchedFiles?: (input: unknown) => readonly string[] | undefined;
}

/** 带安全元数据的工具对象形状（其余字段原样保留） */
export type EffectAwareTool = {
  /** 原工具执行函数 */
  execute?: unknown;
} & IdeToolSafetyMetadata;

/** 合法副作用类别集合 */
const TOOL_EFFECTS: ReadonlySet<string> = new Set(['read', 'write', 'exec']);

/** 单路径工具的入参字段优先级（不同工具沿用各自 schema 的字段名） */
const SINGLE_PATH_FIELDS: Readonly<Record<string, readonly string[]>> = {
  read: ['file_path', 'path', 'relPath'],
  read_file: ['path', 'file_path', 'relPath'],
  view_image: ['path', 'file_path'],
  list_dir: ['path', 'file_path'],
  write: ['file_path', 'path', 'relPath'],
  write_file: ['relPath', 'path', 'file_path'],
  edit: ['file_path', 'path', 'relPath'],
  edit_file: ['relPath', 'path', 'file_path'],
  ast_edit: ['path', 'file_path', 'relPath'],
  delete_path: ['path'],
  create_directory: ['path'],
  str_replace_editor: ['path', 'file_path'],
};

/** 双路径工具的入参字段（移动/复制同时登记源和目标） */
const PAIR_PATH_FIELDS: Readonly<Record<string, readonly string[]>> = {
  move_path: ['from', 'to'],
  copy_path: ['from', 'to'],
};

/** 以 patch 文本提交多文件改动的工具及其入参字段 */
const PATCH_INPUT_FIELDS: Readonly<Record<string, readonly string[]>> = {
  edit: ['input'],
  apply_patch: ['input', 'patch'],
};

/** 搜索类工具的可选路径字段 */
const SEARCH_PATH_FIELDS: readonly string[] = ['path'];

/** 补丁内移动目头（apply_patch 的 `*** Move to:`） */
const PATCH_MOVE_HEADER = /^\*{3}[ \t]+Move[ \t]+to[ \t]*:[ \t]*(.+?)\s*$/i;

/** 判定任意值是否为合法副作用类别 */
function isToolEffect(value: unknown): value is ToolEffect {
  return typeof value === 'string' && TOOL_EFFECTS.has(value);
}

/**
 * 解析一次调用的副作用类别。
 * 显式声明（含函数声明）出现异常或返回非法值时一律按 exec 处理，不再回退名称。
 * @param name 工具名
 * @param declared 工具自带声明
 * @param input 已解析、可能经外层改写的入参
 * @returns 调度使用的副作用类别
 */
export function resolveCallEffect(
  name: string,
  declared?: IdeToolSafetyMetadata['effect'],
  input?: unknown,
): ToolEffect {
  if (declared === undefined) {
    return resolveToolEffect(name);
  }
  if (typeof declared === 'function') {
    try {
      const effect = declared(input);
      return isToolEffect(effect) ? effect : 'exec';
    } catch {
      return 'exec';
    }
  }
  return isToolEffect(declared) ? declared : 'exec';
}

/** 读取对象入参中首个非空字符串字段 */
function readStringField(input: unknown, field: string): string | undefined {
  if (input === null || typeof input !== 'object') return undefined;
  const value = (input as Record<string, unknown>)[field];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
}

/** 读取指定字段列表中的首个非空路径并去重 */
function readPathFields(input: unknown, fields: readonly string[]): string[] {
  const seen: Set<string> = new Set();
  const paths: string[] = [];
  for (const field of fields) {
    const value = readStringField(input, field);
    if (value !== undefined && !seen.has(value)) {
      seen.add(value);
      paths.push(value);
    }
  }
  return paths;
}

/** 从补丁类输入文本中提取全部目标路径，解析失败返回空数组 */
function readPatchPaths(input: unknown, fields: readonly string[]): string[] {
  for (const field of fields) {
    const value = readStringField(input, field);
    if (value === undefined) continue;
    try {
      const paths = extractEditInputPaths(value);
      const seen = new Set(paths);
      for (const rawLine of value.split('\n')) {
        const line = rawLine.endsWith('\r') ? rawLine.slice(0, -1) : rawLine;
        const match = PATCH_MOVE_HEADER.exec(line);
        const target = match?.[1]?.trim();
        if (target !== undefined && target !== '' && !seen.has(target)) {
          seen.add(target);
          paths.push(target);
        }
      }
      if (paths.length > 0) return paths;
    } catch {
      return [];
    }
  }
  return [];
}

/**
 * 按工具名和入参提取可能触达的文件键；无法确认时返回 undefined。
 * 搜索类工具未提供路径时以工作区根作为范围键，覆盖整个工作区。
 * @param name 工具名
 * @param input 已解析入参
 * @param workspaceRoot 当前工作区根（用于无路径搜索的作用域）
 * @returns 路径列表；未知返回 undefined
 */
export function resolveToolTouchedFiles(
  name: string,
  input: unknown,
  workspaceRoot?: string,
): readonly string[] | undefined {
  const pairFields = PAIR_PATH_FIELDS[name];
  if (pairFields !== undefined) {
    const paths = readPathFields(input, pairFields);
    return paths.length > 0 ? paths : undefined;
  }
  const singleFields = SINGLE_PATH_FIELDS[name];
  if (singleFields !== undefined) {
    const paths = readPathFields(input, singleFields);
    const patchFields = PATCH_INPUT_FIELDS[name];
    if (patchFields !== undefined) {
      const patchPaths = readPatchPaths(input, patchFields);
      for (const patchPath of patchPaths) {
        if (!paths.includes(patchPath)) paths.push(patchPath);
      }
    }
    return paths.length > 0 ? paths : undefined;
  }
  const patchFields = PATCH_INPUT_FIELDS[name];
  if (patchFields !== undefined) {
    const paths = readPatchPaths(input, patchFields);
    return paths.length > 0 ? paths : undefined;
  }
  if (name === 'glob' || name === 'grep' || name === 'find') {
    const pathValue = readPathFields(input, SEARCH_PATH_FIELDS)[0];
    if (pathValue !== undefined) {
      return pathValue.includes(',') || /[*?]/.test(pathValue)
        ? undefined
        : [pathValue];
    }
    return workspaceRoot ? [workspaceRoot] : undefined;
  }
  return undefined;
}

/**
 * 将本地路径归一为绝对斜杠路径；内部 URL/归档成员保持原样，便于稳定比较。
 * @param rawPath 原始路径或内部 URL
 * @param workspaceRoot 工作区根；缺省时只做斜杠与 ./ 归一
 * @returns 归一后的文件键；空串原样返回
 */
export function canonicalizeToolFileKey(rawPath: string, workspaceRoot?: string): string {
  const normalized = normalizeToolPath(rawPath);
  if (normalized === '') return '';
  if (normalized.startsWith('conflict://') || normalized.includes(':conflict://')) {
    return '';
  }
  const urlLike = /^[A-Za-z][A-Za-z\d+.-]*:\/\//.test(normalized);
  if (urlLike) {
    return normalized;
  }
  const withoutSelector = normalized.endsWith(':conflicts')
    ? normalized.slice(0, -':conflicts'.length)
    : normalized;
  const queryIndex = withoutSelector.indexOf('?');
  const withoutQuery = queryIndex >= 0 ? withoutSelector.slice(0, queryIndex) : withoutSelector;
  if (withoutQuery === '') return '';
  const resolved = path.isAbsolute(withoutQuery)
    ? path.normalize(withoutQuery)
    : workspaceRoot
      ? path.resolve(workspaceRoot, withoutQuery)
      : withoutQuery;
  return resolved
    .replace(/\\/g, '/')
    .replace(/^([a-z]):/, (_match, drive: string) => `${drive.toUpperCase()}:`)
    .toLowerCase();
}

/**
 * 把安全元数据附着到工具对象，保持原对象、schema 和其他字段不变。
 * @param tool 原工具对象
 * @param metadata 安全声明
 * @returns 带元数据的新对象
 */
export function withToolSafety<T extends object>(
  tool: T,
  metadata: IdeToolSafetyMetadata,
): T & IdeToolSafetyMetadata {
  return { ...tool, ...metadata };
}

/**
 * 将 MCP 只读注解换算为调度副作用；仅显式 readOnlyHint=true 视为只读。
 * @param annotations MCP 工具注解子集
 * @param options.requiresApproval 该工具调用前是否必须走交互审批门
 * @returns read 或 exec；需要审批时按 exec 串行，避免多个审批窗并发竞争
 */
export function resolveMcpToolEffect(
  annotations?: { readonly readOnlyHint?: boolean },
  options?: { readonly requiresApproval?: boolean },
): ToolEffect {
  if (options?.requiresApproval === true) {
    return 'exec';
  }
  return annotations?.readOnlyHint === true ? 'read' : 'exec';
}
