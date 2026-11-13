// info 路径作用域匹配：跨平台归一、前缀命中与就近排序
import type { SettingsPathScope } from './settingsScopeTypes';

// info 作用域匹配结果
export interface SettingsScopeMatch {
  // info 命中的作用域
  readonly scope: SettingsPathScope;
  // info 命中的最长前缀长度（用于就近排序）
  readonly prefixLength: number;
}

// info 归一化路径：统一分隔符、按平台折叠大小写、去除尾分隔符
export function normalizeScopePath(input: string, platform: NodeJS.Platform): string {
  // info 反斜杠统一为正斜杠并折叠重复分隔符
  const unified = input.replaceAll('\\', '/').replace(/\/{2,}/g, '/');
  // info Windows 路径大小写不敏感
  const cased = platform === 'win32' ? unified.toLowerCase() : unified;
  // info 去掉尾部斜杠（根路径保留）
  const trimmed = cased.length > 1 ? cased.replace(/\/+$/, '') : cased;
  return trimmed === '' ? '/' : trimmed;
}

// info 判定工作目录是否位于前缀目录内（相等或子目录）
export function pathMatchesPrefix(input: {
  // info 工作目录
  cwd: string;
  // info 前缀目录
  prefix: string;
  // info 平台
  platform: NodeJS.Platform;
}): boolean {
  const cwd = normalizeScopePath(input.cwd, input.platform);
  const prefix = normalizeScopePath(input.prefix, input.platform);
  if (cwd === prefix) {
    return true;
  }
  if (!cwd.startsWith(prefix)) {
    return false;
  }
  // info 前缀结束后必须是分隔符，避免 /ws 命中 /ws-other
  return prefix.endsWith('/') || cwd.charAt(prefix.length) === '/';
}

// info 选出命中作用域并按前缀长度从宽到窄排序（同长保持声明顺序）
export function selectMatchingPathScopes(input: {
  // info 待筛选作用域
  scopes: readonly SettingsPathScope[];
  // info 工作目录
  cwd: string;
  // info 平台
  platform: NodeJS.Platform;
}): SettingsScopeMatch[] {
  const matches: SettingsScopeMatch[] = [];
  for (const scope of input.scopes) {
    let longest = -1;
    for (const prefix of scope.paths) {
      if (pathMatchesPrefix({ cwd: input.cwd, prefix, platform: input.platform })) {
        longest = Math.max(longest, normalizeScopePath(prefix, input.platform).length);
      }
    }
    if (longest >= 0) {
      matches.push({ scope, prefixLength: longest });
    }
  }
  return matches.sort((left, right) => left.prefixLength - right.prefixLength);
}
