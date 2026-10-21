/**
 * toolTrimGuardCore — 预算裁剪工具保护纯核心
 *
 * 保护对象不是「所有文件读取」，而是「裁掉后会造成不可恢复或诱发重复生成/重复读取回路」的结果：
 * 内部引用读取（工具自身产出的 scratch / 工件 / 记忆等）被裁掉后，模型只能重新执行一次工具
 * 才能拿回同一份内容（回路）；多模态图像结果被裁后则完全不可重现。
 *
 * 普通文件读取可按需重读，不纳入保护——否则预算裁剪会失去主要裁剪目标。
 * 匹配器形态：整工具名（该工具全部结果受保护）或谓词（按调用参数判定）。
 */

/** 保护匹配器：整工具名（该工具全部结果受保护）或谓词（按调用参数判定） */
export type ProtectedTrimMatcher =
  | string
  | ((context: { tool: string; args?: Record<string, unknown> }) => boolean);

/** 内部引用 scheme 前缀（工具自身产出/平台内置引用）：裁掉会诱发重复生成或重复读取 */
const INTERNAL_REFERENCE_PREFIXES: readonly string[] = [
  'skill://',
  'local://',
  'artifact://',
  'memory://',
  'rule://',
  'agent://',
  'proc://',
];

/** 读取类工具的路径参数键（不同工具命名不一，逐个尝试） */
const READ_PATH_ARG_KEYS: readonly string[] = ['file_path', 'path', 'filePath', 'target'];

/** 读取类工具名（路径参数可用于判定内部引用） */
const READ_TOOLS: readonly string[] = ['read_file', 'read', 'read_mcp_resource'];

/** 从工具参数中取出读取路径（非读取类工具或无路径参数时返回 undefined） */
export function readPathOfArgs(args: Record<string, unknown> | undefined): string | undefined {
  if (!args) {
  	return undefined;
  }
  for (const key of READ_PATH_ARG_KEYS) {
  	const value = args[key];
  	if (typeof value === 'string' && value.length > 0) {
  		return value;
  	}
  }
  return undefined;
}

/** 判定结果是否为内部引用读取（裁掉会诱发重复生成/重复读取回路） */
export function isInternalReferenceRead(context: {
  tool: string;
  args?: Record<string, unknown>;
}): boolean {
  if (!READ_TOOLS.includes(context.tool)) {
  	return false;
  }
  const path = readPathOfArgs(context.args);
  if (!path) {
  	return false;
  }
  return INTERNAL_REFERENCE_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/**
 * 默认保护清单：
 * - view_image：多模态图像结果，裁剪后不可重现
 * - 内部引用读取：裁掉后只能重新执行一次工具才能取回（回路）
 */
export const DEFAULT_PROTECTED_TRIM_MATCHERS: readonly ProtectedTrimMatcher[] = [
  'view_image',
  isInternalReferenceRead,
];

/** 判定某条工具结果是否受保护（命中任一匹配器即保护） */
export function isProtectedTrimResult(
  matchers: readonly ProtectedTrimMatcher[],
  context: { tool: string; args?: Record<string, unknown> },
): boolean {
  for (const matcher of matchers) {
  	if (typeof matcher === 'string') {
  		if (context.tool === matcher) {
  			return true;
  		}
  		continue;
  	}
  	if (matcher(context)) {
  		return true;
  	}
  }
  return false;
}
