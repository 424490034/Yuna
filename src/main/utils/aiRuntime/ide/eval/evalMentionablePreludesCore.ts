// eval 可提及 prelude：由 prompt 中的 help://eval/<name> 提及在会话内开启（不落盘）

// 一个可由提及开启的 prelude
export interface EvalMentionablePrelude {
  // 名称，同时作为 help://eval/<name> 的末段
  readonly name: string;
  // 面板标题
  readonly label: string;
  // 面板描述
  readonly description: string;
}

// 桌面控制 prelude（截屏/鼠标/键盘）
export const COMPUTER_PRELUDE: EvalMentionablePrelude = {
  name: 'computer',
  label: 'Computer use',
  description: '本机桌面控制：截屏、鼠标与键盘操作',
};

// 浏览器自动化 prelude
export const BROWSER_PRELUDE: EvalMentionablePrelude = {
  name: 'browser',
  label: 'Browser',
  description: '脚本化浏览器自动化',
};

// 全部可提及 prelude，按面板顺序
export const EVAL_MENTIONABLE_PRELUDES: readonly EvalMentionablePrelude[] = [
  COMPUTER_PRELUDE,
  BROWSER_PRELUDE,
];

// 生成 prelude 的 help:// 提及 URL
export function evalPreludeMentionUrl(name: string): string {
  return `help://eval/${name.trim()}`;
}

// 按 URL 反查可提及 prelude，未命中返回 undefined
export function mentionedEvalPrelude(url: string): EvalMentionablePrelude | undefined {
  const trimmed = url.trim();
  return EVAL_MENTIONABLE_PRELUDES.find(
    (prelude) => evalPreludeMentionUrl(prelude.name) === trimmed,
  );
}

// 转义正则字面量
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// 判断文本是否含某个提及 URL（不把更长的名字当成命中）
function containsMention(text: string, url: string): boolean {
  return new RegExp(`${escapeRegExp(url)}(?![\\w-])`, 'i').test(text);
}

// 从文本收集命中的可提及 prelude（去重保序）
export function collectMentionedEvalPreludes(text: string): EvalMentionablePrelude[] {
  const found: EvalMentionablePrelude[] = [];
  const seen = new Set<string>();
  for (const prelude of EVAL_MENTIONABLE_PRELUDES) {
    if (seen.has(prelude.name)) {
      continue;
    }
    if (containsMention(text, evalPreludeMentionUrl(prelude.name))) {
      seen.add(prelude.name);
      found.push(prelude);
    }
  }
  return found;
}

// 会话级 prelude 覆盖：仅内存态，永不持久化
export interface EvalPreludeSessionOverrides {
  // 读取指定 prelude 是否被会话开启
  isEnabled: (name: string) => boolean;
  // 写入会话覆盖
  set: (name: string, on: boolean) => void;
  // 清空全部覆盖
  clear: () => void;
  // 导出覆盖快照
  snapshot: () => Record<string, boolean>;
  // 列出已开启且仍可用的 prelude 名称
  enabledNames: (available: readonly string[]) => string[];
}

// 创建内存态会话覆盖
export function createEvalPreludeSessionOverrides(): EvalPreludeSessionOverrides {
  // 覆盖映射
  const overrides = new Map<string, boolean>();
  return {
    isEnabled: (name) => overrides.get(name.trim()) === true,
    set: (name, on) => {
      const key = name.trim();
      if (!key) {
        return;
      }
      // 仅记录显式开启；关闭即移除覆盖，保持快照只含启用项
      if (on) {
        overrides.set(key, true);
      } else {
        overrides.delete(key);
      }
    },
    clear: () => overrides.clear(),
    snapshot: () => Object.fromEntries(overrides),
    enabledNames: (available) =>
      available.filter((name) => overrides.get(name.trim()) === true),
  };
}

// 切换单个 prelude 的会话开关
export interface SwitchEvalPreludeOptions {
  // 会话覆盖存储
  overrides: EvalPreludeSessionOverrides;
  // prelude 名称
  name: string;
  // 目标开关
  on: boolean;
  // 可用性判定（例如当前会话是否具备 eval）
  isAvailable: (name: string) => boolean;
}

// 切换 prelude：开启但不可用时回滚，返回是否生效
export function switchEvalPrelude(options: SwitchEvalPreludeOptions): boolean {
  const { overrides, name, on, isAvailable } = options;
  const previous = overrides.isEnabled(name);
  overrides.set(name, on);
  if (!on || isAvailable(name)) {
    return true;
  }
  overrides.set(name, previous);
  return false;
}

// 应用 prompt 中的提及选项
export interface ApplyMentionedPreludesOptions {
  // 用户 prompt 文本
  text: string;
  // 会话覆盖存储
  overrides: EvalPreludeSessionOverrides;
  // 可用性判定
  isAvailable: (name: string) => boolean;
}

// 提及应用结果
export interface ApplyMentionedPreludesResult {
  // 已开启的 prelude
  enabled: string[];
  // 提及但不可用（已回滚）的 prelude
  rejected: string[];
}

// 按 prompt 提及开启对应 prelude，不可用者回滚
export function applyEvalPreludeMentions(
  options: ApplyMentionedPreludesOptions,
): ApplyMentionedPreludesResult {
  const enabled: string[] = [];
  const rejected: string[] = [];
  for (const prelude of collectMentionedEvalPreludes(options.text)) {
    const switched = switchEvalPrelude({
      overrides: options.overrides,
      name: prelude.name,
      on: true,
      isAvailable: options.isAvailable,
    });
    if (switched) {
      enabled.push(prelude.name);
    } else {
      rejected.push(prelude.name);
    }
  }
  return { enabled, rejected };
}

// 判定 prelude 是否启用：可提及 prelude 仅按会话覆盖开启，其余缺省启用
export function isEvalPreludeEnabled(
  name: string,
  overrides: EvalPreludeSessionOverrides,
): boolean {
  const trimmed = name.trim();
  const mentionable = mentionedEvalPrelude(evalPreludeMentionUrl(trimmed));
  return mentionable ? overrides.isEnabled(trimmed) : true;
}

// 计算会话内最终启用的 prelude 名称
export interface ResolveEnabledPreludeNamesOptions {
  // 可用绑定名称
  availableNames: readonly string[];
  // 用户 prompt 文本；缺省表示全部启用
  mentionText?: string;
  // 显式指定（优先于提及解析）
  explicitNames?: readonly string[];
  // 提及开启时的可用性判定
  isAvailable?: (name: string) => boolean;
}

// 解析最终启用的 prelude 名称：显式优先，其次按提及开启可提及 prelude
export function resolveEnabledPreludeNames(
  options: ResolveEnabledPreludeNamesOptions,
): string[] {
  if (options.explicitNames) {
    return [...options.explicitNames];
  }
  if (options.mentionText === undefined) {
    return [...options.availableNames];
  }
  const overrides = createEvalPreludeSessionOverrides();
  const availableSet = new Set(options.availableNames.map((name) => name.trim()));
  applyEvalPreludeMentions({
    text: options.mentionText,
    overrides,
    isAvailable: (name) =>
      availableSet.has(name.trim()) && (options.isAvailable?.(name) ?? true),
  });
  return options.availableNames.filter((name) => isEvalPreludeEnabled(name, overrides));
}
