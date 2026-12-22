/**
 * Writing guided 向导：章节 / 场景提案的提示词、JSON Schema 与解析。
 */
import type {
  WritingChapterProposal,
  WritingGuidedSettings,
  WritingProjectState,
  WritingSceneProposal,
} from './writing';

// 既定设定规则上限
export const GUIDED_CANON_LIMITS = { rules: 50, rule: 500, total: 10_000 } as const;

// 规则超限提示
export const GUIDED_CANON_INVALID_MESSAGE =
  'Use up to 50 rules, each up to 500 characters, and no more than 10,000 characters in total.';

// 每轮提问数范围
export const GUIDED_QUESTIONS_PER_ROUND = { min: 1, max: 8, default: 5 } as const;
// 作者名最长
export const GUIDED_BOOK_AUTHOR_MAX = 200;
// 语言标签格式
export const GUIDED_LANGUAGE_TAG = /^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8}){0,3}$/;
// 默认语言
export const GUIDED_DEFAULT_LANGUAGE = 'en';
// 长度取值
export type GuidedLength = 'short' | 'novella' | 'novel';
// 规划方式
export type GuidedPlanning = 'chapters' | 'full';
// 起草方式
export type GuidedDraftMethod = 'beats' | 'whole';
// 长度对应的规模默认值
export const GUIDED_LENGTH_DEFAULTS: Record<GuidedLength, { chapters: number; scenesPerChapter: number; wordsPerScene: number }> = {
  short: { chapters: 3, scenesPerChapter: 2, wordsPerScene: 1800 },
  novella: { chapters: 8, scenesPerChapter: 3, wordsPerScene: 2250 },
  novel: { chapters: 20, scenesPerChapter: 2, wordsPerScene: 3750 },
};
// 规模数字范围
export const GUIDED_SIZE_LIMITS = {
  chapters: [1, 100],
  scenesPerChapter: [1, 12],
  wordsPerScene: [300, 10_000],
} as const;

// 把文本按行拆成规则列表（去空行并截断到上限）
export function canonRulesFromText(text: string): string[] {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim().slice(0, GUIDED_CANON_LIMITS.rule))
    .filter((line) => line !== '')
    .slice(0, GUIDED_CANON_LIMITS.rules);
}

// 规则列表转文本
export function canonRulesText(rules: readonly string[]): string {
  return rules.join('\n');
}

// 规则列表是否超限（超限返回提示，合规则返回 null）
export function canonRulesProblem(rules: unknown): string | null {
  if (!Array.isArray(rules) || rules.length > GUIDED_CANON_LIMITS.rules) {
    return GUIDED_CANON_INVALID_MESSAGE;
  }
  let total = 0;
  for (const rule of rules) {
    if (typeof rule !== 'string') return GUIDED_CANON_INVALID_MESSAGE;
    const t = rule.trim();
    if (t === '' || t.length > GUIDED_CANON_LIMITS.rule || /[\r\n]/.test(rule)) {
      return GUIDED_CANON_INVALID_MESSAGE;
    }
    total += t.length;
  }
  return total > GUIDED_CANON_LIMITS.total ? GUIDED_CANON_INVALID_MESSAGE : null;
}

// 读取生效的规则（超限的存储按无处理）
export function canonRulesOf(settings: Pick<WritingGuidedSettings, 'canonRules'> | null | undefined): string[] {
  const raw = settings?.canonRules;
  if (!Array.isArray(raw)) return [];
  const rules = raw.filter((rule): rule is string => typeof rule === 'string').map((rule) => rule.trim());
  return canonRulesProblem(rules) === null ? rules : [];
}

// 每轮提问数（无效回落默认）
export function guidedQuestionsPerRound(settings: Pick<WritingGuidedSettings, 'questionsPerRound'>): number {
  const v = settings.questionsPerRound;
  return typeof v === 'number' &&
    Number.isInteger(v) &&
    v >= GUIDED_QUESTIONS_PER_ROUND.min &&
    v <= GUIDED_QUESTIONS_PER_ROUND.max
    ? v
    : GUIDED_QUESTIONS_PER_ROUND.default;
}

