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

// info 渲染单条设置（value/type/default/source/values/description）
export function renderCfgLeaf(settings: LayeredSettings, handle: SettingHandle): string {
  const value = settings.get(handle);
  const lines = [
    `${handle.id}: ${formatSettingValue(handle, value)}`,
    `type: ${handle.type}`,
    `default: ${formatSettingValue(handle, handle.default)}`,
    `source: ${PROVENANCE_LABELS[settings.provenance(handle)]}`,
  ];
  if (handle.type === 'enum' && handle.enumValues.length > 0) {
    lines.push(`values: [${handle.enumValues.join(', ')}]`);
  }
  if (handle.definition.description) {
    lines.push(`description: ${handle.definition.description}`);
  }
  return lines.join('\n');
}

// info 渲染命名空间子树（strip 前缀 + 相对缩进 + 注释）
export function renderCfgTree(
  settings: LayeredSettings,
  members: readonly SettingHandle[],
  path: string,
): { text: string; modified: number } {
  const prefix = path ? `${path}.` : '';
  const lines: string[] = [];
  let modified = 0;
  for (const handle of members) {
    const value = settings.get(handle);
    const valueText = formatSettingValue(handle, value);
    const defaultText = formatSettingValue(handle, handle.default);
    if (valueText !== defaultText) {
      modified += 1;
    }
    const relative = handle.id.startsWith(prefix) ? handle.id.slice(prefix.length) : handle.id;
    const indent = '  '.repeat(Math.max(0, relative.split('.').length - 1));
    const commentParts: string[] = [];
    if (handle.type === 'enum' && handle.enumValues.length > 0) {
      commentParts.push(handle.enumValues.join('|'));
    }
    if (valueText !== defaultText) {
      commentParts.push(`default ${defaultText}`);
    }
    if (handle.definition.description) {
      commentParts.push(firstSentence(handle.definition.description));
    }
    const comment = commentParts.join(' · ');
    const truncated = comment.length > TREE_COMMENT_MAX_CHARS ? `${comment.slice(0, TREE_COMMENT_MAX_CHARS)}…` : comment;
    const suffix = truncated ? `  # ${truncated}` : '';
    lines.push(`${indent}${relative}: ${valueText}${suffix}`);
  }
  return { text: lines.join('\n'), modified };
}
