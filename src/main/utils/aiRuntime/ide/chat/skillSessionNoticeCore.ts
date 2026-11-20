/**
 * skillSessionNoticeCore — 技能会话增量公告与索引前缀冻结纯核心。
 *
 * 口径：
 * - 会话首次装配只建立基线，不产生公告；
 * - 之后新增/描述变化/移除只公告差异，不重写 system 技能索引前缀；
 * - 隐藏（manual-only）技能不进入基线，也不触发任何公告。
 */

import type { AgentPrepSkill } from './agentMessagePrepCore';

/** 会话技能公告基线（slug → 描述） */
export interface SkillSessionNoticeState {
  /** 已公告的技能描述快照 */
  known: Record<string, string>;
}

/** 技能索引前缀快照 */
export interface SkillIndexSnapshotState {
  /** 首次渲染的技能索引块（空表示当时无索引） */
  block: string | null;
}

/** 单条技能公告差异 */
export interface SkillSessionNoticeDiff {
  /** 新增技能 */
  added: Array<{ slug: string; description: string }>;
  /** 描述变化技能 */
  updated: Array<{ slug: string; description: string }>;
  /** 移除技能 slug */
  removed: string[];
}

/** 公告解析结论 */
export interface SkillSessionNoticeResult {
  /** 公告文本；无差异或首次建立基线时为 null */
  notice: string | null;
  /** 更新后的基线 */
  state: SkillSessionNoticeState;
}

/** 可见技能（隐藏技能不进入模型技能面） */
function listVisibleSkills(
  skills: readonly AgentPrepSkill[],
): Array<{ slug: string; description: string }> {
  return skills
    .filter((skill) => skill.hide !== true)
    .map((skill) => ({
      slug: skill.slug,
      description: (skill.description ?? '').trim(),
    }));
}

/** 渲染公告正文 */
function renderSkillSessionNotice(diff: SkillSessionNoticeDiff): string | null {
  const sections: string[] = [];
  if (diff.added.length > 0) {
    sections.push(
      `新增：${diff.added
        .map((item) => `\`${item.slug}\`${item.description ? `（${item.description}）` : ''}`)
        .join('、')}`,
    );
  }
  if (diff.updated.length > 0) {
    sections.push(
      `描述更新：${diff.updated
        .map((item) => `\`${item.slug}\`${item.description ? `（${item.description}）` : ''}`)
        .join('、')}`,
    );
  }
  if (diff.removed.length > 0) {
    sections.push(`移除：${diff.removed.map((slug) => `\`${slug}\``).join('、')}`);
  }
  if (sections.length === 0) {
    return null;
  }
  return `【技能会话更新】（system 技能索引保持会话起始快照，以下为增量）\n${sections
    .map((section) => `- ${section}`)
    .join('\n')}`;
}

/**
 * 解析技能会话公告：首次调用建立基线；后续只返回差异。
 *
 * @param input 既有基线与当前可见技能
 * @returns 公告文本与更新后的基线
 */
export function resolveSkillSessionNotice(input: {
  state?: SkillSessionNoticeState;
  skills: readonly AgentPrepSkill[];
}): SkillSessionNoticeResult {
  const visible = listVisibleSkills(input.skills);
  const nextKnown: Record<string, string> = {};
  for (const item of visible) {
    nextKnown[item.slug] = item.description;
  }
  const state = input.state;
  if (!state) {
    return { notice: null, state: { known: nextKnown } };
  }

  const liveSlugs = new Set(visible.map((item) => item.slug));
  const added: SkillSessionNoticeDiff['added'] = [];
  const updated: SkillSessionNoticeDiff['updated'] = [];
  for (const item of visible) {
    if (!(item.slug in state.known)) {
      added.push(item);
      continue;
    }
    if (state.known[item.slug] !== item.description) {
      updated.push(item);
    }
  }
  const removed = Object.keys(state.known).filter((slug) => !liveSlugs.has(slug));
  return {
    notice: renderSkillSessionNotice({ added, updated, removed }),
    state: { known: nextKnown },
  };
}

/**
 * 解析稳定的技能索引块：首次调用记录当前索引，之后始终复用首轮字节。
 *
 * @param previous 既有快照
 * @param current 当前轮渲染的索引块
 * @returns 对外的稳定索引块与快照
 */
export function resolveStableSkillsIndexBlock(
  previous: SkillIndexSnapshotState | undefined,
  current: string | null,
): { block: string | null; state: SkillIndexSnapshotState } {
  if (previous) {
    return { block: previous.block, state: previous };
  }
  const state: SkillIndexSnapshotState = { block: current };
  return { block: current, state };
}
