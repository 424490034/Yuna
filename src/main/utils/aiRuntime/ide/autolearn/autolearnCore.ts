/**
 * autolearnCore — 停轮自动学习纯核心
 *
 * 口径：
 * - 默认关闭；仅在设置开启且本轮工具调用达到阈值时捕获；
 * - 经验条目写入既有记忆存储（source=autolearn，可信度按抽取类推导）；
 * - 受管技能只落在技能库内且带 managed 标记，绝不覆盖用户手写技能。
 */

import { createHash } from 'node:crypto';
import type { MemoryNoteInput } from '../memory/memdir';

/** 自动学习生效设置 */
export interface AutolearnSettings {
  /** 总开关（默认关闭） */
  enabled: boolean;
  /** 生成受管技能的最低工具调用数 */
  minToolCalls: number;
}

/** 自动学习原始设置（宽松解析） */
export interface AutolearnSettingsInput {
  /** 总开关 */
  enabled?: unknown;
  /** 工具调用阈值 */
  minToolCalls?: unknown;
}

/** 默认工具调用阈值 */
export const DEFAULT_AUTOLEARN_MIN_TOOL_CALLS = 5;

/** 受管技能写入后的技能清单刷新最小间隔（毫秒，防止高频停轮重复全量重发现） */
export const AUTOLEARN_SKILL_REFRESH_MIN_INTERVAL_MS = 5_000;

/** 技能清单刷新判定入参 */
export interface AutolearnSkillRefreshGateInput {
  /** 距上次刷新的毫秒数（未刷新过传 Infinity 或很大的值） */
  sinceLastRefreshMs: number;
  /** 最小间隔（缺省 5s） */
  minIntervalMs?: number;
}

/** 判定写入受管技能后是否触发技能清单刷新（节流期内跳过） */
export function shouldRefreshSkillsAfterLearn(input: AutolearnSkillRefreshGateInput): boolean {
  const minIntervalMs = input.minIntervalMs ?? AUTOLEARN_SKILL_REFRESH_MIN_INTERVAL_MS;
  if (!Number.isFinite(minIntervalMs) || minIntervalMs <= 0) {
    return true;
  }
  return input.sinceLastRefreshMs >= minIntervalMs;
}

/** 受管技能 frontmatter 来源标记 */
export const MANAGED_SKILL_PROVIDER = 'yuna-managed';

/** 解析自动学习设置（非法回退默认；显式 false 才关闭） */
export function resolveAutolearnSettings(raw: unknown): AutolearnSettings {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { enabled: false, minToolCalls: DEFAULT_AUTOLEARN_MIN_TOOL_CALLS };
  }
  const obj = raw as AutolearnSettingsInput;
  const threshold =
    typeof obj.minToolCalls === 'number' &&
    Number.isFinite(obj.minToolCalls) &&
    obj.minToolCalls >= 0
      ? Math.floor(obj.minToolCalls)
      : DEFAULT_AUTOLEARN_MIN_TOOL_CALLS;
  return { enabled: obj.enabled === true, minToolCalls: threshold };
}

/** 判定本轮是否需要自动学习（开关 + 工具调用阈值） */
export function shouldRunAutolearn(params: {
  settings: AutolearnSettings;
  toolCallCount: number;
}): boolean {
  if (!params.settings.enabled) {
    return false;
  }
  return params.toolCallCount >= params.settings.minToolCalls;
}

/** 停轮快照（宿主装配后传入） */
export interface AutolearnTurnSnapshot {
  /** 工作区根 */
  workspaceRoot: string;
  /** 线程 id */
  threadId: string;
  /** 本轮用户输入 */
  userText: string;
  /** 本轮助手最终输出 */
  assistantText: string;
  /** 本轮工具名（可重复） */
  toolNames: readonly string[];
  /** 本轮工具调用次数 */
  toolCallCount: number;
}

/** 受管技能草稿 */
export interface ManagedSkillDraft {
  /** 技能标识（kebab-case） */
  slug: string;
  /** 技能名 */
  name: string;
  /** 技能描述 */
  description: string;
  /** 技能正文 */
  body: string;
}

/** 取首行有效文本并截断 */
function firstLine(text: string, maxLength: number): string {
  const line = text
    .split(/\r?\n/)
    .map((part) => part.trim())
    .find((part) => part.length > 0);
  return (line ?? '').slice(0, maxLength);
}

