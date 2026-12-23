/**
 * 模型提及修饰后缀纯逻辑。
 * 处理 `@model:<selector>[:effort][:speed]` 的两种顺序：解析、规范化拼装、
 * 从右向左剥离后缀，以及子代理派发选择器（丢弃 speed）。
 * 无宿主依赖，便于单测。
 */

/** 提及 effort 后缀取值（auto 表示清除显式档位） */
export const MENTION_EFFORTS = ['auto', 'low', 'medium', 'high', 'max'] as const;

/** 提及 effort 类型 */
export type MentionEffort = (typeof MENTION_EFFORTS)[number];

/** 提及 speed 后缀取值 */
export const MENTION_SPEEDS = ['fast', 'ultrafast', 'slow', 'std'] as const;

/** 提及 speed 类型 */
export type MentionSpeed = (typeof MENTION_SPEEDS)[number];

/** 提及修饰（effort / speed 均可缺省） */
export interface MentionModifiers {
  /** 思考档位（auto 归一为缺省） */
  effort?: MentionEffort;
  /** 服务等级速度后缀 */
  speed?: MentionSpeed;
}

/** 单段修饰解析结果：effort 与 speed 词表不重叠，effort 优先 */
export type MentionModifier =
  | { kind: 'effort'; effort?: MentionEffort }
  | { kind: 'speed'; speed: MentionSpeed };

/** 解析 speed：精确匹配或两字符以上无歧义前缀 */
export function parseMentionSpeed(value: string): MentionSpeed | undefined {
  const trimmed = value.trim();
  const exact = MENTION_SPEEDS.find((speed) => speed === trimmed);
  if (exact || trimmed.length < 2) return exact;
  const matches = MENTION_SPEEDS.filter((speed) => speed.startsWith(trimmed));
  return matches.length === 1 ? matches[0] : undefined;
}

/** 解析单段 `:<segment>`：auto/effort 优先，speed 兜底 */
export function parseMentionModifier(segment: string): MentionModifier | undefined {
  const trimmed = segment.trim();
  if (!trimmed) return undefined;
  if (trimmed === 'auto') return { kind: 'effort' };
  const effort = MENTION_EFFORTS.find((level) => level === trimmed);
  if (effort) return { kind: 'effort', effort };
  const speed = parseMentionSpeed(trimmed);
  return speed ? { kind: 'speed', speed } : undefined;
}

/** 合并修饰段（同列为右侧覆盖；auto 清除 effort） */
function mergeModifiers(modifiers: readonly MentionModifier[]): MentionModifiers {
  let effort: MentionEffort | undefined;
  let speed: MentionSpeed | undefined;
  for (const modifier of modifiers) {
    if (modifier.kind === 'effort') {
      effort = modifier.effort;
    } else {
      speed = modifier.speed;
    }
  }
  return {
    ...(effort ? { effort } : {}),
    ...(speed ? { speed } : {}),
  };
}

/** 按规范顺序拼装选择器：`selector[:effort][:speed]` */
export function withMentionModifiers(selector: string, modifiers: MentionModifiers): string {
  let out = selector;
  if (modifiers.effort) out += `:${modifiers.effort}`;
  if (modifiers.speed) out += `:${modifiers.speed}`;
  return out;
}

/** 从右向左剥离可识别的 `:speed` / `:effort` 后缀（不校验模型可用性） */
export function popMentionModifiers(selector: string): {
  base: string;
  modifiers: MentionModifiers;
} {
  let rest = selector;
  const modifiers: MentionModifier[] = [];
  for (;;) {
    const index = rest.lastIndexOf(':');
    if (index <= 0) break;
    const modifier = parseMentionModifier(rest.slice(index + 1));
    if (!modifier) break;
    modifiers.unshift(modifier);
    rest = rest.slice(0, index);
  }
  return { base: rest, modifiers: mergeModifiers(modifiers) };
}

/**
 * 解析选择器：优先整串命中已知模型；否则从右剥离后缀，
 * 直到剩余部分命中已知模型为止（支持两种顺序与含冒号的条目 id）。
 */
export function resolveMentionSelector(
  selector: string,
  isKnown: (candidate: string) => boolean,
): { base: string; modifiers: MentionModifiers } | undefined {
  if (isKnown(selector)) return { base: selector, modifiers: {} };
  let rest = selector;
  const modifiers: MentionModifier[] = [];
  for (;;) {
    const index = rest.lastIndexOf(':');
    if (index <= 0) return undefined;
    const modifier = parseMentionModifier(rest.slice(index + 1));
    if (!modifier) return undefined;
    modifiers.unshift(modifier);
    rest = rest.slice(0, index);
    if (isKnown(rest)) return { base: rest, modifiers: mergeModifiers(modifiers) };
  }
}

/** 子代理派发选择器：保留 effort、丢弃 speed 后缀 */
export function mentionDispatchSelector(base: string, modifiers: MentionModifiers): string {
  return withMentionModifiers(base, modifiers.effort ? { effort: modifiers.effort } : {});
}
