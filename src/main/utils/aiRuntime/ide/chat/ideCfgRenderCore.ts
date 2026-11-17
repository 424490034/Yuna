// info cfg 读渲染：命名空间解析 + 树/单条渲染 + 脱敏
import { allSettings, formatSettingValue, type SettingHandle } from '../settings/settingsRegistryCore';
import type { LayeredSettings, SettingLayer } from '../settings/layeredSettingsCore';

// info 来源层人类可读标签
const PROVENANCE_LABELS: Record<SettingLayer, string> = {
  env: 'environment variable',
  runtime: 'session override',
  overlay: '--config overlay',
  project: 'project config',
  global: 'global config',
  default: 'default',
};

// info 树注释最大字符数（超出截断加省略号）
const TREE_COMMENT_MAX_CHARS = 120;

// info 结构化深比较（递归；对象键序不敏感，供 modified 统计与写「值未变」判定复用）
export function cfgDeepEqual(a: unknown, b: unknown): boolean {
  // info 原始值直接判定（NaN 视为相等）
  if (Object.is(a, b)) {
    return true;
  }
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    return false;
  }
  // info 数组：长度与逐项深比较
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    return a.every((item, index) => cfgDeepEqual(item, b[index]));
  }
  // info 记录：键集一致且各键深比较（键序不敏感）
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) {
    return false;
  }
  return leftKeys.every(
    (key) => Object.prototype.hasOwnProperty.call(right, key) && cfgDeepEqual(left[key], right[key]),
  );
}

// info 来源层 → 人类可读标签（审批卡 shadowedBy 与写结果 provenance 文案共用）
export function cfgProvenanceLabel(layer: SettingLayer): string {
  return PROVENANCE_LABELS[layer];
}

// info 解析结果：路径 + 叶子 + 命名空间成员
export interface CfgResolvedSegments {
  // info 规范大小写路径
  path: string;
  // info 命中的单条设置（完整 id 时）
  leaf?: SettingHandle;
  // info 命名空间成员（前缀匹配）
  members: SettingHandle[];
}

// info 描述首句（取到第一个句末标点）
function firstSentence(text: string): string {
  const match = /^.*?[.!?](?=\s|$)/.exec(text);
  return (match?.[0] ?? text).trim();
}

// info 模糊建议（子串匹配，最多 8 条）
function fuzzyCandidates(query: string): string[] {
  const lower = query.toLowerCase();
  return allSettings()
    .map((setting) => setting.id)
    .filter((id) => id.toLowerCase().includes(lower) || lower.includes(id.toLowerCase()))
    .slice(0, 8);
}

// info 解析 cfg 段：空 = 全树；完整 id = 单条；否则命名空间
export function resolveCfgSegments(segments: readonly string[]): CfgResolvedSegments {
  if (segments.length === 0) {
    return { path: '', members: [...allSettings()] };
  }
  const lower = segments.join('.').toLowerCase();
  const leaf = allSettings().find((candidate) => candidate.id.toLowerCase() === lower);
  const members = allSettings().filter((candidate) => candidate.id.toLowerCase().startsWith(`${lower}.`));
  const path = leaf?.id ?? members[0]?.id.slice(0, lower.length);
  if (path === undefined) {
    const similar = fuzzyCandidates(segments.join('.'));
    const hint = similar.length > 0 ? `\nSimilar: ${similar.join(', ')}` : '';
    throw new Error(`Unknown setting: ${segments.join('.')}${hint}\nRead cfg:// for the full tree.`);
  }
  return { path, leaf, members };
}

// info 项目层/路径作用域覆盖值（高于全局层时用于单条渲染）
export interface CfgEffectiveValue {
  // info 生效值
  readonly value: unknown;
  // info 来源标签
  readonly label: string;
}

// info 单条渲染选项（value 用于命令值解析后的展示值，label 用于作用域来源标签）
export interface RenderCfgLeafOptions {
  // info 已解析的展示值（缺省读当前生效值）
  value?: unknown;
  // info 来源标签（缺省取会话配置来源）
  label?: string;
}

// info 渲染单条设置（value/type/default/source/values/description）
export function renderCfgLeaf(
  settings: LayeredSettings,
  handle: SettingHandle,
  options: RenderCfgLeafOptions = {},
): string {
  const value = Object.prototype.hasOwnProperty.call(options, 'value') ? options.value : settings.get(handle);
  const sourceLabel = options.label ?? PROVENANCE_LABELS[settings.provenance(handle)];
  const lines = [
    `${handle.id}: ${formatSettingValue(handle, value)}`,
    `type: ${handle.type}`,
    `default: ${formatSettingValue(handle, handle.default)}`,
    `source: ${sourceLabel}`,
  ];
  if (handle.type === 'enum' && handle.enumValues.length > 0) {
    lines.push(`values: [${handle.enumValues.join(', ')}]`);
  }
  if (handle.definition.description) {
    lines.push(`description: ${handle.definition.description}`);
  }
  return lines.join('\n');
}

// info 树行注释（enum 值 | 非默认 default 提示 | 描述首句；空注释返回空串）
function treeComment(handle: SettingHandle, value: unknown): string {
  const commentParts: string[] = [];
  if (handle.type === 'enum' && handle.enumValues.length > 0) {
    commentParts.push(handle.enumValues.join('|'));
  }
  // info 深比较判定非默认（格式化字符串比较会误报键序差异）
  if (!cfgDeepEqual(value, handle.default)) {
    commentParts.push(`default ${formatSettingValue(handle, handle.default)}`);
  }
  if (handle.definition.description) {
    commentParts.push(firstSentence(handle.definition.description));
  }
  const comment = commentParts.join(' · ');
  if (!comment) {
    return '';
  }
  const truncated = comment.length > TREE_COMMENT_MAX_CHARS ? `${comment.slice(0, TREE_COMMENT_MAX_CHARS)}…` : comment;
  return `  # ${truncated}`;
}

// info 渲染命名空间子树（strip 前缀 + 中间命名空间头行 + 相对缩进 + 注释）
export function renderCfgTree(
  settings: LayeredSettings,
  members: readonly SettingHandle[],
  path: string,
): { text: string; modified: number } {
  // info 按 id 排序：同层命名空间成员连续，头行只输出一次
  const sorted = [...members].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const strip = path ? path.length + 1 : 0;
  const lines: string[] = [];
  let modified = 0;
  // info 已展开命名空间栈（跟踪当前输出深度，跨成员复用头行）
  const opened: string[] = [];
  for (const handle of sorted) {
    // info 相对路径段（剥除请求前缀）
    const segments = handle.id.slice(strip).split('.');
    // info 与已展开栈的公共前缀深度：更深差异的命名空间行需先闭合
    let shared = 0;
    while (shared < opened.length && shared < segments.length - 1 && opened[shared] === segments[shared]) {
      shared += 1;
    }
    opened.length = shared;
    // info 输出中间命名空间头行（仅非叶子段）
    for (let depth = shared; depth < segments.length - 1; depth += 1) {
      lines.push(`${'  '.repeat(depth)}${segments[depth]}:`);
      opened.push(segments[depth] as string);
    }
    const value = settings.get(handle);
    // info 深比较统计非默认条目
    if (!cfgDeepEqual(value, handle.default)) {
      modified += 1;
    }
    const indent = '  '.repeat(segments.length - 1);
    const relative = segments.at(-1) ?? handle.id;
    lines.push(`${indent}${relative}: ${formatSettingValue(handle, value)}${treeComment(handle, value)}`);
  }
  return { text: lines.join('\n'), modified };
}
