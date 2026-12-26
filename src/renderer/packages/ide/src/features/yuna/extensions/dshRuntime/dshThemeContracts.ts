/**
 * dshThemeContracts — DSH 客户端主题服务的契约类型与内置主题常量。
 *
 * 提供 DSH 客户端主题服务的契约类型：主题定义、不可变快照、令牌覆盖层与服务方法面；
 * 内置 light/dark 以空令牌表达（呈现由宿主自身调色板负责）。
 */
import type { DshThemeColorScheme } from './dshThemeHostApply';

export type { DshThemeColorScheme };

/** 主题定义（插件 register 入参） */
export interface DshThemeDefinition {
  /** 主题 id（唯一；`system` 为偏好而非可注册 id） */
  id: string;
  /** 主题配色方案 */
  colorScheme: DshThemeColorScheme;
  /** 主题令牌表（`--dsw-*` → CSS 值） */
  tokens: Readonly<Record<string, string>>;
}

/** 主题快照（getTheme 返回；变更前引用稳定） */
export interface DshThemeSnapshot {
  /** 当前偏好：`system`、`light`、`dark` 或已注册主题 id */
  preference: string;
  /** 当前生效主题 */
  active: DshThemeDefinition;
  /** 当前注册表（含内置 light/dark） */
  themes: readonly DshThemeDefinition[];
  /** 每次变更自增的版本号 */
  revision: number;
  /** 内容字号（像素）：官方布局主题呈现器消费 */
  fontSizes: Readonly<Record<'text' | 'code' | 'terminal', number>>;
  /** 字体族（CSS font-family）：官方布局主题呈现器消费 */
  fontFamilies: Readonly<Record<'text' | 'code' | 'terminal', string>>;
}

/** 令牌覆盖层的单令牌取值（按明暗各一份） */
export interface DshThemeTokenOverride {
  /** 亮色取值 */
  light: string;
  /** 暗色取值 */
  dark: string;
}

/** 令牌目录条目（exportInspectTokens 返回项） */
export interface DshThemeTokenInspection {
  /** 令牌名 */
  name: string;
  /** 说明 */
  description: string;
  /** 值类型 */
  valueType: string;
  /** 是否要求明暗成对 */
  requiresLightAndDark: boolean;
  /** CSS 变量名 */
  cssVariable?: string;
}

/** 主题服务（ctx.theme 消费面） */
export interface DshThemeService {
  /** 读取当前不可变快照 */
  getTheme(): DshThemeSnapshot;
  /** 导出当前令牌目录 */
  exportInspectTokens(): DshThemeTokenInspection[];
  /** 切换偏好（未知 id 抛错） */
  setTheme(id: string): void;
  /** 注册主题（重复 id 或 `system` 抛错），返回注销函数 */
  register(definition: DshThemeDefinition): () => void;
  /** 叠加令牌覆盖层（按 source 单层替换），返回移除函数 */
  overrideTokens(source: string, tokens: Record<string, DshThemeTokenOverride>): () => void;
}

/** 默认偏好（交还宿主自身外观设置） */
export const DEFAULT_THEME_PREFERENCE = 'system';

/** 内置亮色主题（空令牌：由宿主调色板呈现） */
export const BUILTIN_LIGHT_THEME: DshThemeDefinition = Object.freeze({
  id: 'light',
  colorScheme: 'light',
  tokens: Object.freeze({}),
});

/** 内置暗色主题（空令牌：由宿主调色板呈现） */
export const BUILTIN_DARK_THEME: DshThemeDefinition = Object.freeze({
  id: 'dark',
  colorScheme: 'dark',
  tokens: Object.freeze({}),
});

/**
 * 校验覆盖层令牌（单值为字符串时抛出教学错误；明暗对拷贝隔离调用方变更）
 *
 * @param source 覆盖层来源标识
 * @param tokens 调用方传入的覆盖表
 * @returns 防御性拷贝后的覆盖表
 */
export function normalizeThemeOverrides(
  source: string,
  tokens: Record<string, DshThemeTokenOverride>,
): Record<string, DshThemeTokenOverride> {
  const validated: Record<string, DshThemeTokenOverride> = {};
  for (const [name, value] of Object.entries(tokens ?? {})) {
    if (typeof value === 'string') {
      throw new TypeError(
        `theme override "${name}" from "${source}" is a bare string — pass a { light, dark } pair`,
      );
    }
    if (
      !value
      || typeof value !== 'object'
      || typeof value.light !== 'string'
      || typeof value.dark !== 'string'
    ) {
      throw new TypeError(
        `theme override "${name}" from "${source}" must map to a { light, dark } pair of strings`,
      );
    }
    validated[name] = { light: value.light, dark: value.dark };
  }
  return validated;
}

/** 读取系统明暗偏好（无 matchMedia 环境回落亮色） */
export function prefersDarkScheme(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}