// 作者名（无效为 null）
export function guidedBookAuthor(settings: Pick<WritingGuidedSettings, 'bookAuthor'>): string | null {
  const v = settings.bookAuthor;
  return typeof v === 'string' && !/[\r\n]/.test(v) && v.trim().length >= 1 && v.trim().length <= GUIDED_BOOK_AUTHOR_MAX
    ? v.trim()
    : null;
}

// 语言标签（无效回落默认）
export function guidedBookLanguage(settings: Pick<WritingGuidedSettings, 'bookLanguage'>): string {
  const v = settings.bookLanguage;
  return typeof v === 'string' && GUIDED_LANGUAGE_TAG.test(v) ? v : GUIDED_DEFAULT_LANGUAGE;
}

// 是否跳过提问
export function guidedSkipQuestions(settings: Pick<WritingGuidedSettings, 'skipQuestions'>): boolean {
  return settings.skipQuestions === true;
}

// 是否自动开始提问
export function guidedAutoQuestions(settings: Pick<WritingGuidedSettings, 'autoQuestions'>): boolean {
  return settings.autoQuestions !== false;
}

// 起草方式
export function guidedDraftMethod(settings: Pick<WritingGuidedSettings, 'draftMethod'>): GuidedDraftMethod {
  return settings.draftMethod === 'whole' ? 'whole' : 'beats';
}

// 长度取值（未知按 novel）
export function guidedLength(settings: Pick<WritingGuidedSettings, 'length'>): GuidedLength {
  return settings.length === 'short' || settings.length === 'novella' ? settings.length : 'novel';
}

// 规划方式
export function guidedPlanning(settings: Pick<WritingGuidedSettings, 'planning'>): GuidedPlanning {
  return settings.planning === 'full' ? 'full' : 'chapters';
}

// 规模数字是否合法
function inSizeRange(key: keyof typeof GUIDED_SIZE_LIMITS, value: unknown): value is number {
  const [min, max] = GUIDED_SIZE_LIMITS[key];
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

// 规模数字超限提示（不夹取，只判断）
export function guidedSizeProblem(key: keyof typeof GUIDED_SIZE_LIMITS, value: unknown): string | null {
  if (value === null || value === undefined || inSizeRange(key, value)) return null;
  const [min, max] = GUIDED_SIZE_LIMITS[key];
  return `${key} must be a whole number from ${min} to ${max}.`;
}

// 解析生效的规模（null 用长度默认值）
export function guidedStorySize(settings: WritingGuidedSettings): { chapters: number; scenesPerChapter: number; wordsPerScene: number } {
  const d = GUIDED_LENGTH_DEFAULTS[guidedLength(settings)];
  return {
    chapters: inSizeRange('chapters', settings.chapters) ? settings.chapters : d.chapters,
    scenesPerChapter: inSizeRange('scenesPerChapter', settings.scenesPerChapter)
      ? settings.scenesPerChapter
      : d.scenesPerChapter,
    wordsPerScene: inSizeRange('wordsPerScene', settings.wordsPerScene)
      ? settings.wordsPerScene
      : d.wordsPerScene,
  };
}

// 规范化存储里的设定（未写的可选字段保持缺省）
export function normalizeGuidedSettings(raw: Record<string, unknown>): WritingGuidedSettings {
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  const numOrNull = (value: unknown): number | null =>
    typeof value === 'number' && Number.isFinite(value) ? value : null;
  const boolOrNull = (value: unknown): boolean | null =>
    typeof value === 'boolean' ? value : null;
  const out: WritingGuidedSettings = {
    genre: text(raw.genre),
    premise: text(raw.premise),
    tone: text(raw.tone),
    pov: text(raw.pov),
    style: text(raw.style),
  };
  if (raw.length === 'short' || raw.length === 'novella' || raw.length === 'novel') out.length = raw.length;
  if (raw.planning === 'chapters' || raw.planning === 'full') out.planning = raw.planning;
  if (raw.chapters !== undefined) out.chapters = numOrNull(raw.chapters);
  if (raw.scenesPerChapter !== undefined) out.scenesPerChapter = numOrNull(raw.scenesPerChapter);
  if (raw.wordsPerScene !== undefined) out.wordsPerScene = numOrNull(raw.wordsPerScene);
  if (Array.isArray(raw.canonRules)) {
    out.canonRules = (raw.canonRules as unknown[])
      .filter((rule): rule is string => typeof rule === 'string')
      .slice(0, GUIDED_CANON_LIMITS.rules);
  }
  if (raw.skipQuestions !== undefined) out.skipQuestions = boolOrNull(raw.skipQuestions);
  if (raw.questionsPerRound !== undefined) out.questionsPerRound = numOrNull(raw.questionsPerRound);
  if (raw.autoQuestions !== undefined) out.autoQuestions = boolOrNull(raw.autoQuestions);
  if (raw.draftMethod === 'beats' || raw.draftMethod === 'whole') out.draftMethod = raw.draftMethod;
  if (raw.planModelId !== undefined) {
    out.planModelId = typeof raw.planModelId === 'string' && raw.planModelId ? raw.planModelId : null;
  }
  if (raw.bookAuthor !== undefined) out.bookAuthor = typeof raw.bookAuthor === 'string' ? raw.bookAuthor : null;
  if (raw.bookLanguage !== undefined) out.bookLanguage = typeof raw.bookLanguage === 'string' ? raw.bookLanguage : null;
  return out;
}

// 章节提案 schema
export const GUIDED_CHAPTERS_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['chapters'],
  properties: {
    chapters: {
      type: 'array',
      minItems: 1,
      maxItems: 30,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'summary'],
        properties: {
          title: { type: 'string' },
          summary: { type: 'string' },
        },
      },
    },
  },
};

