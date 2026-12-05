/**
 * ttsrToolScopeCore — 工具细粒度作用域（工具名 + 文件路径 glob）纯核心
 *
 * 口径：
 * - glob 支持 `**`（跨目录）、`*`（段内任意）、`?`（单字符）与 `{a,b}` 枚举；
 * - 路径按正斜杠归一，整路径不命中时回退 basename（覆盖 `*.ts` 落在子目录的情况）；
 * - 工具名缺省表示不限工具；路径 glob 缺省表示不限路径。
 */
import type { CompiledTtsrStreamToolScope } from './ttsrRuleTypes';

/** 正则元字符转义（glob 字面部分使用） */
function escapeRegexChar(char: string): string {
  return /[.+^$()|[\]\\]/.test(char) ? `\\${char}` : char;
}

/** 枚举花括号展开为正则分支（仅处理一层 `{a,b}`） */
function expandBraces(pattern: string): string {
  const open = pattern.indexOf('{');
  if (open === -1) {
    return globToRegexSource(pattern);
  }
  const close = pattern.indexOf('}', open + 1);
  if (close === -1) {
    return globToRegexSource(pattern);
  }
  const prefix = pattern.slice(0, open);
  const suffix = pattern.slice(close + 1);
  const branches = pattern
    .slice(open + 1, close)
    .split(',')
    .map((branch) => branch.trim())
    .filter((branch) => branch.length > 0);
  if (branches.length === 0) {
    return globToRegexSource(pattern);
  }
  return branches.map((branch) => `${prefix}${branch}${suffix}`).map(globToRegexSource).join('|');
}

/** glob 原文转正则源（不含锚点） */
function globToRegexSource(pattern: string): string {
  let out = '';
  let index = 0;
  while (index < pattern.length) {
    const char = pattern[index];
    if (char === '*' && pattern[index + 1] === '*') {
      // info `**/` 匹配零或多级目录；裸 `**` 匹配任意串
      if (pattern[index + 2] === '/') {
        out += '(?:.*/)?';
        index += 3;
      } else {
        out += '.*';
        index += 2;
      }
      continue;
    }
    if (char === '*') {
      out += '[^/]*';
      index += 1;
      continue;
    }
    if (char === '?') {
      out += '[^/]';
      index += 1;
      continue;
    }
    if (char === '{') {
      // info 枚举分支整体转正则后直接并入
      const close = pattern.indexOf('}', index + 1);
      if (close !== -1) {
        const branches = pattern
          .slice(index + 1, close)
          .split(',')
          .map((branch) => branch.trim())
          .filter((branch) => branch.length > 0);
        if (branches.length > 0) {
          out += `(?:${branches.map(globToRegexSource).join('|')})`;
          index = close + 1;
          continue;
        }
      }
      out += '\\{';
      index += 1;
      continue;
    }
    out += escapeRegexChar(char);
    index += 1;
  }
  return out;
}

/**
 * 编译文件路径 glob 为正则（非法模式返回 null）。
 * @param pattern glob 原文
 * @returns 编译正则；非法返回 null
 */
export function compileStreamPathGlob(pattern: string): RegExp | null {
  const trimmed = pattern.trim();
  if (trimmed.length === 0) {
    return null;
  }
  try {
    const source = trimmed.includes('{') ? expandBraces(trimmed) : globToRegexSource(trimmed);
    return new RegExp(`^(?:${source})$`, 'i');
  } catch {
    return null;
  }
}

/** 路径 glob 是否命中候选文件（整路径优先，未命中回退 basename） */
export function matchesStreamPathGlob(glob: RegExp, filePath: string | undefined): boolean {
  if (!filePath) {
    return false;
  }
  const normalized = filePath.replaceAll('\\', '/');
  if (glob.test(normalized)) {
    return true;
  }
  const slashIndex = normalized.lastIndexOf('/');
  const basename = slashIndex === -1 ? normalized : normalized.slice(slashIndex + 1);
  return basename !== normalized && glob.test(basename);
}

/**
 * 判定工具细粒度作用域是否放行当前工具流。
 * 作用域为空表示不限制；路径 glob 存在但当前无文件路径时不放行（待工具调用落定时补判）。
 * @param scopes 已编译作用域
 * @param toolName 当前工具名
 * @param filePath 当前工具目标文件
 * @returns 是否放行
 */
export function toolScopesAllow(
  scopes: readonly CompiledTtsrStreamToolScope[],
  toolName: string | undefined,
  filePath: string | undefined,
): boolean {
  if (scopes.length === 0) {
    return true;
  }
  const normalizedTool = toolName?.trim().toLowerCase();
  for (const scope of scopes) {
    if (scope.tool && scope.tool !== normalizedTool) {
      continue;
    }
    if (scope.glob) {
      if (!scope.pathGlob || !matchesStreamPathGlob(scope.pathGlob, filePath)) {
        continue;
      }
    }
    return true;
  }
  return false;
}
