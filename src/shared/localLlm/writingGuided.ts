/**
 * Writing guided 向导：章节 / 场景提案的提示词、JSON Schema 与解析。
 */
import type {
  WritingChapterProposal,
  WritingProjectState,
  WritingSceneProposal,
} from './writing';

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
  return lines;
}

// 规划章节的用户消息
export function guidedChaptersPrompt(state: WritingProjectState): string {
  return [
    ...settingsLines(state),
    '',
    'Plan the chapters of this novel. Give each chapter a short title and a summary of what happens in it.',
    'Reply as JSON: {"chapters": [{"title": "...", "summary": "..."}]}.',
  ].join('\n');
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
    'Plan the scenes of this chapter. Give each scene a short title and its beats (what happens).',
    'Reply as JSON: {"scenes": [{"title": "...", "beats": "..."}]}.',
  ]
    .filter((line, index, all) => line !== '' || all[index - 1] !== '')
    .join('\n');
}

// 从回复中找出 JSON 对象
function findJson(raw: string): unknown {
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