/** 生成确定性技能 slug（标题含中文时仍可产出安全目录名） */
export function buildManagedSkillSlug(title: string): string {
  const ascii = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (ascii.length >= 4) {
    return `auto-learn-${ascii.slice(0, 40)}`;
  }
  const hash = createHash('sha1').update(title.trim()).digest('hex').slice(0, 10);
  return `auto-learn-${hash}`;
}

/** 构建待写入记忆的经验条目（类型 session，来源 autolearn） */
export function buildAutolearnMemoryNote(snapshot: AutolearnTurnSnapshot): MemoryNoteInput {
  const topic = firstLine(snapshot.userText, 60) || '未命名任务';
  const uniqueTools = [...new Set(snapshot.toolNames.filter(Boolean))];
  const toolSummary = uniqueTools.length > 0 ? uniqueTools.join(', ') : '无工具调用';
  const result = firstLine(snapshot.assistantText, 160) || '本轮无最终文本';
  const content = [
    `目标：${topic}`,
    `工具：${toolSummary}`,
    `调用次数：${snapshot.toolCallCount}`,
    `结果：${result}`,
    `线程：${snapshot.threadId}`,
  ].join('\n');
  return {
    title: `会话经验：${topic}`,
    description: `完成 ${snapshot.toolCallCount} 次工具调用（${toolSummary.slice(0, 80)}）`,
    type: 'session',
    content,
    category: 'autolearn',
    source: 'autolearn',
  };
}

/** 构建受管技能草稿（由本轮工具轨迹蒸馏出可复用步骤） */
export function buildManagedSkillDraft(snapshot: AutolearnTurnSnapshot): ManagedSkillDraft {
  const topic = firstLine(snapshot.userText, 40) || '自动学习任务';
  const uniqueTools = [...new Set(snapshot.toolNames.filter(Boolean))];
  const steps =
    uniqueTools.length > 0
      ? uniqueTools.map((tool, index) => `${index + 1}. 使用 ${tool} 推进任务`).join('\n')
      : '1. 先明确任务目标，再逐步执行';
  const body = [
    '## 触发条件',
    `- 用户需求与「${topic}」相近且需要多步工具协作`,
    '',
    '## 关键步骤',
    steps,
    '',
    '## 验证方法',
    `- 确认最终结果覆盖用户目标：${firstLine(snapshot.assistantText, 80) || '以任务结果为准'}`,
    '',
  ].join('\n');
  return {
    slug: buildManagedSkillSlug(topic),
    name: topic,
    description: `自动学习：${topic}`,
    body,
  };
}

/** 净化受管描述（去除控制字符与尖括号，防注入技能索引） */
export function sanitizeManagedDescription(raw: string): string {
  return raw
    .replace(/[\p{Cc}\p{Cf}]/gu, ' ')
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** 渲染受管 SKILL.md（frontmatter 标注 managed 来源与使用统计） */
export function renderManagedSkill(draft: ManagedSkillDraft): string {
  const name = draft.name.replace(/\r?\n/g, ' ').trim() || draft.slug;
  const description = sanitizeManagedDescription(draft.description) || draft.slug;
  return [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    `slug: ${draft.slug}`,
    'auto_created: true',
    'managed: true',
    `provider: ${MANAGED_SKILL_PROVIDER}`,
    `created_at: ${new Date().toISOString()}`,
    'uses_count: 0',
    'success_rate: 1.0',
    'last_used: null',
    '---',
    '',
    draft.body.trim(),
    '',
  ].join('\n');
}

/** 解析 frontmatter 是否为受管技能（managed 或 provider 标记） */
export function isManagedSkillContent(raw: string): boolean {
  const frontmatter = raw.split(/\r?\n---/)[0] ?? '';
  return /(^|\n)\s*managed:\s*true\b/.test(frontmatter) ||
    /(^|\n)\s*provider:\s*yuna-managed\b/.test(frontmatter);
}

/** 从草稿构建完整文件路径段（slug 防穿越） */
export function assertManagedSkillSlug(slug: string): string {
  const normalized = slug.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(normalized)) {
    throw new Error(`受管技能标识非法：${slug}`);
  }
  return normalized;
}
