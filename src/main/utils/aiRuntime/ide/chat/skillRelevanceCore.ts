/**
 * skillRelevanceCore — 技能本地相关性打分与索引溢出补发块纯核心（W3）
 *
 * 口径：
 * - 打分零模型调用：slug 精确命中 + slug 词重叠 + 描述词重叠 + 近 7 日使用 + 曾使用，
 *   权重唯一真源为 skillIndexPolicy 的 RELEVANCE_WEIGHTS；
 * - 无用户文本（空/trim 空）时全部 0 分（排序退化为原序，缓存头零漂移）；
 * - 排序稳定：同分保持原序（显式下标 tiebreak），防索引条目顺序逐轮漂移破坏前缀缓存；
 * - stats 使用统计参数为本期预留扩展位（W8 接入 .yuna/skills frontmatter 使用统计后传入，
 *   每轮读盘代价高，本期调用方传 undefined 仅做文本相关性打分）。
 */

import type { AgentPrepSkill } from './agentMessagePrepCore';
import { RELEVANCE_WEIGHTS } from './skillIndexPolicy';

/** 技能使用统计（相关性加分维度；缺省视为无统计零加分） */
export interface SkillUsageStats {
  /** 近 7 日内使用过 */
  recent?: boolean;
  /** 累计使用次数 */
  uses?: number;
}

/** 分词正则：中日韩单字 + 连续拉丁词（拉丁词含下划线/连字符） */
const TOKEN_RE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]|[a-zA-Z][\w-]*/gu;

/** 正则元字符转义（slug 精确命中边界匹配用） */
function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** 文本分词：拉丁词统一小写 + CJK 按单字拆分 */
function tokenize(text: string): string[] {
  return (text.toLowerCase().match(TOKEN_RE) ?? []);
}

/** 词集交集计数（词唯一化后求与对照词集的交集大小） */
function countOverlap(tokens: string[], other: ReadonlySet<string>): number {
  let count = 0;
  const seen = new Set<string>();
  for (const token of tokens) {
    if (seen.has(token)) {
      continue;
    }
    seen.add(token);
    if (other.has(token)) {
      count += 1;
    }
  }
  return count;
}

/**
 * 单技能相关性打分（零模型调用）：
 * slug 精确独立词命中（nameExact）+ slug 与用户文本词重叠（nameToken）
 * + 描述与用户文本词重叠（descToken）+ 近 7 日使用（recentUse）+ 曾使用（everUsed）。
 * @param skill 待打分技能
 * @param userText 用户文本（空/trim 空时返回 0）
 * @param stats 使用统计（缺省视为无统计，两个使用维度零加分）
 */
export function scoreSkillRelevance(
  skill: AgentPrepSkill,
  userText: string,
  stats?: SkillUsageStats,
): number {
  if (!userText || !userText.trim()) {
    return 0;
  }
  // info 命名空间 slug（含 /）取末段参与匹配
  const slug = skill.slug.includes('/') ? (skill.slug.split('/').pop() ?? skill.slug) : skill.slug;
  const userTokens = new Set(tokenize(userText));
  let score = 0;
  // info slug 精确命中：独立词形边界（^|\W 前瞻 ... $|\W 后瞻），大小写不敏感
  if (new RegExp(`(^|\\W)${escapeRegExp(slug)}($|\\W)`, 'i').test(userText)) {
    score += RELEVANCE_WEIGHTS.nameExact;
  }
  // info slug 与用户文本词重叠
  score += countOverlap(tokenize(slug), userTokens) * RELEVANCE_WEIGHTS.nameToken;
  // info 描述与用户文本词重叠
  score += countOverlap(tokenize(skill.description ?? ''), userTokens) * RELEVANCE_WEIGHTS.descToken;
  // info 使用统计加分（stats 缺省零加分；本期未接，W8 扩展位）
  if (stats?.recent === true) {
    score += RELEVANCE_WEIGHTS.recentUse;
  }
  if ((stats?.uses ?? 0) > 0) {
    score += RELEVANCE_WEIGHTS.everUsed;
  }
  return score;
}

/**
 * 技能相关性稳定排序：得分降序，同分保持原序（防缓存头漂移）。
 * 返回新数组，不改原数组；无用户文本时退化为原序副本（零变化）。
 * @param skills 技能清单（调用方装配结果）
 * @param userText 用户文本（相关性打分依据）
 * @param statsBySlug slug → 使用统计（本期未接，W8 扩展位）
 */
export function sortSkillsByRelevance(
  skills: readonly AgentPrepSkill[],
  userText: string,
  statsBySlug?: ReadonlyMap<string, SkillUsageStats>,
): AgentPrepSkill[] {
  // info 预计算得分 + 原始下标：同分以原序稳定（显式 tiebreak，防宿主 sort 稳定性差异）
  const scored = skills.map((skill, index) => ({
    skill,
    index,
    score: scoreSkillRelevance(skill, userText, statsBySlug?.get(skill.slug)),
  }));
  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((item) => item.skill);
}

/** 溢出补发块默认补充说明（一次性语义：本轮之后不重复） */
const OVERFLOW_DEFAULT_NOTE = '本轮一次性补充，后续轮次不再重复；任务命中其中一项时先读取对应技能全文再执行。';

/**
 * 技能索引溢出补发块（user 侧轮次块）：主索引超预算被截断的尾部条目以完整清单补发。
 * 补发语义为一次性：仅本轮注入、后续轮次不再重复；空清单（或全 hide）返回 null 不注入。
 * @param omittedSkills 主索引被省略的尾部技能清单（调用方经相关性排序后传入）
 * @param headerText 补充说明行（缺省用一次性补充默认文案）
 */
export function renderSkillsOverflowBlock(
  omittedSkills: readonly AgentPrepSkill[],
  headerText?: string,
): string | null {
  // info 隐藏技能不进模型技能面（与主索引 hide 过滤同口径，防御性兜底）
  const visible = omittedSkills.filter((skill) => skill.hide !== true);
  if (visible.length === 0) {
    return null;
  }
  // info 说明行：外部提供非空说明用外部，否则用默认一次性文案
  const note = headerText && headerText.trim() ? headerText : OVERFLOW_DEFAULT_NOTE;
  // info 条目渲染与主索引同形（slug: description；描述折叠单行）
  const entries = visible.map((skill) => {
    const desc = (skill.description ?? '').replace(/\s+/g, ' ').trim();
    return `- ${skill.slug}${desc ? `: ${desc}` : ''}`;
  });
  return [
    `【其余可用技能（本轮补充，共 ${visible.length} 条）】`,
    note,
    '<skills>',
    ...entries,
    '</skills>',
    '按需读取：read skill://<slug>',
  ].join('\n');
}