// 场景提案 schema
export const GUIDED_SCENES_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['scenes'],
  properties: {
    scenes: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['title', 'beats'],
        properties: {
          title: { type: 'string' },
          beats: { type: 'string' },
        },
      },
    },
  },
};

// 设置摘要
function settingsLines(state: WritingProjectState): string[] {
  const s = state.guided.settings;
  const lines: string[] = [];
  if (state.project.title) lines.push(`Title: ${state.project.title}`);
  if (s.genre.trim()) lines.push(`Genre: ${s.genre.trim()}`);
  if (s.premise.trim()) lines.push(`Premise: ${s.premise.trim()}`);
  if (s.tone.trim()) lines.push(`Tone: ${s.tone.trim()}`);
  if (s.pov.trim()) lines.push(`Point of view and tense: ${s.pov.trim()}`);
  if (s.style.trim()) lines.push(`Style notes: ${s.style.trim()}`);
  const size = guidedStorySize(s);
  lines.push(`Target size: about ${size.chapters} chapters, ${size.scenesPerChapter} scenes per chapter, about ${size.wordsPerScene} words per scene.`);
  const author = guidedBookAuthor(s);
  if (author) lines.push(`Author: ${author}`);
  lines.push(`Language: ${guidedBookLanguage(s)}`);
  const canon = canonRulesOf(s);
  if (canon.length > 0) {
    lines.push('Canon rules (never contradict these):');
    for (const rule of canon) lines.push(`- ${rule}`);
  }
  return lines;
}

// 规划章节的用户消息
export function guidedChaptersPrompt(state: WritingProjectState): string {
  const size = guidedStorySize(state.guided.settings);
  const acts = state.guided.acts ?? [];
  return [
    ...settingsLines(state),
    acts.length
      ? `\nThe story is divided into acts; distribute the chapters across them and serve each act's purpose:\n${acts
          .map((act, index) => `${index + 1}. ${act.title} — ${act.intent}`)
          .join('\n')}`
      : '',
    '',
    `Plan the chapters of this novel (about ${size.chapters} chapters). Give each chapter a short title and a summary of what happens in it.`,
    'Reply as JSON: {"chapters": [{"title": "...", "summary": "..."}]}.',
  ].join('\n');
}

// 规范化管理保存时的幕列表
export function normalizeGuidedActs(raw: unknown): { title: string; intent: string }[] {
  if (!Array.isArray(raw)) return [];
  const out: { title: string; intent: string }[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    if (!title) continue;
    out.push({
      title: title.slice(0, 120),
      intent: typeof rec.intent === 'string' ? rec.intent.slice(0, 600) : '',
    });
    if (out.length >= 6) break;
  }
  return out;
}

// 规划幕的用户消息（两阶段规划第一阶段）
export function guidedActsPrompt(state: WritingProjectState): string {
  const size = guidedStorySize(state.guided.settings);
  const actCount = size.chapters > 24 ? 5 : size.chapters > 12 ? 4 : size.chapters > 6 ? 3 : 2;
  return [
    ...settingsLines(state),
    '',
    `Split this story into ${actCount} acts first (before chapters). For each act give a short title and its purpose: what changes for the protagonist and what the act ends on.`,
    'Reply as JSON: {"acts": [{"title": "...", "intent": "..."}]}.',
  ].join('\n');
}

// 解析幕提案（最多 6 幕）
export function parseActProposals(raw: string): { title: string; intent: string }[] {
  const found = findJson(raw) as { acts?: unknown } | undefined;
  const list = Array.isArray(found?.acts) ? found.acts : [];
  const out: { title: string; intent: string }[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';
    const intent = typeof rec.intent === 'string' ? rec.intent.trim() : '';
    if (!title) continue;
    out.push({ title: title.slice(0, 120), intent: intent.slice(0, 600) });
    if (out.length >= 6) break;
  }
  return out;
}

// 规划某章节场景的用户消息
export function guidedScenesPrompt(state: WritingProjectState, chapterId: string): string {
  const chapter = state.outline.chapters.find((item) => item.id === chapterId);
  if (!chapter) return '';
  return [
    ...settingsLines(state),
    '',
    `Chapter: ${chapter.title}`,
    chapter.summary.trim() ? `Chapter summary: ${chapter.summary.trim()}` : '',
    `Plan the scenes of this chapter (about ${guidedStorySize(state.guided.settings).scenesPerChapter} scenes). Give each scene a short title and its beats (what happens).`,
    'Reply as JSON: {"scenes": [{"title": "...", "beats": "..."}]}.',
  ]
    .filter((line, index, all) => line !== '' || all[index - 1] !== '')
    .join('\n');
}

// 从回复中找出 JSON 对象
export function findJson(raw: string): unknown {
  const text = raw.trim();
  const tryParse = (value: string): unknown => {
    try {
      return JSON.parse(value);
    } catch {
      return undefined;
    }
  };
  const whole = tryParse(text);
  if (whole && typeof whole === 'object') return whole;
  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  if (fenced) {
    const v = tryParse(fenced[1].trim());
    if (v && typeof v === 'object') return v;
  }
  const start = text.indexOf('{');
  if (start !== -1) {
    let depth = 0;
    let inString = false;
    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i += 1;
        else if (ch === '"') inString = false;
      } else if (ch === '"') inString = true;
      else if (ch === '{') depth += 1;
      else if (ch === '}' && --depth === 0) {
        const v = tryParse(text.slice(start, i + 1));
        if (v && typeof v === 'object') return v;
      }
    }
  }
  return undefined;
}

// 解析章节提案
export function parseChapterProposals(raw: string): WritingChapterProposal[] {
  const found = findJson(raw) as { chapters?: unknown } | undefined;
  const list = Array.isArray(found?.chapters) ? found.chapters : [];
  const out: WritingChapterProposal[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const c = item as Record<string, unknown>;
    const title = typeof c.title === 'string' ? c.title.trim() : '';
    const summary = typeof c.summary === 'string' ? c.summary.trim() : '';
    if (!title) continue;
    out.push({ title, summary });
    if (out.length >= 30) break;
  }
  return out;
}

// 解析场景提案
export function parseSceneProposals(raw: string): WritingSceneProposal[] {
  const found = findJson(raw) as { scenes?: unknown } | undefined;
  const list = Array.isArray(found?.scenes) ? found.scenes : [];
  const out: WritingSceneProposal[] = [];
  for (const item of list) {
    if (typeof item !== 'object' || item === null) continue;
    const s = item as Record<string, unknown>;
    const title = typeof s.title === 'string' ? s.title.trim() : '';
    const beats = typeof s.beats === 'string' ? s.beats.trim() : '';
    if (!title) continue;
    out.push({ title, beats });
    if (out.length >= 20) break;
  }
  return out;
}
